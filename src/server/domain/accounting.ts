import { and, eq, inArray, sql } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  financialLedger,
  notifications,
  paymentAllocations,
  payments,
  paymentSubmissions,
  receipts,
  refunds,
  schools,
  studentFeeAssignments,
  students,
  users,
} from '../../db/schema.ts';
import { writeAuditLog } from '../security.ts';

export interface FeeAssignmentMath {
  id?: number;
  amountPaise: number;
  discountPaise: number;
  lateFeePaise: number;
  paidPaise: number;
}

export function computeNetFeePaise(item: FeeAssignmentMath): number {
  return Math.max(0, item.amountPaise - item.discountPaise + item.lateFeePaise);
}

export function computeOutstandingPaise(item: FeeAssignmentMath): number {
  return Math.max(0, computeNetFeePaise(item) - item.paidPaise);
}

export function calculateFeeSummary(items: FeeAssignmentMath[]) {
  let totalGrossPaise = 0;
  let totalDiscountPaise = 0;
  let totalLateFeePaise = 0;
  let totalNetPaise = 0;
  let totalPaidPaise = 0;
  let totalOutstandingPaise = 0;

  for (const item of items) {
    totalGrossPaise += item.amountPaise;
    totalDiscountPaise += item.discountPaise;
    totalLateFeePaise += item.lateFeePaise;
    const net = computeNetFeePaise(item);
    totalNetPaise += net;
    totalPaidPaise += item.paidPaise;
    totalOutstandingPaise += Math.max(0, net - item.paidPaise);
  }

  return {
    totalGrossPaise,
    totalDiscountPaise,
    totalLateFeePaise,
    totalNetPaise,
    totalPaidPaise,
    totalOutstandingPaise,
  };
}

export function computeAssignmentStatus(item: FeeAssignmentMath & { dueDate?: string }, todayIso?: string): string {
  const net = computeNetFeePaise(item);
  if (net === 0 || item.paidPaise >= net) return 'paid';
  if (item.paidPaise > 0) return 'partially_paid';
  if (item.dueDate && todayIso && item.dueDate < todayIso) return 'overdue';
  return 'pending';
}

export function formatPaiseToInr(paise: number): string {
  const rupees = paise / 100;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
  }).format(rupees);
}

export interface ParsedBankRow {
  transactionDate: string;
  upiReference: string;
  amountPaise: number;
  payerNote: string;
}

export function parseBankCsv(csvContent: string): ParsedBankRow[] {
  const lines = csvContent
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];

  const rows: ParsedBankRow[] = [];
  const startIdx = lines[0].toLowerCase().includes('reference') || lines[0].toLowerCase().includes('date') ? 1 : 0;

  for (let i = startIdx; i < lines.length; i++) {
    const cols = lines[i].split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
    if (cols.length < 3) continue;
    const [dateStr, refStr, amountStr, note = ''] = cols;
    const numericAmount = Number(amountStr.replace(/[^0-9.-]/g, ''));
    if (!dateStr || !refStr || !Number.isFinite(numericAmount) || numericAmount <= 0) continue;
    rows.push({
      transactionDate: dateStr,
      upiReference: refStr.toUpperCase(),
      amountPaise: Math.round(numericAmount * 100),
      payerNote: note,
    });
  }
  return rows;
}

