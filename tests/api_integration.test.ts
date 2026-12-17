import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq, inArray, like } from 'drizzle-orm';

process.env['VITEST'] = 'true';

import { createApp } from '../server.ts';
import { db } from '../src/db/index.ts';
import {
  admissionEnquiries,
  attendanceCorrectionLogs,
  attendanceRecords,
  auditLogs,
  classes,
  employeeTasks,
  employees,
  examinationSchedules,
  examinations,
  feeComponents,
  feeStructureItems,
  feeStructures,
  financialLedger,
  generatedDocuments,
  homework,
  marks,
  notifications,
  parentStudents,
  parents,
  paymentAllocations,
  paymentSubmissions,
  payments,
  receipts,
  refunds,
  rfidCardHistory,
  rfidCards,
  rfidEvents,
  sections,
  studentFeeAssignments,
  students,
  studyMaterials,
  subjects,
  submissions,
  users,
  vehicles,
} from '../src/db/schema.ts';
import { PRIVATE_UPLOAD_ROOT, resolvePrivateFilePath } from '../src/server/security.ts';

let server: http.Server;
let baseUrl = '';

const tokens: Record<string, string> = {};
const createdIds = {
  userIds: [] as number[],
  parentIds: [] as number[],
  studentIds: [] as number[],
  enquiryIds: [] as number[],
  feeStructureIds: [] as number[],
  examIds: [] as number[],
  homeworkIds: [] as number[],
  materialIds: [] as number[],
  taskIds: [] as number[],
  documentIds: [] as number[],
  vehicleIds: [] as number[],
  cardIds: [] as number[],
  uploadedRelPaths: [] as string[],
};

const TEST_TAG = `TESTINT_${Date.now()}`;

