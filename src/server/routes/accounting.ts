import path from 'node:path';
import multer from 'multer';
import { Router } from 'express';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  academicYears,
  bankStatements,
  classes,
  feeComponents,
  feeStructureItems,
  feeStructures,
  financialLedger,
  notifications,
  payments,
  paymentSubmissions,
  receipts,
  reconciliationRecords,
  refunds,
  schools,
  sections,
  studentFeeAssignments,
  students,
} from '../../db/schema.ts';
import {
  approvePaymentSubmissionTx,
  calculateFeeSummary,
  clearPendingChequeTx,
  computeAssignmentStatus,
  computeOutstandingPaise,
  formatPaiseToInr,
  parseBankCsv,
  recordOfflinePaymentTx,
} from '../domain/accounting.ts';
import { generateExcelReportBuffer, generateFeeReceiptPdf } from '../domain/pdf.ts';
import {
  getAuthorizedStudentIdsForParent,
  getStudentForUser,
  requireAuth,
  requireRoles,
  type AuthenticatedRequest,
} from '../rbac.ts';
import { ensurePrivateUploadDir, writeAuditLog } from '../security.ts';

const router = Router();

const screenshotStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, ensurePrivateUploadDir('payment_proofs')),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase().replace(/[^a-z0-9.]/g, '');
    cb(null, `upi_${Date.now()}_${Math.random().toString(36).slice(2, 8)}${ext}`);
  },
});

const proofUpload = multer({
  storage: screenshotStorage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
    cb(null, allowed.includes(file.mimetype));
  },
});

// Accountant Dashboard
router.get(
  '/dashboard',
  requireAuth,
  requireRoles('super_admin', 'school_admin', 'principal', 'accountant'),
  async (_req, res) => {
    try {
      const todayIso = new Date().toISOString().slice(0, 10);
      const monthPrefix = todayIso.slice(0, 7);
      const yearPrefix = todayIso.slice(0, 4);

      const weekAgo = new Date();
      weekAgo.setDate(weekAgo.getDate() - 7);
      const weekIso = weekAgo.toISOString().slice(0, 10);

      const allAssignments = await db.select().from(studentFeeAssignments);
      const summary = calculateFeeSummary(allAssignments);

      const allPayments = await db.select().from(payments).orderBy(desc(payments.id));
      const settled = allPayments.filter((p) => p.status === 'settled');

      let todayPaise = 0;
      let weeklyPaise = 0;
      let monthlyPaise = 0;
      let yearlyPaise = 0;
      const methodMap: Record<string, number> = {};

      for (const p of settled) {
        if (p.paymentDate === todayIso) todayPaise += p.amountPaise;
        if (p.paymentDate >= weekIso) weeklyPaise += p.amountPaise;
        if (p.paymentDate.startsWith(monthPrefix)) monthlyPaise += p.amountPaise;
        if (p.paymentDate.startsWith(yearPrefix)) yearlyPaise += p.amountPaise;
        methodMap[p.paymentMethod] = (methodMap[p.paymentMethod] || 0) + p.amountPaise;
      }

      const submissions = await db.select().from(paymentSubmissions);
      const pendingCount = submissions.filter((s) => s.status === 'pending_verification').length;
      const rejectedCount = submissions.filter((s) => s.status === 'rejected').length;

      const refundRows = await db.select().from(refunds);
      const totalRefundedPaise = refundRows
        .filter((r) => r.status === 'approved')
        .reduce((sum, r) => sum + r.amountPaise, 0);

      const overduePaise = allAssignments
        .filter((a) => computeAssignmentStatus(a, todayIso) === 'overdue')
        .reduce((sum, a) => sum + computeOutstandingPaise(a), 0);

      const recentTransactions = await db
        .select({
          id: payments.id,
          studentName: students.fullName,
          admissionNumber: students.admissionNumber,
          amountPaise: payments.amountPaise,
          paymentMethod: payments.paymentMethod,
          transactionReference: payments.transactionReference,
          clearanceStatus: payments.clearanceStatus,
          status: payments.status,
          paymentDate: payments.paymentDate,
        })
        .from(payments)
        .leftJoin(students, eq(payments.studentId, students.id))
        .orderBy(desc(payments.id))
        .limit(15);

      res.json({
        stats: {
          totalGeneratedPaise: summary.totalNetPaise,
          totalCollectedPaise: summary.totalPaidPaise,
          outstandingPaise: summary.totalOutstandingPaise,
          discountsPaise: summary.totalDiscountPaise,
          overduePaise,
          todayPaise,
          weeklyPaise,
          monthlyPaise,
          yearlyPaise,
          pendingVerificationCount: pendingCount,
          rejectedCount,
          totalRefundedPaise,
        },
        paymentMethodBreakdown: Object.entries(methodMap).map(([method, amountPaise]) => ({
          method,
          amountPaise,
        })),
        recentTransactions,
      });
    } catch (error) {
      console.error('Accountant dashboard error:', error);
      res.status(500).json({ error: 'Failed to load financial dashboard.' });
    }
  }
);

// Fee Components & Structures
router.get(
  '/fee-structures',
  requireAuth,
  requireRoles('super_admin', 'school_admin', 'accountant', 'principal'),
  async (_req, res) => {
    const components = await db.select().from(feeComponents).orderBy(feeComponents.id);
    const structures = await db.select().from(feeStructures).orderBy(desc(feeStructures.id));
    const items = await db.select().from(feeStructureItems);
    res.json({ components, structures, items });
  }
);