export async function approvePaymentSubmissionTx(params: {
  submissionId: number;
  reviewerUserId: number;
  reviewerEmail: string;
  reviewerRole: string;
}) {
  return db.transaction(async (tx) => {
    const subRows = await tx
      .select()
      .from(paymentSubmissions)
      .where(eq(paymentSubmissions.id, params.submissionId))
      .limit(1);

    const sub = subRows[0];
    if (!sub) {
      throw new Error('Payment submission not found.');
    }
    if (sub.status !== 'pending_verification') {
      throw new Error(`Submission has already been ${sub.status}. Duplicate approval blocked.`);
    }

    const existingPay = await tx
      .select({ id: payments.id })
      .from(payments)
      .where(eq(payments.transactionReference, sub.upiReference))
      .limit(1);
    if (existingPay.length > 0) {
      throw new Error(`Duplicate transaction reference (${sub.upiReference}) already settled.`);
    }

    const studentRows = await tx.select().from(students).where(eq(students.id, sub.studentId)).limit(1);
    const student = studentRows[0];
    if (!student) throw new Error('Student record not found.');

    const assignments = await tx
      .select()
      .from(studentFeeAssignments)
      .where(eq(studentFeeAssignments.studentId, student.id));

    const previousSummary = calculateFeeSummary(assignments);

    // Mark submission approved
    await tx
      .update(paymentSubmissions)
      .set({
        status: 'approved',
        reviewedBy: params.reviewerUserId,
        reviewedAt: new Date(),
      })
      .where(eq(paymentSubmissions.id, sub.id));

    // Create immutable payment record
    const [payment] = await tx
      .insert(payments)
      .values({
        studentId: student.id,
        academicYearId: student.academicYearId,
        submissionId: sub.id,
        amountPaise: sub.amountPaise,
        paymentMethod: 'upi_online',
        transactionReference: sub.upiReference,
        clearanceStatus: 'cleared',
        status: 'settled',
        paymentDate: sub.paymentDate,
        verifiedBy: params.reviewerUserId,
      })
      .returning();

    // Allocate across specified assignments or oldest unpaid assignments
    let remainingToAllocate = sub.amountPaise;
    const requestedAllocs = Array.isArray(sub.allocationJson) ? sub.allocationJson : [];
    const breakdown: Array<{ title: string; allocatedPaise: number }> = [];

    const applyAllocation = async (assignment: typeof studentFeeAssignments.$inferSelect, capPaise: number) => {
      if (remainingToAllocate <= 0 || capPaise <= 0) return;
      const outstanding = computeOutstandingPaise(assignment);
      if (outstanding <= 0) return;
      const alloc = Math.min(outstanding, remainingToAllocate, capPaise);
      if (alloc <= 0) return;

      const newPaid = assignment.paidPaise + alloc;
      const newStatus = computeAssignmentStatus(
        {
          ...assignment,
          paidPaise: newPaid,
        },
        new Date().toISOString().slice(0, 10)
      );

      await tx
        .update(studentFeeAssignments)
        .set({ paidPaise: newPaid, status: newStatus })
        .where(eq(studentFeeAssignments.id, assignment.id));

      await tx.insert(paymentAllocations).values({
        paymentId: payment.id,
        studentFeeAssignmentId: assignment.id,
        amountPaise: alloc,
      });

      breakdown.push({ title: assignment.title, allocatedPaise: alloc });
      remainingToAllocate -= alloc;
    };

    for (const reqItem of requestedAllocs) {
      const target = assignments.find((a) => a.id === reqItem.feeAssignmentId);
      if (target) {
        await applyAllocation(target, reqItem.amountPaise);
      }
    }

    if (remainingToAllocate > 0) {
      const sorted = [...assignments].sort((a, b) => a.dueDate.localeCompare(b.dueDate));
      for (const a of sorted) {
        await applyAllocation(a, remainingToAllocate);
      }
    }

    // Financial ledger credit entry
    await tx.insert(financialLedger).values({
      studentId: student.id,
      paymentId: payment.id,
      entryType: 'credit_payment',
      amountPaise: sub.amountPaise,
      description: `Verified UPI payment ${sub.upiReference}`,
      actorUserId: params.reviewerUserId,
    });

    const updatedAssignments = await tx
      .select()
      .from(studentFeeAssignments)
      .where(eq(studentFeeAssignments.studentId, student.id));
    const afterSummary = calculateFeeSummary(updatedAssignments);

    const schoolRow = (await tx.select().from(schools).limit(1))[0];
    const receiptNumber = `RIS-RCPT-${new Date().getFullYear()}-${String(payment.id).padStart(5, '0')}`;

    const [receipt] = await tx
      .insert(receipts)
      .values({
        receiptNumber,
        paymentId: payment.id,
        studentId: student.id,
        previousBalancePaise: previousSummary.totalOutstandingPaise,
        amountPaidPaise: sub.amountPaise,
        remainingBalancePaise: afterSummary.totalOutstandingPaise,
        snapshotJson: {
          schoolName: schoolRow?.name ?? 'Royal International School',
          schoolAddress: schoolRow?.address ?? '',
          schoolPhone: schoolRow?.phone ?? '',
          studentName: student.fullName,
          admissionNumber: student.admissionNumber,
          guardianName: student.guardianName,
          guardianPhone: student.guardianPhone,
          paymentMethod: 'UPI Online Verification',
          transactionReference: sub.upiReference,
          paymentDate: sub.paymentDate,
          verifiedBy: params.reviewerEmail,
          breakdown,
        },
        status: 'issued',
      })
      .returning();

    // Notify parent user
    await tx.insert(notifications).values({
      userId: sub.parentUserId,
      title: 'Fee Payment Verified & Receipt Issued',
      message: `Your UPI payment of ${formatPaiseToInr(sub.amountPaise)} (Ref: ${sub.upiReference}) for ${student.fullName} has been approved. Receipt ${receiptNumber} is ready.`,
      category: 'fee',
      linkPath: '/portal/parent',
    });

    await writeAuditLog({
      actorUserId: params.reviewerUserId,
      actorEmail: params.reviewerEmail,
      actorRole: params.reviewerRole,
      action: 'PAYMENT_SUBMISSION_APPROVED',
      entityType: 'payment',
      entityId: payment.id,
      details: {
        submissionId: sub.id,
        upiReference: sub.upiReference,
        amountPaise: sub.amountPaise,
        receiptNumber,
      },
    });

    return { payment, receipt };
  });
}