async function api(pathStr: string, opts: RequestInit & { token?: string; extraHeaders?: Record<string, string> } = {}) {
  const headers = new Headers(opts.headers);
  if (opts.token) {
    headers.set('Authorization', `Bearer ${opts.token}`);
  }
  if (opts.extraHeaders) {
    for (const [k, v] of Object.entries(opts.extraHeaders)) {
      headers.set(k, v);
    }
  }
  if (opts.body && typeof opts.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(`${baseUrl}${pathStr}`, { ...opts, headers });
}

async function loginRole(email: string, password = 'RoyalDemo#2026'): Promise<string> {
  const res = await api('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
  expect(res.status).toBe(200);
  const data = (await res.json()) as { token: string };
  return data.token;
}

describe('Royal International School ERP — HTTP API, RBAC & DB Integration Tests', () => {
  let grade8Id = 0;
  let grade8ASecId = 0;
  let grade1Id = 0;
  let grade1ASecId = 0;
  let mathSubjectId = 0;
  let scienceSubjectId = 0;
  let feeTuitionCompId = 0;
  let staffEmployeeId = 0;
  let seededStudent1Id = 0;
  let seededStudent3Id = 0;
  let seededExamId = 0;
  let testStudentId = 0;
  let testParentToken = '';
  let testParentUserId = 0;
  let testParentId = 0;

  beforeAll(async () => {
    const app = await createApp({ skipVite: true });
    server = http.createServer(app);
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;

    // Trigger lazy seed via health/overview
    const overviewRes = await api('/api/public/overview');
    expect(overviewRes.status).toBe(200);

    tokens['super_admin'] = await loginRole('superadmin@royalschool.demo');
    tokens['school_admin'] = await loginRole('admin@royalschool.demo');
    tokens['principal'] = await loginRole('principal@royalschool.demo');
    tokens['accountant'] = await loginRole('accountant@royalschool.demo');
    tokens['teacher'] = await loginRole('teacher@royalschool.demo');
    tokens['parent'] = await loginRole('parent@royalschool.demo');
    tokens['student'] = await loginRole('student@royalschool.demo');
    tokens['employee'] = await loginRole('employee@royalschool.demo');

    // Locate seeded metadata cleanly
    const clsRows = await db.select().from(classes);
    const secRows = await db.select().from(sections);
    const subRows = await db.select().from(subjects);
    const compRows = await db.select().from(feeComponents);
    const stRows = await db.select().from(students);
    const empRows = await db.select().from(employees);
    const examRows = await db.select().from(examinations);

    const g8 = clsRows.find((c) => c.name === 'Grade 8')!;
    const g1 = clsRows.find((c) => c.name === 'Grade 1')!;
    grade8Id = g8.id;
    grade1Id = g1.id;
    grade8ASecId = secRows.find((s) => s.classId === g8.id && s.name === 'A')!.id;
    grade1ASecId = secRows.find((s) => s.classId === g1.id && s.name === 'A')!.id;
    mathSubjectId = subRows.find((s) => s.code === 'MAT')!.id;
    scienceSubjectId = subRows.find((s) => s.code === 'SCI')!.id;
    feeTuitionCompId = compRows.find((c) => c.code === 'TUI')!.id;
    staffEmployeeId = empRows.find((e) => e.email === 'employee@royalschool.demo')!.id;
    seededStudent1Id = stRows.find((s) => s.admissionNumber === 'RIS-2026-0001')!.id;
    seededStudent3Id = stRows.find((s) => s.admissionNumber === 'RIS-2026-0003')!.id;
    seededExamId = examRows[0]!.id;

    // Create an isolated synthetic parent + student for mutating integration workflows
    const regRes = await api('/api/auth/register-parent', {
      method: 'POST',
      body: JSON.stringify({
        fullName: `${TEST_TAG} Parent`,
        email: `${TEST_TAG.toLowerCase()}@test.local`,
        phone: '+91-90999-11111',
        password: 'TestParent#2026',
        address: 'Test Block',
      }),
    });
    expect(regRes.status).toBe(201);
    const regBody = (await regRes.json()) as { token: string; user: { id: number; permissions: string[] } };
    expect(Array.isArray(regBody.user.permissions)).toBe(true);
    expect(regBody.user.permissions.length).toBeGreaterThan(0);
    testParentToken = regBody.token;
    testParentUserId = regBody.user.id;
    createdIds.userIds.push(testParentUserId);

    const [pRow] = await db.select().from(parents).where(eq(parents.userId, testParentUserId)).limit(1);
    testParentId = pRow.id;
    createdIds.parentIds.push(testParentId);

    const stCreateRes = await api('/api/admin/students', {
      method: 'POST',
      token: tokens['school_admin'],
      body: JSON.stringify({
        fullName: `${TEST_TAG} Student`,
        dob: '2014-04-10',
        gender: 'Female',
        classId: grade1Id,
        sectionId: grade1ASecId,
        guardianName: `${TEST_TAG} Parent`,
        guardianPhone: '+91-90999-11111',
        guardianEmail: `${TEST_TAG.toLowerCase()}@test.local`,
      }),
    });
    expect(stCreateRes.status).toBe(201);
    const stBody = (await stCreateRes.json()) as { student: { id: number } };
    testStudentId = stBody.student.id;
    createdIds.studentIds.push(testStudentId);
  });

  afterAll(async () => {
    try {
      // Restore demoMode true & ensure seeded employee active just in case
      await api('/api/admin/settings', {
        method: 'PATCH',
        token: tokens['super_admin'],
        body: JSON.stringify({ demoMode: true }),
      }).catch(() => {});

      // Clean up synthetic test records in foreign-key dependency order
      if (createdIds.studentIds.length > 0) {
        const payRows = await db
          .select({ id: payments.id })
          .from(payments)
          .where(inArray(payments.studentId, createdIds.studentIds));
        const payIds = payRows.map((p) => p.id);

        if (payIds.length > 0) {
          await db.delete(refunds).where(inArray(refunds.paymentId, payIds));
          await db.delete(receipts).where(inArray(receipts.paymentId, payIds));
          await db.delete(paymentAllocations).where(inArray(paymentAllocations.paymentId, payIds));
        }
        await db.delete(financialLedger).where(inArray(financialLedger.studentId, createdIds.studentIds));
        if (payIds.length > 0) {
          await db.delete(payments).where(inArray(payments.id, payIds));
        }
        await db.delete(paymentSubmissions).where(inArray(paymentSubmissions.studentId, createdIds.studentIds));
        await db.delete(studentFeeAssignments).where(inArray(studentFeeAssignments.studentId, createdIds.studentIds));
        await db.delete(marks).where(inArray(marks.studentId, createdIds.studentIds));
        await db.delete(submissions).where(inArray(submissions.studentId, createdIds.studentIds));

        const attRows = await db
          .select({ id: attendanceRecords.id })
          .from(attendanceRecords)
          .where(inArray(attendanceRecords.studentId, createdIds.studentIds));
        if (attRows.length > 0) {
          await db
            .delete(attendanceCorrectionLogs)
            .where(inArray(attendanceCorrectionLogs.attendanceRecordId, attRows.map((a) => a.id)));
          await db.delete(attendanceRecords).where(inArray(attendanceRecords.id, attRows.map((a) => a.id)));
        }

        await db.delete(rfidEvents).where(inArray(rfidEvents.studentId, createdIds.studentIds));
        await db.delete(rfidCardHistory).where(inArray(rfidCardHistory.studentId, createdIds.studentIds));
        await db.delete(rfidCards).where(inArray(rfidCards.studentId, createdIds.studentIds));
        await db.delete(generatedDocuments).where(inArray(generatedDocuments.studentId, createdIds.studentIds));
        await db.delete(parentStudents).where(inArray(parentStudents.studentId, createdIds.studentIds));
        await db.delete(students).where(inArray(students.id, createdIds.studentIds));
      }

      if (createdIds.cardIds.length > 0) {
        await db.delete(rfidCardHistory).where(inArray(rfidCardHistory.cardId, createdIds.cardIds));
        await db.delete(rfidCards).where(inArray(rfidCards.id, createdIds.cardIds));
      }
      await db.delete(rfidEvents).where(like(rfidEvents.eventUuid, `${TEST_TAG}%`));

      if (createdIds.examIds.length > 0) {
        await db.delete(marks).where(inArray(marks.examinationId, createdIds.examIds));
        await db.delete(examinationSchedules).where(inArray(examinationSchedules.examinationId, createdIds.examIds));
        await db.delete(examinations).where(inArray(examinations.id, createdIds.examIds));
      }
      if (createdIds.homeworkIds.length > 0) {
        await db.delete(submissions).where(inArray(submissions.homeworkId, createdIds.homeworkIds));
        await db.delete(homework).where(inArray(homework.id, createdIds.homeworkIds));
      }
      if (createdIds.materialIds.length > 0) {
        await db.delete(studyMaterials).where(inArray(studyMaterials.id, createdIds.materialIds));
      }
      if (createdIds.feeStructureIds.length > 0) {
        await db.delete(feeStructureItems).where(inArray(feeStructureItems.feeStructureId, createdIds.feeStructureIds));
        await db.delete(feeStructures).where(inArray(feeStructures.id, createdIds.feeStructureIds));
      }
      if (createdIds.enquiryIds.length > 0) {
        await db.delete(admissionEnquiries).where(inArray(admissionEnquiries.id, createdIds.enquiryIds));
      }
      if (createdIds.taskIds.length > 0) {
        await db.delete(employeeTasks).where(inArray(employeeTasks.id, createdIds.taskIds));
      }
      if (createdIds.documentIds.length > 0) {
        await db.delete(generatedDocuments).where(inArray(generatedDocuments.id, createdIds.documentIds));
      }
      if (createdIds.vehicleIds.length > 0) {
        await db.delete(vehicles).where(inArray(vehicles.id, createdIds.vehicleIds));
      }
      if (createdIds.parentIds.length > 0) {
        await db.delete(parentStudents).where(inArray(parentStudents.parentId, createdIds.parentIds));
        await db.delete(parents).where(inArray(parents.id, createdIds.parentIds));
      }
      if (createdIds.userIds.length > 0) {
        await db.delete(notifications).where(inArray(notifications.userId, createdIds.userIds));
        await db.delete(auditLogs).where(inArray(auditLogs.actorUserId, createdIds.userIds));
        await db.delete(users).where(inArray(users.id, createdIds.userIds));
      }

      for (const rel of createdIds.uploadedRelPaths) {
        const resolved = resolvePrivateFilePath(rel);
        if (resolved && resolved.startsWith(PRIVATE_UPLOAD_ROOT) && fs.existsSync(resolved)) {
          fs.unlinkSync(resolved);
        }
      }
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  // ==================== 1. AUTHENTICATION, SESSIONS & SECURITY POCs ====================
  it('blocks unauthenticated protected API requests and ensures legacy /api/users mount is unmounted', async () => {
    const unauth = await api('/api/admin/dashboard');
    expect(unauth.status).toBe(401);

    const legacyUsers = await api('/api/users', { token: tokens['super_admin'] });
    expect(legacyUsers.status).toBe(404);
  });

  it('blocks login when a user account is deactivated and restores access cleanly', async () => {
    const [empUser] = await db.select().from(users).where(eq(users.email, 'employee@royalschool.demo')).limit(1);
    const deactRes = await api(`/api/admin/users/${empUser.id}/status`, {
      method: 'PATCH',
      token: tokens['super_admin'],
      body: JSON.stringify({ isActive: false }),
    });
    expect(deactRes.status).toBe(200);

    try {
      const loginBlocked = await api('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: 'employee@royalschool.demo', password: 'RoyalDemo#2026' }),
      });
      expect(loginBlocked.status).toBe(403);
    } finally {
      await api(`/api/admin/users/${empUser.id}/status`, {
        method: 'PATCH',
        token: tokens['super_admin'],
        body: JSON.stringify({ isActive: true }),
      });
    }

    // school_admin cannot deactivate a super_admin account
    const [saUser] = await db.select().from(users).where(eq(users.email, 'superadmin@royalschool.demo')).limit(1);
    const demoteSa = await api(`/api/admin/users/${saUser.id}/status`, {
      method: 'PATCH',
      token: tokens['school_admin'],
      body: JSON.stringify({ isActive: false }),
    });
    expect(demoteSa.status).toBe(403);
  });

  it('blocks path traversal on /api/admin/private-file and rejects unsafe URL schemes on CMS/Settings', async () => {
    const traversalRes = await api('/api/admin/private-file?path=..%2f..%2fetc%2fpasswd', {
      token: tokens['super_admin'],
    });
    expect([403, 404]).toContain(traversalRes.status);

    const unsafeUpi = await api('/api/admin/settings', {
      method: 'PATCH',
      token: tokens['school_admin'],
      body: JSON.stringify({ upiPaymentLink: 'javascript:alert(1)' }),
    });
    expect(unsafeUpi.status).toBe(400);

    const unsafeGallery = await api('/api/admin/cms/gallery', {
      method: 'POST',
      token: tokens['school_admin'],
      body: JSON.stringify({
        title: 'Bad Link',
        category: 'Campus',
        imageUrl: 'javascript:alert(1)',
      }),
    });
    expect(unsafeGallery.status).toBe(400);
  });

  it('enforces RBAC isolation across exam marks, report card PDFs, certificates, HR tasks, and teacher classes', async () => {
    // 1. Employee and Accountant are forbidden from exam marks and report card PDFs
    const empMarks = await api(`/api/academics/exams/${seededExamId}/marks`, { token: tokens['employee'] });
    expect(empMarks.status).toBe(403);

    const accMarks = await api(`/api/academics/exams/${seededExamId}/marks`, { token: tokens['accountant'] });
    expect(accMarks.status).toBe(403);

    const accReportPdf = await api(
      `/api/academics/exams/${seededExamId}/report-card/${seededStudent1Id}/pdf`,
      { token: tokens['accountant'] }
    );
    expect(accReportPdf.status).toBe(403);

    // 2. Parent cannot access unlinked student's ledger or published marks
    const peerLedger = await api(`/api/accounting/student-ledger/${seededStudent3Id}`, {
      token: tokens['parent'],
    });
    expect(peerLedger.status).toBe(403);

    const parentMarksRes = await api(`/api/academics/exams/${seededExamId}/marks`, { token: tokens['parent'] });
    expect(parentMarksRes.status).toBe(200);
    const parentMarksJson = (await parentMarksRes.json()) as { marks: Array<{ studentId: number }> };
    expect(parentMarksJson.marks.some((m) => m.studentId === seededStudent3Id)).toBe(false);

    // 3. Unpublished exam marks & report card blocked for parent and student
    const createUnpubExam = await api('/api/academics/exams', {
      method: 'POST',
      token: tokens['principal'],
      body: JSON.stringify({
        name: `${TEST_TAG} Draft Exam`,
        startDate: '2027-02-01',
        endDate: '2027-02-05',
      }),
    });
    expect(createUnpubExam.status).toBe(201);
    const { exam: draftExam } = (await createUnpubExam.json()) as { exam: { id: number } };
    createdIds.examIds.push(draftExam.id);

    const unpubParent = await api(`/api/academics/exams/${draftExam.id}/marks`, { token: tokens['parent'] });
    expect(unpubParent.status).toBe(403);
    const unpubStudent = await api(`/api/academics/exams/${draftExam.id}/marks`, { token: tokens['student'] });
    expect(unpubStudent.status).toBe(403);

    // Accountant/Employee blocked from exam listing; parents/students do not see unpublished draft exams
    const accExamList = await api('/api/academics/exams', { token: tokens['accountant'] });
    expect(accExamList.status).toBe(403);

    const parentExamList = await api('/api/academics/exams', { token: tokens['parent'] });
    expect(parentExamList.status).toBe(200);
    const parentExamJson = (await parentExamList.json()) as { exams: Array<{ id: number; isPublished: boolean }> };
    expect(parentExamJson.exams.some((e) => e.id === draftExam.id)).toBe(false);

    // 4. Teacher blocked from unassigned class/subject operations
    const unassignedMaterial = await api('/api/academics/teacher/materials', {
      method: 'POST',
      token: tokens['teacher'],
      body: JSON.stringify({
        classId: grade1Id, // teacher@royalschool.demo is NOT assigned to Grade 1
        subjectId: scienceSubjectId,
        title: `${TEST_TAG} Unauthorized Note`,
      }),
    });
    expect(unassignedMaterial.status).toBe(403);

    const unassignedManualAtt = await api('/api/rfid/attendance/manual-correct', {
      method: 'POST',
      token: tokens['teacher'],
      body: JSON.stringify({
        studentId: testStudentId, // Grade 1 student
        attendanceDate: '2026-12-16',
        status: 'present',
        reason: 'Testing cross-class isolation',
      }),
    });
    expect(unassignedManualAtt.status).toBe(403);

    // 5. Teacher cannot update HR task not assigned to them; employee assignee CAN update own task
    const taskRes = await api('/api/operations/hr/tasks', {
      method: 'POST',
      token: tokens['school_admin'],
      body: JSON.stringify({
        departmentId: 1,
        assignedToEmployeeId: staffEmployeeId,
        title: `${TEST_TAG} Gate Check`,
        description: 'Inspect reader cable',
        dueDate: '2026-12-30',
      }),
    });
    expect(taskRes.status).toBe(201);
    const { task } = (await taskRes.json()) as { task: { id: number } };
    createdIds.taskIds.push(task.id);

    const otherStaffTaskPatch = await api(`/api/operations/hr/tasks/${task.id}/status`, {
      method: 'PATCH',
      token: tokens['teacher'],
      body: JSON.stringify({ status: 'completed' }),
    });
    expect(otherStaffTaskPatch.status).toBe(403);

    const ownStaffTaskPatch = await api(`/api/operations/hr/tasks/${task.id}/status`, {
      method: 'PATCH',
      token: tokens['employee'],
      body: JSON.stringify({ status: 'completed' }),
    });
    expect(ownStaffTaskPatch.status).toBe(200);

    // 6. Certificate PDF accessible to Principal/Admin, blocked for Accountant/Employee/Teacher
    const certGen = await api('/api/operations/documents/generate', {
      method: 'POST',
      token: tokens['principal'],
      body: JSON.stringify({ templateKey: 'bonafide', studentId: testStudentId }),
    });
    expect(certGen.status).toBe(201);
    const { document: docRow } = (await certGen.json()) as { document: { id: number } };
    createdIds.documentIds.push(docRow.id);

    const certForbidden = await api(`/api/operations/documents/${docRow.id}/pdf`, {
      token: tokens['accountant'],
    });
    expect(certForbidden.status).toBe(403);

    const certPdfRes = await api(`/api/operations/documents/${docRow.id}/pdf`, {
      token: tokens['principal'],
    });
    expect(certPdfRes.status).toBe(200);
    const certBuf = Buffer.from(await certPdfRes.arrayBuffer());
    expect(certBuf.subarray(0, 4).toString('utf8')).toBe('%PDF');
  });

  // ==================== 2. PUBLIC ENQUIRY & ACCOUNTING WORKFLOW ====================
  it('completes public admission enquiry creation and admin status triage', async () => {
    const enqRes = await api('/api/public/enquiries', {
      method: 'POST',
      body: JSON.stringify({
        studentName: `${TEST_TAG} Applicant`,
        parentName: `${TEST_TAG} Guardian`,
        email: `${TEST_TAG.toLowerCase()}@example.com`,
        phone: '+91-98765-43210',
        targetClass: 'Grade 1',
        message: 'Test enquiry',
      }),
    });
    expect(enqRes.status).toBe(201);
    const { enquiry } = (await enqRes.json()) as { enquiry: { id: number } };
    createdIds.enquiryIds.push(enquiry.id);

    const patchRes = await api(`/api/admin/enquiries/${enquiry.id}`, {
      method: 'PATCH',
      token: tokens['school_admin'],
      body: JSON.stringify({ status: 'contacted' }),
    });
    expect(patchRes.status).toBe(200);
    const patched = (await patchRes.json()) as { enquiry: { status: string } };
    expect(patched.enquiry.status).toBe('contacted');
  });

  it('executes full fee structure, late fee, UPI submission, duplicate prevention, approval, receipt PDF, cancellation, cheque clearance, and refund workflows', async () => {
    // 1. Create fee structure & apply to synthetic test student
    const fsRes = await api('/api/accounting/fee-structures', {
      method: 'POST',
      token: tokens['accountant'],
      body: JSON.stringify({
        name: `${TEST_TAG} Term Structure`,
        classId: grade1Id,
        items: [{ feeComponentId: feeTuitionCompId, amountRupees: 1200, dueDate: '2026-12-31' }],
      }),
    });
    expect(fsRes.status).toBe(201);
    const { structure } = (await fsRes.json()) as { structure: { id: number } };
    createdIds.feeStructureIds.push(structure.id);

    const applyRes = await api('/api/accounting/apply-structure', {
      method: 'POST',
      token: tokens['accountant'],
      body: JSON.stringify({
        feeStructureId: structure.id,
        targetType: 'student',
        studentId: testStudentId,
      }),
    });
    expect(applyRes.status).toBe(201);

    // 2. Check ledger & apply late fee + concession adjustment
    const ledgerRes = await api(`/api/accounting/student-ledger/${testStudentId}`, {
      token: tokens['accountant'],
    });
    expect(ledgerRes.status).toBe(200);
    const ledgerJson = (await ledgerRes.json()) as {
      assignments: Array<{ id: number }>;
      summary: { totalOutstandingPaise: number };
    };
    expect(ledgerJson.assignments.length).toBe(1);
    expect(ledgerJson.summary.totalOutstandingPaise).toBe(120000);

    const assignId = ledgerJson.assignments[0].id;
    const adjRes = await api(`/api/accounting/assignments/${assignId}/late-fee`, {
      method: 'POST',
      token: tokens['accountant'],
      body: JSON.stringify({ lateFeeRupees: 100, discountRupees: 50, reason: `${TEST_TAG} Late adjustment` }),
    });
    expect(adjRes.status).toBe(200); // Net becomes 1200 + 100 - 50 = 1250 INR (125000 paise)

    // 3. Parent multipart UPI payment submission
    const utr = `UTR${TEST_TAG}`;
    const formData = new FormData();
    formData.append('studentId', String(testStudentId));
    formData.append('amountRupees', '600');
    formData.append('upiReference', utr);
    formData.append('paymentDate', '2026-12-16');
    formData.append('notes', 'Partial UPI payment');
    formData.append(
      'screenshot',
      new Blob([Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex')], { type: 'image/png' }),
      'proof.png'
    );

    const subRes = await api('/api/accounting/submissions', {
      method: 'POST',
      token: testParentToken,
      body: formData,
    });
    expect(subRes.status).toBe(201);
    const { submission } = (await subRes.json()) as { submission: { id: number; screenshotPath: string } };
    createdIds.uploadedRelPaths.push(submission.screenshotPath);

    // 4. Duplicate UTR rejected (409)
    const dupForm = new FormData();
    dupForm.append('studentId', String(testStudentId));
    dupForm.append('amountRupees', '600');
    dupForm.append('upiReference', utr);
    dupForm.append('paymentDate', '2026-12-16');
    dupForm.append(
      'screenshot',
      new Blob([Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex')], { type: 'image/png' }),
      'proof2.png'
    );
    const dupRes = await api('/api/accounting/submissions', {
      method: 'POST',
      token: testParentToken,
      body: dupForm,
    });
    expect(dupRes.status).toBe(409);

    // 5. Accountant approves submission -> creates payment & issued receipt
    const approveRes = await api(`/api/accounting/submissions/${submission.id}/approve`, {
      method: 'POST',
      token: tokens['accountant'],
    });
    expect(approveRes.status).toBe(200);
    const approveBody = (await approveRes.json()) as {
      payment: { id: number; amountPaise: number };
      receipt: { id: number; status: string };
    };
    expect(approveBody.payment.amountPaise).toBe(60000);
    expect(approveBody.receipt.status).toBe('issued');

    // 6. Double approval blocked (400)
    const doubleApprove = await api(`/api/accounting/submissions/${submission.id}/approve`, {
      method: 'POST',
      token: tokens['accountant'],
    });
    expect(doubleApprove.status).toBe(400);

    // 7. Receipt PDF download & cancellation
    const rcptPdf = await api(`/api/accounting/receipts/${approveBody.receipt.id}/pdf`, {
      token: testParentToken,
    });
    expect(rcptPdf.status).toBe(200);
    const rcptBuf = Buffer.from(await rcptPdf.arrayBuffer());
    expect(rcptBuf.subarray(0, 4).toString('utf8')).toBe('%PDF');

    const cancelRes = await api(`/api/accounting/receipts/${approveBody.receipt.id}/cancel`, {
      method: 'POST',
      token: tokens['accountant'],
      body: JSON.stringify({ reason: `${TEST_TAG} Receipt correction test` }),
    });
    expect(cancelRes.status).toBe(200);
    const cancelJson = (await cancelRes.json()) as { receipt: { status: string } };
    expect(cancelJson.receipt.status).toBe('cancelled');

    // 8. Pending cheque does NOT credit balance until cleared
    const chequeRes = await api('/api/accounting/offline-payments', {
      method: 'POST',
      token: tokens['accountant'],
      body: JSON.stringify({
        studentId: testStudentId,
        amountRupees: 400,
        paymentMethod: 'cheque',
        transactionReference: `CHQ-${TEST_TAG}`,
        paymentDate: '2026-12-16',
        chequeNumber: '998877',
        bankName: 'State Bank',
        clearanceStatus: 'pending',
      }),
    });
    expect(chequeRes.status).toBe(201);
    const chequeBody = (await chequeRes.json()) as { payment: { id: number; clearanceStatus: string }; receipt: null };
    expect(chequeBody.payment.clearanceStatus).toBe('pending');
    expect(chequeBody.receipt).toBeNull();

    const clearRes = await api(`/api/accounting/payments/${chequeBody.payment.id}/cheque-status`, {
      method: 'POST',
      token: tokens['accountant'],
      body: JSON.stringify({ clearanceStatus: 'cleared' }),
    });
    expect(clearRes.status).toBe(200);
    const clearJson = (await clearRes.json()) as { payment: { status: string }; receipt: { status: string } };
    expect(clearJson.payment.status).toBe('settled');
    expect(clearJson.receipt.status).toBe('issued');

    // 9. Over-refund blocked (400), partial refund approved -> reverses student ledger & sets partially_refunded
    const overRefundRes = await api('/api/accounting/refunds', {
      method: 'POST',
      token: tokens['accountant'],
      body: JSON.stringify({
        paymentId: approveBody.payment.id,
        amountRupees: 700,
        reason: `${TEST_TAG} Exceeds INR 600 payment`,
      }),
    });
    expect(overRefundRes.status).toBe(400);

    const refReqRes = await api('/api/accounting/refunds', {
      method: 'POST',
      token: tokens['accountant'],
      body: JSON.stringify({
        paymentId: approveBody.payment.id,
        amountRupees: 100,
        reason: `${TEST_TAG} Fee overpayment refund`,
      }),
    });
    expect(refReqRes.status).toBe(201);
    const { refund } = (await refReqRes.json()) as { refund: { id: number } };

    const refApproveRes = await api(`/api/accounting/refunds/${refund.id}/review`, {
      method: 'POST',
      token: tokens['principal'],
      body: JSON.stringify({ decision: 'approved' }),
    });
    expect(refApproveRes.status).toBe(200);
    const refApproved = (await refApproveRes.json()) as { refund: { status: string } };
    expect(refApproved.refund.status).toBe('approved');

    // Verify ledger totalPaidPaise reversed from (60000 + 40000 cheque) -> 90000 and payment status updated
    const postRefundLedger = await api(`/api/accounting/student-ledger/${testStudentId}`, {
      token: tokens['accountant'],
    });
    expect(postRefundLedger.status).toBe(200);
    const postRefundJson = (await postRefundLedger.json()) as {
      summary: { totalPaidPaise: number; totalOutstandingPaise: number };
    };
    expect(postRefundJson.summary.totalPaidPaise).toBe(90000);
    expect(postRefundJson.summary.totalOutstandingPaise).toBe(35000);

    const [updatedPaymentRow] = await db
      .select()
      .from(payments)
      .where(eq(payments.id, approveBody.payment.id))
      .limit(1);
    expect(updatedPaymentRow?.status).toBe('partially_refunded');

    // Second over-refund (> remaining 500) is also blocked
    const secondOverRefund = await api('/api/accounting/refunds', {
      method: 'POST',
      token: tokens['accountant'],
      body: JSON.stringify({
        paymentId: approveBody.payment.id,
        amountRupees: 550,
        reason: `${TEST_TAG} Exceeds remaining 500`,
      }),
    });
    expect(secondOverRefund.status).toBe(400);
  });

  // ==================== 3. RFID DEVICE SECURITY, COOLDOWN & BATCH SYNC ====================
  it('enforces RFID device auth, processes taps with 120s cooldown, handles batch idempotency, and blocks simulator in production mode', async () => {
    // 1. Register test RFID card for synthetic test student
    const cardUid = `E200${Date.now().toString().slice(-10)}`;
    const cardRes = await api('/api/rfid/cards', {
      method: 'POST',
      token: tokens['school_admin'],
      body: JSON.stringify({
        cardUid,
        studentId: testStudentId,
        notes: `${TEST_TAG} card`,
      }),
    });
    expect(cardRes.status).toBe(201);
    const { card } = (await cardRes.json()) as { card: { id: number } };
    createdIds.cardIds.push(card.id);

    // 2. Reject invalid device API key
    const badAuth = await api('/api/rfid/attendance', {
      method: 'POST',
      extraHeaders: { 'x-device-code': 'RIS-GATE-01', 'x-device-key': 'wrong_key' },
      body: JSON.stringify({ eventUuid: `${TEST_TAG}-bad`, cardUid }),
    });
    expect(badAuth.status).toBe(401);

    // 3. Heartbeat & valid tap + duplicate tap cooldown
    const hb = await api('/api/rfid/devices/heartbeat', {
      method: 'POST',
      extraHeaders: { 'x-device-code': 'RIS-GATE-01', 'x-device-key': 'ris_dev_gate1_demo_key_2026' },
      body: JSON.stringify({ firmwareVersion: '1.2.0' }),
    });
    expect(hb.status).toBe(200);

    const ts1 = new Date().toISOString();
    const tap1 = await api('/api/rfid/attendance', {
      method: 'POST',
      extraHeaders: { 'x-device-code': 'RIS-GATE-01', 'x-device-key': 'ris_dev_gate1_demo_key_2026' },
      body: JSON.stringify({ eventUuid: `${TEST_TAG}-tap1`, cardUid, eventTimestamp: ts1 }),
    });
    expect(tap1.status).toBe(200);
    const tap1Json = (await tap1.json()) as { status: string };
    expect(tap1Json.status).toBe('processed');

    // Immediate repeat tap within 120s cooldown
    const tap2 = await api('/api/rfid/attendance', {
      method: 'POST',
      extraHeaders: { 'x-device-code': 'RIS-GATE-01', 'x-device-key': 'ris_dev_gate1_demo_key_2026' },
      body: JSON.stringify({ eventUuid: `${TEST_TAG}-tap2`, cardUid, eventTimestamp: new Date().toISOString() }),
    });
    expect(tap2.status).toBe(200);
    const tap2Json = (await tap2.json()) as { status: string; event: { syncStatus: string } };
    expect(tap2Json.status).toBe('duplicate_tap');
    expect(tap2Json.event.syncStatus).toBe('duplicate_ignored');

    // 4. Offline batch sync idempotency on duplicate eventUuid
    const batchRes = await api('/api/rfid/attendance/batch', {
      method: 'POST',
      extraHeaders: { 'x-device-code': 'RIS-GATE-02', 'x-device-key': 'ris_dev_gate2_demo_key_2026' },
      body: JSON.stringify({
        events: [
          {
            eventUuid: `${TEST_TAG}-tap1`,
            cardUid,
            eventTimestamp: ts1,
          },
        ],
      }),
    });
    expect(batchRes.status).toBe(200);
    const batchJson = (await batchRes.json()) as { results: Array<{ status: string }> };
    expect(batchJson.results[0].status).toBe('duplicate_uuid');

    // 5. Simulator blocked when demoMode === false (and restored in finally)
    await api('/api/admin/settings', {
      method: 'PATCH',
      token: tokens['super_admin'],
      body: JSON.stringify({ demoMode: false }),
    });
    try {
      const blockedSim = await api('/api/rfid/simulator/tap', {
        method: 'POST',
        token: tokens['super_admin'],
        body: JSON.stringify({ deviceCode: 'RIS-GATE-01', cardUid }),
      });
      expect(blockedSim.status).toBe(403);
    } finally {
      await api('/api/admin/settings', {
        method: 'PATCH',
        token: tokens['super_admin'],
        body: JSON.stringify({ demoMode: true }),
      });
    }
  });

  // ==================== 4. EXAMS, REPORT CARD PDF, TRANSPORT & NOTIFICATIONS ====================
  it('supports exam scheduling, marks entry, report card PDF, transport vehicle creation, and notifications', async () => {
    const examRes = await api('/api/academics/exams', {
      method: 'POST',
      token: tokens['principal'],
      body: JSON.stringify({
        name: `${TEST_TAG} Final Assessment`,
        startDate: '2027-03-01',
        endDate: '2027-03-10',
      }),
    });
    expect(examRes.status).toBe(201);
    const { exam } = (await examRes.json()) as { exam: { id: number } };
    createdIds.examIds.push(exam.id);

    const schedRes = await api(`/api/academics/exams/${exam.id}/schedules`, {
      method: 'POST',
      token: tokens['principal'],
      body: JSON.stringify({
        classId: grade1Id,
        subjectId: mathSubjectId,
        examDate: '2027-03-02',
        startTime: '09:30',
        maxMarks: 100,
        passingMarks: 35,
      }),
    });
    expect(schedRes.status).toBe(201);

    const markRes = await api(`/api/academics/exams/${exam.id}/marks`, {
      method: 'POST',
      token: tokens['principal'],
      body: JSON.stringify({
        studentId: testStudentId,
        subjectId: mathSubjectId,
        obtainedMarks: 92,
        maxMarks: 100,
        remarks: 'Strong performance',
      }),
    });
    expect(markRes.status).toBe(200);

    const pubRes = await api(`/api/academics/exams/${exam.id}/publish`, {
      method: 'PATCH',
      token: tokens['principal'],
      body: JSON.stringify({ isPublished: true }),
    });
    expect(pubRes.status).toBe(200);

    const reportRes = await api(`/api/academics/exams/${exam.id}/report-card/${testStudentId}/pdf`, {
      token: testParentToken,
    });
    expect(reportRes.status).toBe(200);
    const reportBuf = Buffer.from(await reportRes.arrayBuffer());
    expect(reportBuf.subarray(0, 4).toString('utf8')).toBe('%PDF');

    const vehRes = await api('/api/operations/transport/vehicles', {
      method: 'POST',
      token: tokens['school_admin'],
      body: JSON.stringify({
        registrationNumber: `RIS-${Date.now().toString().slice(-4)}`,
        vehicleType: 'Shuttle Van',
        capacity: 18,
      }),
    });
    expect(vehRes.status).toBe(201);
    const { vehicle } = (await vehRes.json()) as { vehicle: { id: number } };
    createdIds.vehicleIds.push(vehicle.id);

    const notifRes = await api('/api/notifications', { token: testParentToken });
    expect(notifRes.status).toBe(200);
    const notifJson = (await notifRes.json()) as { notifications: Array<{ id: number }>; unreadCount: number };
    expect(notifJson.notifications.length).toBeGreaterThan(0);

    const readRes = await api(`/api/notifications/${notifJson.notifications[0].id}/read`, {
      method: 'PATCH',
      token: testParentToken,
    });
    expect(readRes.status).toBe(200);

    const providersRes = await api('/api/auth/providers');
    expect(providersRes.status).toBe(200);
    const providersJson = (await providersRes.json()) as {
      firebase: boolean;
      supabase: { enabled: boolean; url: string; publishableKey: string };
    };
    expect(providersJson.firebase).toBe(true);
    expect('secretKey' in providersJson.supabase).toBe(false);
  });

  // ==================== 5. PRE-CREATED CHILD GUARDIAN AUTO-LINK ON SIGNUP ====================
  it('auto-links a pre-registered child when guardian later signs up via register-parent', async () => {
    const delayedEmail = `${TEST_TAG.toLowerCase()}.delayed@test.local`;
    const childRes = await api('/api/admin/students', {
      method: 'POST',
      token: tokens['school_admin'],
      body: JSON.stringify({
        fullName: `${TEST_TAG} Delayed Child`,
        dob: '2015-06-12',
        gender: 'Male',
        classId: grade1Id,
        sectionId: grade1ASecId,
        guardianName: `${TEST_TAG} Delayed Guardian`,
        guardianPhone: '+91-90888-22222',
        guardianEmail: delayedEmail,
      }),
    });
    expect(childRes.status).toBe(201);
    const { student: delayedStudent } = (await childRes.json()) as { student: { id: number } };
    createdIds.studentIds.push(delayedStudent.id);

    const signupRes = await api('/api/auth/register-parent', {
      method: 'POST',
      body: JSON.stringify({
        fullName: `${TEST_TAG} Delayed Guardian`,
        email: delayedEmail,
        phone: '+91-90888-22222',
        password: 'DelayedParent#2026',
        address: 'Sector 21',
      }),
    });
    expect(signupRes.status).toBe(201);
    const signupBody = (await signupRes.json()) as { token: string; user: { id: number } };
    createdIds.userIds.push(signupBody.user.id);

    const [pRow] = await db.select().from(parents).where(eq(parents.userId, signupBody.user.id)).limit(1);
    expect(pRow).toBeDefined();
    createdIds.parentIds.push(pRow.id);

    // Newly registered parent immediately sees the previously enrolled child's ledger
    const ledgerRes = await api(`/api/accounting/student-ledger/${delayedStudent.id}`, {
      token: signupBody.token,
    });
    expect(ledgerRes.status).toBe(200);
  });
});