router.post(
  '/fee-components',
  requireAuth,
  requireRoles('super_admin', 'school_admin', 'accountant'),
  async (req: AuthenticatedRequest, res) => {
    try {
      const schema = z.object({
        code: z.string().min(2).max(16),
        name: z.string().min(2).max(100),
        amountRupees: z.coerce.number().positive(),
        frequency: z.enum(['monthly', 'quarterly', 'half_yearly', 'annual', 'one_time']),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid fee component fields.' });
        return;
      }
      const [school] = await db.select().from(schools).limit(1);
      const [created] = await db
        .insert(feeComponents)
        .values({
          schoolId: school.id,
          code: parsed.data.code.toUpperCase().trim(),
          name: parsed.data.name.trim(),
          defaultAmountPaise: Math.round(parsed.data.amountRupees * 100),
          frequency: parsed.data.frequency,
          isActive: true,
        })
        .returning();
      res.status(201).json({ component: created });
    } catch (error) {
      console.error('Create fee component error:', error);
      res.status(500).json({ error: 'Failed to create fee component.' });
    }
  }
);

router.patch(
  '/fee-components/:id/toggle',
  requireAuth,
  requireRoles('super_admin', 'school_admin', 'accountant'),
  async (req, res) => {
    const id = Number(req.params['id']);
    const [existing] = await db.select().from(feeComponents).where(eq(feeComponents.id, id)).limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Fee component not found.' });
      return;
    }
    const [updated] = await db
      .update(feeComponents)
      .set({ isActive: !existing.isActive })
      .where(eq(feeComponents.id, id))
      .returning();
    res.json({ component: updated });
  }
);