export async function recordOfflinePaymentTx(params: {
  studentId: number;
  amountPaise: number;
  paymentMethod: 'cash' | 'upi_offline' | 'cheque' | 'card';
  transactionReference: string;
  paymentDate: string;
  chequeNumber?: string;
  bankName?: string;
  chequeDate?: string;
  clearanceStatus?: 'cleared' | 'pending';
  feeAssignmentIds?: number[];
  actorUserId: number;
  actorEmail: string;
  actorRole: string;
}) {
  return db.transaction(async (tx) => {
    const studentRows = await tx.select().from(students).where(eq(students.id, params.studentId)).limit(1);
    const student = studentRows[0];
    if (!student) throw new Error('Student not found.');

    const existingRef = await tx
      .select({ id: payments.id })
      .from(payments)
      .where(eq(payments.transactionReference, params.transactionReference))
      .limit(1);
    if (existingRef.length > 0) {
      throw new Error('Duplicate transaction reference.');
    }

    const isCheque = params.paymentMethod === 'cheque';
    const effectiveClearance = isCheque ? (params.clearanceStatus || 'pending') : 'cleared';
    const effectiveStatus = effectiveClearance === 'cleared' ? 'settled' : 'pending_clearance';

    const [payment] = await tx
      .insert(payments)
      .values({
        studentId: student.id,
        academicYearId: student.academicYearId,
        amountPaise: params.amountPaise,
        paymentMethod: params.paymentMethod,
        transactionReference: params.transactionReference,
        chequeNumber: params.chequeNumber ?? '',
        bankName: params.bankName ?? '',
        chequeDate: params.chequeDate ?? '',
        clearanceStatus: effectiveClearance,
        status: effectiveStatus,
        paymentDate: params.paymentDate,
        verifiedBy: params.actorUserId,
      })
      .returning();

    let receipt = null;

    // Only settled (non-pending cheque) payments update student fee assignments & generate receipts
    if (effectiveClearance === 'cleared') {
      const assignments = await tx
        .select()
        .from(studentFeeAssignments)
        .where(eq(studentFeeAssignments.studentId, student.id));

      const beforeSummary = calculateFeeSummary(assignments);
      let remaining = params.amountPaise;
      const breakdown: Array<{ title: string; allocatedPaise: number }> = [];

      const ordered = [...assignments].sort((a, b) => {
        const aPref = params.feeAssignmentIds?.includes(a.id) ? 0 : 1;
        const bPref = params.feeAssignmentIds?.includes(b.id) ? 0 : 1;
        if (aPref !== bPref) return aPref - bPref;
        return a.dueDate.localeCompare(b.dueDate);
      });

      for (const a of ordered) {
        if (remaining <= 0) break;
        const out = computeOutstandingPaise(a);
        if (out <= 0) continue;
        const alloc = Math.min(out, remaining);
        const newPaid = a.paidPaise + alloc;
        await tx
          .update(studentFeeAssignments)
          .set({
            paidPaise: newPaid,
            status: computeAssignmentStatus(
              { ...a, paidPaise: newPaid },
              new Date().toISOString().slice(0, 10)
            ),
          })
          .where(eq(studentFeeAssignments.id, a.id));
        await tx.insert(paymentAllocations).values({
          paymentId: payment.id,
          studentFeeAssignmentId: a.id,
          amountPaise: alloc,
        });
        breakdown.push({ title: a.title, allocatedPaise: alloc });
        remaining -= alloc;
      }

      await tx.insert(financialLedger).values({
        studentId: student.id,
        paymentId: payment.id,
        entryType: 'credit_payment',
        amountPaise: params.amountPaise,
        description: `Offline ${params.paymentMethod} payment (${params.transactionReference})`,
        actorUserId: params.actorUserId,
      });

      const updatedAssignments = await tx
        .select()
        .from(studentFeeAssignments)
        .where(eq(studentFeeAssignments.studentId, student.id));
      const afterSummary = calculateFeeSummary(updatedAssignments);
      const schoolRow = (await tx.select().from(schools).limit(1))[0];
      const receiptNumber = `RIS-RCPT-${new Date().getFullYear()}-${String(payment.id).padStart(5, '0')}`;

      const [createdReceipt] = await tx
        .insert(receipts)
        .values({
          receiptNumber,
          paymentId: payment.id,
          studentId: student.id,
          previousBalancePaise: beforeSummary.totalOutstandingPaise,
          amountPaidPaise: params.amountPaise,
          remainingBalancePaise: afterSummary.totalOutstandingPaise,
          snapshotJson: {
            schoolName: schoolRow?.name ?? 'Royal International School',
            schoolAddress: schoolRow?.address ?? '',
            schoolPhone: schoolRow?.phone ?? '',
            studentName: student.fullName,
            admissionNumber: student.admissionNumber,
            guardianName: student.guardianName,
            guardianPhone: student.guardianPhone,
            paymentMethod: params.paymentMethod.toUpperCase(),
            transactionReference: params.transactionReference,
            paymentDate: params.paymentDate,
            verifiedBy: params.actorEmail,
            breakdown,
          },
          status: 'issued',
        })
        .returning();
      receipt = createdReceipt;
    }

    await writeAuditLog({
      actorUserId: params.actorUserId,
      actorEmail: params.actorEmail,
      actorRole: params.actorRole,
      action: 'OFFLINE_PAYMENT_RECORDED',
      entityType: 'payment',
      entityId: payment.id,
      details: {
        method: params.paymentMethod,
        clearanceStatus: effectiveClearance,
        amountPaise: params.amountPaise,
        reference: params.transactionReference,
      },
    });

    return { payment, receipt };
  });
}

export function computeAcademicGrade(obtained: number, max: number): { percentage: number; grade: string } {
  if (max <= 0) return { percentage: 0, grade: 'F' };
  const pct = Math.round((obtained / max) * 10000) / 100;
  let grade = 'F';
  if (pct >= 90) grade = 'A+';
  else if (pct >= 80) grade = 'A';
  else if (pct >= 70) grade = 'B+';
  else if (pct >= 60) grade = 'B';
  else if (pct >= 50) grade = 'C';
  else if (pct >= 35) grade = 'D';
  return { percentage: pct, grade };
}

export async function clearPendingChequeTx(params: {
  paymentId: number;
  clearanceStatus: 'cleared' | 'bounced';
  actorUserId: number;
  actorEmail: string;
  actorRole: string;
}) {
  return db.transaction(async (tx) => {
    const payRows = await tx.select().from(payments).where(eq(payments.id, params.paymentId)).limit(1);
    const pay = payRows[0];
    if (!pay) throw new Error('Payment not found.');
    if (pay.paymentMethod !== 'cheque') throw new Error('Only cheque payments can change clearance status.');
    if (pay.clearanceStatus !== 'pending') {
      throw new Error(`Cheque is already marked ${pay.clearanceStatus}.`);
    }

    if (params.clearanceStatus === 'bounced') {
      const [updated] = await tx
        .update(payments)
        .set({ clearanceStatus: 'bounced', status: 'bounced' })
        .where(eq(payments.id, pay.id))
        .returning();

      await writeAuditLog({
        actorUserId: params.actorUserId,
        actorEmail: params.actorEmail,
        actorRole: params.actorRole,
        action: 'CHEQUE_BOUNCED',
        entityType: 'payment',
        entityId: pay.id,
        details: { chequeNumber: pay.chequeNumber, amountPaise: pay.amountPaise },
      });
      return { payment: updated, receipt: null };
    }

    const [updated] = await tx
      .update(payments)
      .set({ clearanceStatus: 'cleared', status: 'settled' })
      .where(eq(payments.id, pay.id))
      .returning();

    const studentRows = await tx.select().from(students).where(eq(students.id, pay.studentId)).limit(1);
    const student = studentRows[0]!;
    const assignments = await tx
      .select()
      .from(studentFeeAssignments)
      .where(eq(studentFeeAssignments.studentId, student.id));

    const beforeSummary = calculateFeeSummary(assignments);
    let remaining = pay.amountPaise;
    const breakdown: Array<{ title: string; allocatedPaise: number }> = [];

    for (const a of [...assignments].sort((x, y) => x.dueDate.localeCompare(y.dueDate))) {
      if (remaining <= 0) break;
      const out = computeOutstandingPaise(a);
      if (out <= 0) continue;
      const alloc = Math.min(out, remaining);
      const newPaid = a.paidPaise + alloc;
      await tx
        .update(studentFeeAssignments)
        .set({
          paidPaise: newPaid,
          status: computeAssignmentStatus(
            { ...a, paidPaise: newPaid },
            new Date().toISOString().slice(0, 10)
          ),
        })
        .where(eq(studentFeeAssignments.id, a.id));
      await tx.insert(paymentAllocations).values({
        paymentId: pay.id,
        studentFeeAssignmentId: a.id,
        amountPaise: alloc,
      });
      breakdown.push({ title: a.title, allocatedPaise: alloc });
      remaining -= alloc;
    }

    await tx.insert(financialLedger).values({
      studentId: student.id,
      paymentId: pay.id,
      entryType: 'credit_payment',
      amountPaise: pay.amountPaise,
      description: `Cleared cheque #${pay.chequeNumber} (${pay.transactionReference})`,
      actorUserId: params.actorUserId,
    });

    const updatedAssignments = await tx
      .select()
      .from(studentFeeAssignments)
      .where(eq(studentFeeAssignments.studentId, student.id));
    const afterSummary = calculateFeeSummary(updatedAssignments);
    const schoolRow = (await tx.select().from(schools).limit(1))[0];
    const receiptNumber = `RIS-RCPT-${new Date().getFullYear()}-${String(pay.id).padStart(5, '0')}`;

    const [receipt] = await tx
      .insert(receipts)
      .values({
        receiptNumber,
        paymentId: pay.id,
        studentId: student.id,
        previousBalancePaise: beforeSummary.totalOutstandingPaise,
        amountPaidPaise: pay.amountPaise,
        remainingBalancePaise: afterSummary.totalOutstandingPaise,
        snapshotJson: {
          schoolName: schoolRow?.name ?? 'Royal International School',
          schoolAddress: schoolRow?.address ?? '',
          schoolPhone: schoolRow?.phone ?? '',
          studentName: student.fullName,
          admissionNumber: student.admissionNumber,
          guardianName: student.guardianName,
          guardianPhone: student.guardianPhone,
          paymentMethod: `CHEQUE CLEARED (#${pay.chequeNumber})`,
          transactionReference: pay.transactionReference,
          paymentDate: pay.paymentDate,
          verifiedBy: params.actorEmail,
          breakdown,
        },
        status: 'issued',
      })
      .returning();

    await writeAuditLog({
      actorUserId: params.actorUserId,
      actorEmail: params.actorEmail,
      actorRole: params.actorRole,
      action: 'CHEQUE_CLEARED',
      entityType: 'payment',
      entityId: pay.id,
      details: { chequeNumber: pay.chequeNumber, receiptNumber },
    });

    return { payment: updated, receipt };
  });
}