router.post(
  '/fee-structures',
  requireAuth,
  requireRoles('super_admin', 'school_admin', 'accountant'),
  async (req: AuthenticatedRequest, res) => {
    try {
      const schema = z.object({
        name: z.string().min(2).max(120),
        classId: z.coerce.number().int().positive().nullable().optional(),
        items: z
          .array(
            z.object({
              feeComponentId: z.coerce.number().int().positive(),
              amountRupees: z.coerce.number().positive(),
              dueDate: z.string().min(8),
            })
          )
          .min(1),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Provide structure name and at least one fee component item.' });
        return;
      }

      const [school] = await db.select().from(schools).limit(1);
      const [ay] = await db.select().from(academicYears).where(eq(academicYears.isCurrent, true)).limit(1);

      const created = await db.transaction(async (tx) => {
        const [structure] = await tx
          .insert(feeStructures)
          .values({
            schoolId: school.id,
            academicYearId: ay.id,
            classId: parsed.data.classId ?? null,
            name: parsed.data.name.trim(),
            isActive: true,
          })
          .returning();

        for (const item of parsed.data.items) {
          await tx.insert(feeStructureItems).values({
            feeStructureId: structure.id,
            feeComponentId: item.feeComponentId,
            amountPaise: Math.round(item.amountRupees * 100),
            dueDate: item.dueDate,
          });
        }
        return structure;
      });

      await writeAuditLog({
        actorUserId: req.authUser!.id,
        actorEmail: req.authUser!.email,
        actorRole: req.authUser!.roleKey,
        action: 'FEE_STRUCTURE_CREATED',
        entityType: 'fee_structure',
        entityId: created.id,
        details: { name: created.name, itemCount: parsed.data.items.length },
      });

      res.status(201).json({ structure: created });
    } catch (error) {
      console.error('Create fee structure error:', error);
      res.status(500).json({ error: 'Failed to create fee structure template.' });
    }
  }
);

router.post(
  '/apply-structure',
  requireAuth,
  requireRoles('super_admin', 'school_admin', 'accountant'),
  async (req: AuthenticatedRequest, res) => {
    try {
      const schema = z.object({
        feeStructureId: z.coerce.number().int().positive(),
        targetType: z.enum(['class', 'student']),
        classId: z.coerce.number().int().positive().optional(),
        studentId: z.coerce.number().int().positive().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid structure assignment payload.' });
        return;
      }

      const [structure] = await db
        .select()
        .from(feeStructures)
        .where(eq(feeStructures.id, parsed.data.feeStructureId))
        .limit(1);
      if (!structure) {
        res.status(404).json({ error: 'Fee structure not found.' });
        return;
      }

      const items = await db
        .select({
          id: feeStructureItems.id,
          feeComponentId: feeStructureItems.feeComponentId,
          amountPaise: feeStructureItems.amountPaise,
          dueDate: feeStructureItems.dueDate,
          componentName: feeComponents.name,
        })
        .from(feeStructureItems)
        .leftJoin(feeComponents, eq(feeStructureItems.feeComponentId, feeComponents.id))
        .where(eq(feeStructureItems.feeStructureId, structure.id));

      if (items.length === 0) {
        res.status(400).json({ error: 'Fee structure has no fee items.' });
        return;
      }

      let targetStudents: Array<{ id: number }> = [];
      if (parsed.data.targetType === 'student' && parsed.data.studentId) {
        targetStudents = [{ id: parsed.data.studentId }];
      } else {
        const cid = parsed.data.classId ?? structure.classId;
        if (cid) {
          targetStudents = await db
            .select({ id: students.id })
            .from(students)
            .where(and(eq(students.classId, cid), eq(students.status, 'active')));
        }
      }

      if (targetStudents.length === 0) {
        res.status(400).json({ error: 'No active students found for target selection.' });
        return;
      }

      await db.transaction(async (tx) => {
        for (const st of targetStudents) {
          for (const item of items) {
            const title = `${structure.name} — ${item.componentName || 'Fee Component'}`;
            await tx.insert(studentFeeAssignments).values({
              studentId: st.id,
              academicYearId: structure.academicYearId,
              feeComponentId: item.feeComponentId,
              title,
              dueDate: item.dueDate,
              amountPaise: item.amountPaise,
              discountPaise: 0,
              lateFeePaise: 0,
              paidPaise: 0,
              status: 'pending',
            });
            await tx.insert(financialLedger).values({
              studentId: st.id,
              entryType: 'debit_fee',
              amountPaise: item.amountPaise,
              description: `Fee structure applied: ${title}`,
              actorUserId: req.authUser!.id,
            });
          }
        }
      });

      await writeAuditLog({
        actorUserId: req.authUser!.id,
        actorEmail: req.authUser!.email,
        actorRole: req.authUser!.roleKey,
        action: 'FEE_STRUCTURE_APPLIED',
        entityType: 'fee_structure',
        entityId: structure.id,
        details: { studentCount: targetStudents.length, itemCount: items.length },
      });

      res.status(201).json({ assignedStudents: targetStudents.length, itemsPerStudent: items.length });
    } catch (error) {
      console.error('Apply fee structure error:', error);
      res.status(500).json({ error: 'Failed to apply fee structure.' });
    }
  }
);

router.post(
  '/assignments/:id/late-fee',
  requireAuth,
  requireRoles('super_admin', 'school_admin', 'accountant'),
  async (req: AuthenticatedRequest, res) => {
    try {
      const id = Number(req.params['id']);
      const schema = z.object({
        lateFeeRupees: z.coerce.number().min(0).default(0),
        discountRupees: z.coerce.number().min(0).default(0),
        reason: z.string().min(3),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Provide adjustment amount and reason.' });
        return;
      }

      const [existing] = await db
        .select()
        .from(studentFeeAssignments)
        .where(eq(studentFeeAssignments.id, id))
        .limit(1);
      if (!existing) {
        res.status(404).json({ error: 'Fee assignment not found.' });
        return;
      }

      const addedLatePaise = Math.round(parsed.data.lateFeeRupees * 100);
      const addedDiscPaise = Math.round(parsed.data.discountRupees * 100);
      const nextLate = existing.lateFeePaise + addedLatePaise;
      const nextDisc = Math.min(existing.amountPaise + nextLate, existing.discountPaise + addedDiscPaise);
      const nextStatus = computeAssignmentStatus({
        ...existing,
        lateFeePaise: nextLate,
        discountPaise: nextDisc,
      });

      const updated = await db.transaction(async (tx) => {
        const [saved] = await tx
          .update(studentFeeAssignments)
          .set({
            lateFeePaise: nextLate,
            discountPaise: nextDisc,
            discountReason: parsed.data.reason.trim(),
            status: nextStatus,
          })
          .where(eq(studentFeeAssignments.id, id))
          .returning();

        if (addedLatePaise > 0) {
          await tx.insert(financialLedger).values({
            studentId: existing.studentId,
            entryType: 'debit_fee',
            amountPaise: addedLatePaise,
            description: `Late fee added (${existing.title}): ${parsed.data.reason.trim()}`,
            actorUserId: req.authUser!.id,
          });
        }
        if (addedDiscPaise > 0) {
          await tx.insert(financialLedger).values({
            studentId: existing.studentId,
            entryType: 'credit_discount',
            amountPaise: addedDiscPaise,
            description: `Concession/discount (${existing.title}): ${parsed.data.reason.trim()}`,
            actorUserId: req.authUser!.id,
          });
        }
        return saved;
      });

      await writeAuditLog({
        actorUserId: req.authUser!.id,
        actorEmail: req.authUser!.email,
        actorRole: req.authUser!.roleKey,
        action: 'FEE_ADJUSTMENT_APPLIED',
        entityType: 'student_fee_assignment',
        entityId: id,
        details: { addedLatePaise, addedDiscPaise, reason: parsed.data.reason.trim() },
      });

      res.json({ assignment: updated });
    } catch (error) {
      console.error('Fee adjustment error:', error);
      res.status(500).json({ error: 'Failed to apply fee adjustment.' });
    }
  }
);

// Assign Fee Component to a Class or Specific Student
router.post(
  '/assign-fee',
  requireAuth,
  requireRoles('super_admin', 'school_admin', 'accountant'),
  async (req: AuthenticatedRequest, res) => {
    try {
      const schema = z.object({
        targetType: z.enum(['student', 'class']),
        studentId: z.coerce.number().int().positive().optional(),
        classId: z.coerce.number().int().positive().optional(),
        feeComponentId: z.coerce.number().int().positive(),
        title: z.string().min(2),
        dueDate: z.string().min(8),
        amountRupees: z.coerce.number().positive(),
        discountRupees: z.coerce.number().min(0).default(0),
        discountReason: z.string().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid fee assignment payload.' });
        return;
      }

      const [ay] = await db.select().from(academicYears).where(eq(academicYears.isCurrent, true)).limit(1);
      let targetStudents: Array<{ id: number }> = [];

      if (parsed.data.targetType === 'student' && parsed.data.studentId) {
        targetStudents = [{ id: parsed.data.studentId }];
      } else if (parsed.data.targetType === 'class' && parsed.data.classId) {
        targetStudents = await db
          .select({ id: students.id })
          .from(students)
          .where(and(eq(students.classId, parsed.data.classId), eq(students.status, 'active')));
      }

      if (targetStudents.length === 0) {
        res.status(400).json({ error: 'No matching active students found for assignment.' });
        return;
      }

      const amountPaise = Math.round(parsed.data.amountRupees * 100);
      const discountPaise = Math.round(parsed.data.discountRupees * 100);

      await db.transaction(async (tx) => {
        for (const st of targetStudents) {
          await tx.insert(studentFeeAssignments).values({
            studentId: st.id,
            academicYearId: ay.id,
            feeComponentId: parsed.data.feeComponentId,
            title: parsed.data.title.trim(),
            dueDate: parsed.data.dueDate,
            amountPaise,
            discountPaise,
            discountReason: parsed.data.discountReason?.trim() ?? '',
            paidPaise: 0,
            status: 'pending',
          });
          await tx.insert(financialLedger).values({
            studentId: st.id,
            entryType: 'debit_fee',
            amountPaise: Math.max(0, amountPaise - discountPaise),
            description: `Fee assigned: ${parsed.data.title}`,
            actorUserId: req.authUser!.id,
          });
        }
      });

      await writeAuditLog({
        actorUserId: req.authUser!.id,
        actorEmail: req.authUser!.email,
        actorRole: req.authUser!.roleKey,
        action: 'FEE_ASSIGNED',
        entityType: 'student_fee_assignment',
        entityId: parsed.data.targetType,
        details: { count: targetStudents.length, title: parsed.data.title, amountPaise },
      });

      res.status(201).json({ assignedCount: targetStudents.length });
    } catch (error) {
      console.error('Assign fee error:', error);
      res.status(500).json({ error: 'Failed to assign fees.' });
    }
  }
);

// Student Fee Ledger (Scoped for Parent / Student / Accountant / Admin)
router.get('/student-ledger/:studentId', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const studentId = Number(req.params['studentId']);
    const user = req.authUser!;

    if (user.roleKey === 'parent') {
      const allowed = await getAuthorizedStudentIdsForParent(user.id);
      if (!allowed.includes(studentId)) {
        res.status(403).json({ error: 'You are not authorized to view this student ledger.' });
        return;
      }
    } else if (user.roleKey === 'student') {
      const self = await getStudentForUser(user.id);
      if (!self || self.id !== studentId) {
        res.status(403).json({ error: 'You can only view your own fee ledger.' });
        return;
      }
    } else if (!['super_admin', 'school_admin', 'accountant', 'principal'].includes(user.roleKey)) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }

    const assignments = await db
      .select()
      .from(studentFeeAssignments)
      .where(eq(studentFeeAssignments.studentId, studentId))
      .orderBy(studentFeeAssignments.dueDate);

    const submissions = await db
      .select()
      .from(paymentSubmissions)
      .where(eq(paymentSubmissions.studentId, studentId))
      .orderBy(desc(paymentSubmissions.createdAt));

    const receiptRows = await db
      .select()
      .from(receipts)
      .where(eq(receipts.studentId, studentId))
      .orderBy(desc(receipts.createdAt));

    const todayIso = new Date().toISOString().slice(0, 10);
    const enriched = assignments.map((a) => ({
      ...a,
      effectiveStatus: computeAssignmentStatus(a, todayIso),
      outstandingPaise: computeOutstandingPaise(a),
    }));

    res.json({
      summary: calculateFeeSummary(assignments),
      assignments: enriched,
      submissions,
      receipts: receiptRows,
    });
  } catch (error) {
    console.error('Student ledger error:', error);
    res.status(500).json({ error: 'Unable to load student fee ledger.' });
  }
});

// Parent UPI Payment Submission
router.post(
  '/submissions',
  requireAuth,
  requireRoles('parent', 'super_admin', 'school_admin'),
  proofUpload.single('screenshot'),
  async (req: AuthenticatedRequest, res) => {
    try {
      const schema = z.object({
        studentId: z.coerce.number().int().positive(),
        amountRupees: z.coerce.number().positive(),
        upiReference: z.string().min(6).max(60),
        paymentDate: z.string().min(8),
        notes: z.string().max(400).optional(),
        feeAssignmentIds: z.string().optional(),
      });

      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Provide valid student, amount, UPI reference number, and date.' });
        return;
      }

      if (req.authUser!.roleKey === 'parent') {
        const allowed = await getAuthorizedStudentIdsForParent(req.authUser!.id);
        if (!allowed.includes(parsed.data.studentId)) {
          res.status(403).json({ error: 'You can only submit fee payments for your linked children.' });
          return;
        }
      }

      const normalizedRef = parsed.data.upiReference.trim().toUpperCase();
      const dupSub = await db
        .select({ id: paymentSubmissions.id })
        .from(paymentSubmissions)
        .where(eq(paymentSubmissions.upiReference, normalizedRef))
        .limit(1);
      const dupPay = await db
        .select({ id: payments.id })
        .from(payments)
        .where(eq(payments.transactionReference, normalizedRef))
        .limit(1);

      if (dupSub.length > 0 || dupPay.length > 0) {
        res.status(409).json({
          error: `Duplicate UPI Reference (${normalizedRef}) detected. This transaction has already been submitted or settled.`,
        });
        return;
      }

      if (!req.file) {
        res.status(400).json({ error: 'Payment screenshot image or PDF receipt is required for verification.' });
        return;
      }

      const amountPaise = Math.round(parsed.data.amountRupees * 100);
      let allocationJson: Array<{ feeAssignmentId: number; amountPaise: number }> = [];
      if (parsed.data.feeAssignmentIds) {
        try {
          const ids = JSON.parse(parsed.data.feeAssignmentIds) as number[];
          if (Array.isArray(ids)) {
            allocationJson = ids.map((id) => ({ feeAssignmentId: Number(id), amountPaise }));
          }
        } catch {
          // Fallback to auto oldest-first allocation on approval
        }
      }

      const [created] = await db
        .insert(paymentSubmissions)
        .values({
          studentId: parsed.data.studentId,
          parentUserId: req.authUser!.id,
          amountPaise,
          upiReference: normalizedRef,
          paymentDate: parsed.data.paymentDate,
          screenshotPath: `payment_proofs/${req.file.filename}`,
          notes: parsed.data.notes?.trim() ?? '',
          allocationJson,
          status: 'pending_verification',
        })
        .returning();

      await writeAuditLog({
        actorUserId: req.authUser!.id,
        actorEmail: req.authUser!.email,
        actorRole: req.authUser!.roleKey,
        action: 'UPI_SUBMISSION_CREATED',
        entityType: 'payment_submission',
        entityId: created.id,
        details: { studentId: parsed.data.studentId, upiReference: normalizedRef, amountPaise },
      });

      res.status(201).json({ submission: created });
    } catch (error) {
      console.error('Payment submission error:', error);
      res.status(500).json({ error: 'Failed to submit payment verification request.' });
    }
  }
);

// Accountant Verification Queue
router.get(
  '/submissions',
  requireAuth,
  requireRoles('super_admin', 'school_admin', 'accountant', 'principal'),
  async (req, res) => {
    const statusFilter = String(req.query['status'] || '').trim();
    const rows = await db
      .select({
        id: paymentSubmissions.id,
        studentId: paymentSubmissions.studentId,
        studentName: students.fullName,
        admissionNumber: students.admissionNumber,
        amountPaise: paymentSubmissions.amountPaise,
        upiReference: paymentSubmissions.upiReference,
        paymentDate: paymentSubmissions.paymentDate,
        screenshotPath: paymentSubmissions.screenshotPath,
        notes: paymentSubmissions.notes,
        status: paymentSubmissions.status,
        rejectionReason: paymentSubmissions.rejectionReason,
        createdAt: paymentSubmissions.createdAt,
      })
      .from(paymentSubmissions)
      .leftJoin(students, eq(paymentSubmissions.studentId, students.id))
      .orderBy(desc(paymentSubmissions.createdAt));

    const filtered = statusFilter ? rows.filter((r) => r.status === statusFilter) : rows;
    res.json({ submissions: filtered });
  }
);

router.post(
  '/submissions/:id/approve',
  requireAuth,
  requireRoles('super_admin', 'accountant'),
  async (req: AuthenticatedRequest, res) => {
    try {
      const id = Number(req.params['id']);
      const result = await approvePaymentSubmissionTx({
        submissionId: id,
        reviewerUserId: req.authUser!.id,
        reviewerEmail: req.authUser!.email,
        reviewerRole: req.authUser!.roleKey,
      });
      res.json(result);
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Approval failed.';
      res.status(400).json({ error: msg });
    }
  }
);