export async function reviewRefundTx(params: {
  refundId: number;
  decision: 'approved' | 'rejected';
  actorUserId: number;
  actorEmail: string;
  actorRole: string;
}) {
  return db.transaction(async (tx) => {
    const [ref] = await tx.select().from(refunds).where(eq(refunds.id, params.refundId)).limit(1);
    if (!ref || ref.status !== 'requested') {
      throw new Error('Refund request not pending.');
    }

    const [pay] = await tx.select().from(payments).where(eq(payments.id, ref.paymentId)).limit(1);
    if (!pay) {
      throw new Error('Original payment record not found.');
    }

    const todayIso = new Date().toISOString().slice(0, 10);
    const [saved] = await tx
      .update(refunds)
      .set({
        status: params.decision,
        approvedBy: params.actorUserId,
        refundDate: todayIso,
      })
      .where(eq(refunds.id, params.refundId))
      .returning();

    if (params.decision === 'approved') {
      const priorApproved = await tx
        .select({ amountPaise: refunds.amountPaise })
        .from(refunds)
        .where(and(eq(refunds.paymentId, ref.paymentId), eq(refunds.status, 'approved')));
      const totalApprovedPaise = priorApproved.reduce((s, r) => s + r.amountPaise, 0);
      if (totalApprovedPaise > pay.amountPaise) {
        throw new Error('Total approved refunds cannot exceed original payment amount.');
      }

      // Reverse allocated paidPaise across the payment's fee assignment allocations
      let remainingToReverse = ref.amountPaise;
      const allocs = await tx
        .select()
        .from(paymentAllocations)
        .where(eq(paymentAllocations.paymentId, pay.id));

      for (let i = allocs.length - 1; i >= 0 && remainingToReverse > 0; i--) {
        const alloc = allocs[i];
        const [assignment] = await tx
          .select()
          .from(studentFeeAssignments)
          .where(eq(studentFeeAssignments.id, alloc.studentFeeAssignmentId))
          .limit(1);
        if (!assignment || assignment.paidPaise <= 0) continue;

        const deduct = Math.min(remainingToReverse, alloc.amountPaise, assignment.paidPaise);
        if (deduct <= 0) continue;

        const nextPaid = Math.max(0, assignment.paidPaise - deduct);
        const nextStatus = computeAssignmentStatus({ ...assignment, paidPaise: nextPaid }, todayIso);
        await tx
          .update(studentFeeAssignments)
          .set({ paidPaise: nextPaid, status: nextStatus })
          .where(eq(studentFeeAssignments.id, assignment.id));

        remainingToReverse -= deduct;
      }

      // Update payment status so accounting reports reflect full vs partial refund
      const nextPayStatus = totalApprovedPaise >= pay.amountPaise ? 'refunded' : 'partially_refunded';
      await tx.update(payments).set({ status: nextPayStatus }).where(eq(payments.id, pay.id));

      await tx.insert(financialLedger).values({
        studentId: ref.studentId,
        paymentId: ref.paymentId,
        entryType: 'debit_refund',
        amountPaise: ref.amountPaise,
        description: `Approved refund: ${ref.reason}`,
        actorUserId: params.actorUserId,
      });

      const parentUserIds = await getUserNotificationTarget(ref.studentId);
      for (const pid of parentUserIds) {
        await tx.insert(notifications).values({
          userId: pid,
          title: 'Fee Refund Approved',
          message: `A refund of ${formatPaiseToInr(ref.amountPaise)} (Ref: ${pay.transactionReference}) has been approved and reflected in your student ledger.`,
          category: 'fee',
          linkPath: '/portal/parent',
        });
      }
    }

    await writeAuditLog({
      actorUserId: params.actorUserId,
      actorEmail: params.actorEmail,
      actorRole: params.actorRole,
      action: `REFUND_${params.decision.toUpperCase()}`,
      entityType: 'refund',
      entityId: params.refundId,
      details: { paymentId: ref.paymentId, amountPaise: ref.amountPaise },
    });

    return saved;
  });
}

export async function getUserNotificationTarget(studentId: number): Promise<number[]> {
  const rows = await db.execute(
    sql`SELECT DISTINCT p.user_id FROM parents p INNER JOIN parent_students ps ON ps.parent_id = p.id WHERE ps.student_id = ${studentId} AND p.user_id IS NOT NULL`
  );
  return rows.rows.map((r) => Number(r['user_id'])).filter((id) => Number.isFinite(id));
}