router.post(
  '/submissions/:id/reject',
  requireAuth,
  requireRoles('super_admin', 'accountant'),
  async (req: AuthenticatedRequest, res) => {
    try {
      const id = Number(req.params['id']);
      const schema = z.object({ reason: z.string().min(5, 'Rejection reason is required (min 5 chars).') });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Rejection reason is required.' });
        return;
      }

      const [existing] = await db
        .select()
        .from(paymentSubmissions)
        .where(eq(paymentSubmissions.id, id))
        .limit(1);
      if (!existing) {
        res.status(404).json({ error: 'Submission not found.' });
        return;
      }
      if (existing.status !== 'pending_verification') {
        res.status(400).json({ error: `Cannot reject submission already marked ${existing.status}.` });
        return;
      }

      const [updated] = await db
        .update(paymentSubmissions)
        .set({
          status: 'rejected',
          rejectionReason: parsed.data.reason.trim(),
          reviewedBy: req.authUser!.id,
          reviewedAt: new Date(),
        })
        .where(eq(paymentSubmissions.id, id))
        .returning();

      await db.insert(notifications).values({
        userId: existing.parentUserId,
        title: 'Fee Payment Verification Rejected',
        message: `Your payment submission (${existing.upiReference}) was rejected. Reason: ${parsed.data.reason.trim()}`,
        category: 'fee',
        linkPath: '/portal/parent',
      });

      await writeAuditLog({
        actorUserId: req.authUser!.id,
        actorEmail: req.authUser!.email,
        actorRole: req.authUser!.roleKey,
        action: 'PAYMENT_SUBMISSION_REJECTED',
        entityType: 'payment_submission',
        entityId: id,
        details: { reason: parsed.data.reason.trim(), upiReference: existing.upiReference },
      });

      res.json({ submission: updated });
    } catch (error) {
      console.error('Reject submission error:', error);
      res.status(500).json({ error: 'Failed to reject payment submission.' });
    }
  }
);

// Offline Payments (Cash, UPI, Cheque) & Cheque Clearance
router.post(
  '/offline-payments',
  requireAuth,
  requireRoles('super_admin', 'accountant'),
  async (req: AuthenticatedRequest, res) => {
    try {
      const schema = z.object({
        studentId: z.coerce.number().int().positive(),
        amountRupees: z.coerce.number().positive(),
        paymentMethod: z.enum(['cash', 'upi_offline', 'cheque', 'card']),
        transactionReference: z.string().min(3),
        paymentDate: z.string().min(8),
        chequeNumber: z.string().optional(),
        bankName: z.string().optional(),
        chequeDate: z.string().optional(),
        clearanceStatus: z.enum(['cleared', 'pending']).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid offline payment payload.' });
        return;
      }

      const result = await recordOfflinePaymentTx({
        studentId: parsed.data.studentId,
        amountPaise: Math.round(parsed.data.amountRupees * 100),
        paymentMethod: parsed.data.paymentMethod,
        transactionReference: parsed.data.transactionReference.trim().toUpperCase(),
        paymentDate: parsed.data.paymentDate,
        chequeNumber: parsed.data.chequeNumber,
        bankName: parsed.data.bankName,
        chequeDate: parsed.data.chequeDate,
        clearanceStatus: parsed.data.clearanceStatus,
        actorUserId: req.authUser!.id,
        actorEmail: req.authUser!.email,
        actorRole: req.authUser!.roleKey,
      });

      res.status(201).json(result);
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Failed to record offline payment.';
      res.status(400).json({ error: msg });
    }
  }
);

router.post(
  '/payments/:id/cheque-status',
  requireAuth,
  requireRoles('super_admin', 'accountant'),
  async (req: AuthenticatedRequest, res) => {
    try {
      const id = Number(req.params['id']);
      const { clearanceStatus } = z.object({ clearanceStatus: z.enum(['cleared', 'bounced']) }).parse(req.body);
      const result = await clearPendingChequeTx({
        paymentId: id,
        clearanceStatus,
        actorUserId: req.authUser!.id,
        actorEmail: req.authUser!.email,
        actorRole: req.authUser!.roleKey,
      });
      res.json(result);
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Failed to update cheque status.';
      res.status(400).json({ error: msg });
    }
  }
);

// Receipts List, PDF Download, Controlled Cancellation
router.get(
  '/receipts',
  requireAuth,
  requireRoles('super_admin', 'school_admin', 'accountant', 'principal'),
  async (_req, res) => {
    const rows = await db
      .select({
        id: receipts.id,
        receiptNumber: receipts.receiptNumber,
        studentId: receipts.studentId,
        studentName: students.fullName,
        admissionNumber: students.admissionNumber,
        amountPaidPaise: receipts.amountPaidPaise,
        previousBalancePaise: receipts.previousBalancePaise,
        remainingBalancePaise: receipts.remainingBalancePaise,
        status: receipts.status,
        cancelReason: receipts.cancelReason,
        createdAt: receipts.createdAt,
      })
      .from(receipts)
      .leftJoin(students, eq(receipts.studentId, students.id))
      .orderBy(desc(receipts.createdAt));

    res.json({ receipts: rows });
  }
);

router.get('/receipts/:id/pdf', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const id = Number(req.params['id']);
    const [rcpt] = await db.select().from(receipts).where(eq(receipts.id, id)).limit(1);
    if (!rcpt) {
      res.status(404).json({ error: 'Receipt not found.' });
      return;
    }

    const user = req.authUser!;
    if (user.roleKey === 'parent') {
      const allowed = await getAuthorizedStudentIdsForParent(user.id);
      if (!allowed.includes(rcpt.studentId)) {
        res.status(403).json({ error: 'Access denied to this receipt.' });
        return;
      }
    } else if (user.roleKey === 'student') {
      const self = await getStudentForUser(user.id);
      if (!self || self.id !== rcpt.studentId) {
        res.status(403).json({ error: 'Access denied.' });
        return;
      }
    } else if (!['super_admin', 'school_admin', 'accountant', 'principal'].includes(user.roleKey)) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }

    const [st] = await db
      .select({
        fullName: students.fullName,
        admissionNumber: students.admissionNumber,
        guardianName: students.guardianName,
        guardianPhone: students.guardianPhone,
        className: classes.name,
        sectionName: sections.name,
        ayName: academicYears.name,
      })
      .from(students)
      .leftJoin(classes, eq(students.classId, classes.id))
      .leftJoin(sections, eq(students.sectionId, sections.id))
      .leftJoin(academicYears, eq(students.academicYearId, academicYears.id))
      .where(eq(students.id, rcpt.studentId))
      .limit(1);

    const [school] = await db.select().from(schools).limit(1);
    const snap = rcpt.snapshotJson as Record<string, unknown>;

    const pdfBuf = await generateFeeReceiptPdf({
      schoolName: school?.name || 'Royal International School',
      schoolAddress: school?.address || '',
      schoolPhone: school?.phone || '',
      receiptNumber: rcpt.receiptNumber,
      receiptStatus: rcpt.status,
      studentName: st?.fullName || String(snap['studentName'] || ''),
      admissionNumber: st?.admissionNumber || String(snap['admissionNumber'] || ''),
      className: st?.className || '',
      sectionName: st?.sectionName || '',
      academicYear: st?.ayName || '2026-2027',
      guardianName: st?.guardianName || String(snap['guardianName'] || ''),
      guardianPhone: st?.guardianPhone || String(snap['guardianPhone'] || ''),
      paymentDate: String(snap['paymentDate'] || ''),
      paymentMethod: String(snap['paymentMethod'] || ''),
      transactionReference: String(snap['transactionReference'] || ''),
      verifiedBy: String(snap['verifiedBy'] || ''),
      previousBalancePaise: rcpt.previousBalancePaise,
      amountPaidPaise: rcpt.amountPaidPaise,
      remainingBalancePaise: rcpt.remainingBalancePaise,
      breakdown: Array.isArray(snap['breakdown'])
        ? (snap['breakdown'] as Array<{ title: string; allocatedPaise: number }>)
        : [],
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${rcpt.receiptNumber}.pdf"`);
    res.send(pdfBuf);
  } catch (error) {
    console.error('Receipt PDF error:', error);
    res.status(500).json({ error: 'Failed to generate receipt PDF.' });
  }
});

router.post(
  '/receipts/:id/cancel',
  requireAuth,
  requireRoles('super_admin', 'accountant'),
  async (req: AuthenticatedRequest, res) => {
    try {
      const id = Number(req.params['id']);
      const { reason } = z.object({ reason: z.string().min(5) }).parse(req.body);
      const [rcpt] = await db.select().from(receipts).where(eq(receipts.id, id)).limit(1);
      if (!rcpt || rcpt.status === 'cancelled') {
        res.status(400).json({ error: 'Receipt not found or already cancelled.' });
        return;
      }
      const [updated] = await db
        .update(receipts)
        .set({ status: 'cancelled', cancelReason: reason.trim(), cancelledBy: req.authUser!.id })
        .where(eq(receipts.id, id))
        .returning();

      await writeAuditLog({
        actorUserId: req.authUser!.id,
        actorEmail: req.authUser!.email,
        actorRole: req.authUser!.roleKey,
        action: 'RECEIPT_CANCELLED',
        entityType: 'receipt',
        entityId: id,
        details: { receiptNumber: rcpt.receiptNumber, reason: reason.trim() },
      });

      res.json({ receipt: updated });
    } catch (error) {
      console.error('Cancel receipt error:', error);
      res.status(400).json({ error: 'Failed to cancel receipt.' });
    }
  }
);

// Refunds Management
router.get(
  '/refunds',
  requireAuth,
  requireRoles('super_admin', 'accountant', 'principal'),
  async (_req, res) => {
    const rows = await db
      .select({
        id: refunds.id,
        paymentId: refunds.paymentId,
        studentId: refunds.studentId,
        studentName: students.fullName,
        admissionNumber: students.admissionNumber,
        amountPaise: refunds.amountPaise,
        reason: refunds.reason,
        status: refunds.status,
        refundDate: refunds.refundDate,
        createdAt: refunds.createdAt,
      })
      .from(refunds)
      .leftJoin(students, eq(refunds.studentId, students.id))
      .orderBy(desc(refunds.createdAt));
    res.json({ refunds: rows });
  }
);

router.post(
  '/refunds',
  requireAuth,
  requireRoles('super_admin', 'accountant'),
  async (req: AuthenticatedRequest, res) => {
    try {
      const schema = z.object({
        paymentId: z.coerce.number().int().positive(),
        amountRupees: z.coerce.number().positive(),
        reason: z.string().min(5),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Valid payment, refund amount, and reason are required.' });
        return;
      }

      const [pay] = await db.select().from(payments).where(eq(payments.id, parsed.data.paymentId)).limit(1);
      if (!pay || pay.status !== 'settled') {
        res.status(400).json({ error: 'Only settled payments can be refunded.' });
        return;
      }
      const amountPaise = Math.round(parsed.data.amountRupees * 100);
      if (amountPaise > pay.amountPaise) {
        res.status(400).json({ error: 'Refund amount cannot exceed original payment amount.' });
        return;
      }

      const [created] = await db
        .insert(refunds)
        .values({
          paymentId: pay.id,
          studentId: pay.studentId,
          amountPaise,
          reason: parsed.data.reason.trim(),
          status: 'requested',
          requestedBy: req.authUser!.id,
        })
        .returning();

      res.status(201).json({ refund: created });
    } catch (error) {
      console.error('Create refund request error:', error);
      res.status(500).json({ error: 'Failed to create refund request.' });
    }
  }
);

router.post(
  '/refunds/:id/review',
  requireAuth,
  requireRoles('super_admin', 'principal', 'accountant'),
  async (req: AuthenticatedRequest, res) => {
    try {
      const id = Number(req.params['id']);
      const { decision } = z.object({ decision: z.enum(['approved', 'rejected']) }).parse(req.body);

      const updated = await db.transaction(async (tx) => {
        const [ref] = await tx.select().from(refunds).where(eq(refunds.id, id)).limit(1);
        if (!ref || ref.status !== 'requested') throw new Error('Refund request not pending.');

        const [saved] = await tx
          .update(refunds)
          .set({
            status: decision,
            approvedBy: req.authUser!.id,
            refundDate: new Date().toISOString().slice(0, 10),
          })
          .where(eq(refunds.id, id))
          .returning();

        if (decision === 'approved') {
          await tx.insert(financialLedger).values({
            studentId: ref.studentId,
            paymentId: ref.paymentId,
            entryType: 'debit_refund',
            amountPaise: ref.amountPaise,
            description: `Approved refund: ${ref.reason}`,
            actorUserId: req.authUser!.id,
          });
        }
        return saved;
      });

      await writeAuditLog({
        actorUserId: req.authUser!.id,
        actorEmail: req.authUser!.email,
        actorRole: req.authUser!.roleKey,
        action: `REFUND_${decision.toUpperCase()}`,
        entityType: 'refund',
        entityId: id,
      });

      res.json({ refund: updated });
    } catch (error: unknown) {
      res.status(400).json({ error: error instanceof Error ? error.message : 'Refund review failed.' });
    }
  }
);

// Bank Statement CSV Reconciliation
router.post(
  '/reconciliation/import-csv',
  requireAuth,
  requireRoles('super_admin', 'accountant'),
  async (req: AuthenticatedRequest, res) => {
    try {
      const { csvContent } = z.object({ csvContent: z.string().min(10) }).parse(req.body);
      const parsedRows = parseBankCsv(csvContent);
      if (parsedRows.length === 0) {
        res.status(400).json({ error: 'No valid CSV rows found. Expected columns: date,reference,amount,note' });
        return;
      }

      const batchCode = `REC-${Date.now()}`;
      const results: Array<{ upiReference: string; matchStatus: string; amountPaise: number }> = [];

      await db.transaction(async (tx) => {
        const seenRefs = new Set<string>();
        for (const row of parsedRows) {
          const [stmt] = await tx
            .insert(bankStatements)
            .values({
              batchCode,
              transactionDate: row.transactionDate,
              upiReference: row.upiReference,
              amountPaise: row.amountPaise,
              payerNote: row.payerNote,
              uploadedBy: req.authUser!.id,
            })
            .returning();

          const payRows = await tx
            .select()
            .from(payments)
            .where(eq(payments.transactionReference, row.upiReference))
            .limit(1);

          let matchStatus = 'unmatched_bank';
          let paymentId: number | null = null;
          let notes = 'No matching ERP payment record found';

          if (seenRefs.has(row.upiReference)) {
            matchStatus = 'duplicate_detected';
            notes = 'Duplicate UPI reference within imported CSV batch';
          } else if (payRows[0]) {
            paymentId = payRows[0].id;
            if (payRows[0].amountPaise === row.amountPaise) {
              matchStatus = 'matched';
              notes = 'Exact reference and amount match';
            } else {
              matchStatus = 'investigating';
              notes = `Amount mismatch: Bank ${formatPaiseToInr(row.amountPaise)} vs ERP ${formatPaiseToInr(payRows[0].amountPaise)}`;
            }
          }
          seenRefs.add(row.upiReference);

          await tx.insert(reconciliationRecords).values({
            bankStatementId: stmt.id,
            paymentId,
            matchStatus,
            notes,
            reconciledBy: req.authUser!.id,
          });

          results.push({ upiReference: row.upiReference, matchStatus, amountPaise: row.amountPaise });
        }
      });

      res.status(201).json({ batchCode, imported: results.length, results });
    } catch (error) {
      console.error('Reconciliation import error:', error);
      res.status(400).json({ error: 'Failed to import and reconcile bank statement CSV.' });
    }
  }
);

router.get(
  '/reconciliation',
  requireAuth,
  requireRoles('super_admin', 'accountant', 'principal'),
  async (_req, res) => {
    const rows = await db
      .select({
        id: reconciliationRecords.id,
        matchStatus: reconciliationRecords.matchStatus,
        notes: reconciliationRecords.notes,
        createdAt: reconciliationRecords.createdAt,
        batchCode: bankStatements.batchCode,
        transactionDate: bankStatements.transactionDate,
        upiReference: bankStatements.upiReference,
        amountPaise: bankStatements.amountPaise,
        paymentId: reconciliationRecords.paymentId,
      })
      .from(reconciliationRecords)
      .leftJoin(bankStatements, eq(reconciliationRecords.bankStatementId, bankStatements.id))
      .orderBy(desc(reconciliationRecords.id))
      .limit(100);

    res.json({ records: rows });
  }
);

// Comprehensive Financial Reports & Excel Export
router.get(
  '/reports',
  requireAuth,
  requireRoles('super_admin', 'school_admin', 'accountant', 'principal'),
  async (req, res) => {
    try {
      const fromDate = String(req.query['from'] || '');
      const toDate = String(req.query['to'] || '');
      const classIdFilter = req.query['classId'] ? Number(req.query['classId']) : null;
      const todayIso = new Date().toISOString().slice(0, 10);

      const payRows = await db
        .select({
          id: payments.id,
          studentId: payments.studentId,
          studentName: students.fullName,
          admissionNumber: students.admissionNumber,
          classId: students.classId,
          className: classes.name,
          sectionName: sections.name,
          amountPaise: payments.amountPaise,
          paymentMethod: payments.paymentMethod,
          transactionReference: payments.transactionReference,
          clearanceStatus: payments.clearanceStatus,
          status: payments.status,
          paymentDate: payments.paymentDate,
        })
        .from(payments)
        .leftJoin(students, eq(payments.studentId, students.id))
        .leftJoin(classes, eq(students.classId, classes.id))
        .leftJoin(sections, eq(students.sectionId, sections.id))
        .orderBy(desc(payments.paymentDate));

      const filteredPayments = payRows.filter((p) => {
        if (fromDate && p.paymentDate < fromDate) return false;
        if (toDate && p.paymentDate > toDate) return false;
        if (classIdFilter && p.classId !== classIdFilter) return false;
        return true;
      });

      const assignmentRows = await db
        .select({
          id: studentFeeAssignments.id,
          studentId: studentFeeAssignments.studentId,
          studentName: students.fullName,
          admissionNumber: students.admissionNumber,
          classId: students.classId,
          className: classes.name,
          sectionName: sections.name,
          title: studentFeeAssignments.title,
          dueDate: studentFeeAssignments.dueDate,
          amountPaise: studentFeeAssignments.amountPaise,
          discountPaise: studentFeeAssignments.discountPaise,
          lateFeePaise: studentFeeAssignments.lateFeePaise,
          paidPaise: studentFeeAssignments.paidPaise,
        })
        .from(studentFeeAssignments)
        .leftJoin(students, eq(studentFeeAssignments.studentId, students.id))
        .leftJoin(classes, eq(students.classId, classes.id))
        .leftJoin(sections, eq(students.sectionId, sections.id));

      const filteredAssignments = assignmentRows.filter((a) => !classIdFilter || a.classId === classIdFilter);

      const defaultersMap: Record<
        number,
        {
          studentId: number;
          studentName: string;
          admissionNumber: string;
          className: string;
          sectionName: string;
          outstandingPaise: number;
          overduePaise: number;
        }
      > = {};

      for (const a of filteredAssignments) {
        const out = computeOutstandingPaise(a);
        if (out <= 0) continue;
        if (!defaultersMap[a.studentId]) {
          defaultersMap[a.studentId] = {
            studentId: a.studentId,
            studentName: a.studentName || '',
            admissionNumber: a.admissionNumber || '',
            className: a.className || '',
            sectionName: a.sectionName || '',
            outstandingPaise: 0,
            overduePaise: 0,
          };
        }
        defaultersMap[a.studentId].outstandingPaise += out;
        if (a.dueDate < todayIso) {
          defaultersMap[a.studentId].overduePaise += out;
        }
      }

      res.json({
        collectionSummary: calculateFeeSummary(filteredAssignments),
        payments: filteredPayments,
        defaulters: Object.values(defaultersMap).sort((a, b) => b.outstandingPaise - a.outstandingPaise),
      });
    } catch (error) {
      console.error('Financial reports error:', error);
      res.status(500).json({ error: 'Unable to generate financial reports.' });
    }
  }
);

router.get(
  '/reports/export.xlsx',
  requireAuth,
  requireRoles('super_admin', 'school_admin', 'accountant', 'principal'),
  async (_req, res) => {
    try {
      const payRows = await db
        .select({
          paymentDate: payments.paymentDate,
          studentName: students.fullName,
          admissionNumber: students.admissionNumber,
          paymentMethod: payments.paymentMethod,
          transactionReference: payments.transactionReference,
          amountPaise: payments.amountPaise,
          status: payments.status,
        })
        .from(payments)
        .leftJoin(students, eq(payments.studentId, students.id))
        .orderBy(desc(payments.paymentDate));

      const buffer = await generateExcelReportBuffer({
        sheetName: 'Fee Collections',
        headers: ['Date', 'Student Name', 'Admission No', 'Method', 'Reference', 'Amount (INR)', 'Status'],
        rows: payRows.map((p) => [
          p.paymentDate,
          p.studentName || '',
          p.admissionNumber || '',
          p.paymentMethod,
          p.transactionReference,
          Number((p.amountPaise / 100).toFixed(2)),
          p.status,
        ]),
      });

      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader('Content-Disposition', 'attachment; filename="Royal_School_Fee_Report.xlsx"');
      res.send(buffer);
    } catch (error) {
      console.error('Excel export error:', error);
      res.status(500).json({ error: 'Failed to export Excel report.' });
    }
  }
);

export default router;
