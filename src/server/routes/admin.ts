import multer from 'multer';
import { Router } from 'express';
import { and, count, desc, eq, or } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  academicYears,
  admissionEnquiries,
  admissions,
  announcements,
  attendanceRecords,
  auditLogs,
  classes,
  employees,
  events,
  galleryItems,
  parents,
  parentStudents,
  paymentSubmissions,
  rfidCards,
  roles,
  schools,
  sections,
  studentDocuments,
  studentFeeAssignments,
  students,
  subjects,
  users,
  websiteContents,
} from '../../db/schema.ts';
import { getExtensionForMime, readPrivateFile, storePrivateFile } from '../../lib/storage.ts';
import { calculateFeeSummary } from '../domain/accounting.ts';
import {
  getAuthorizedStudentIdsForParent,
  getStudentForUser,
  requireAuth,
  requireRoles,
  type AuthenticatedRequest,
} from '../rbac.ts';
import { hashPassword, writeAuditLog } from '../security.ts';

const router = Router();

const docUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    cb(null, Boolean(getExtensionForMime(file.mimetype)));
  },
});

const qrUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    cb(null, ['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype));
  },
});

function isSafeLinkOrAsset(raw: string | undefined, allowUpi = false): boolean {
  if (!raw || raw.trim() === '') return true;
  const trimmed = raw.trim();
  if (trimmed.startsWith('/src/assets/')) return true;
  try {
    const parsed = new URL(trimmed);
    const allowed = allowUpi ? ['http:', 'https:', 'upi:'] : ['http:', 'https:'];
    return allowed.includes(parsed.protocol);
  } catch {
    return false;
  }
}

// Dashboard KPIs for Super Admin, School Admin, Principal
router.get(
  '/dashboard',
  requireAuth,
  requireRoles('super_admin', 'school_admin', 'principal'),
  async (_req, res) => {
    try {
      const todayIso = new Date().toISOString().slice(0, 10);

      const [studentCount] = await db
        .select({ total: count() })
        .from(students)
        .where(eq(students.status, 'active'));
      const [teacherCount] = await db
        .select({ total: count() })
        .from(employees)
        .where(and(eq(employees.isTeacher, true), eq(employees.status, 'active')));
      const [employeeCount] = await db
        .select({ total: count() })
        .from(employees)
        .where(eq(employees.status, 'active'));

      const classDistribution = await db
        .select({
          classId: classes.id,
          className: classes.name,
          studentCount: count(students.id),
        })
        .from(classes)
        .leftJoin(students, and(eq(students.classId, classes.id), eq(students.status, 'active')))
        .groupBy(classes.id, classes.name, classes.numericOrder)
        .orderBy(classes.numericOrder);

      const todayAttendance = await db
        .select({
          status: attendanceRecords.status,
          total: count(),
        })
        .from(attendanceRecords)
        .where(eq(attendanceRecords.attendanceDate, todayIso))
        .groupBy(attendanceRecords.status);

      const [pendingApps] = await db
        .select({ total: count() })
        .from(admissions)
        .where(or(eq(admissions.status, 'submitted'), eq(admissions.status, 'under_review'), eq(admissions.status, 'verified')));

      const [newEnquiries] = await db
        .select({ total: count() })
        .from(admissionEnquiries)
        .where(eq(admissionEnquiries.status, 'new'));

      const [pendingVerif] = await db
        .select({ total: count() })
        .from(paymentSubmissions)
        .where(eq(paymentSubmissions.status, 'pending_verification'));

      const feeAssignmentsAll = await db.select().from(studentFeeAssignments);
      const feeSummary = calculateFeeSummary(feeAssignmentsAll);

      const upcomingEvents = await db
        .select()
        .from(events)
        .orderBy(events.eventDate)
        .limit(5);

      const recentActivity = await db
        .select()
        .from(auditLogs)
        .orderBy(desc(auditLogs.createdAt))
        .limit(8);

      const attMap: Record<string, number> = {};
      for (const row of todayAttendance) {
        attMap[row.status] = Number(row.total);
      }

      res.json({
        kpis: {
          totalStudents: Number(studentCount?.total ?? 0),
          totalTeachers: Number(teacherCount?.total ?? 0),
          totalEmployees: Number(employeeCount?.total ?? 0),
          presentToday: (attMap['present'] || 0) + (attMap['late'] || 0),
          lateToday: attMap['late'] || 0,
          absentToday: attMap['absent'] || 0,
          pendingAdmissions: Number(pendingApps?.total ?? 0),
          newEnquiries: Number(newEnquiries?.total ?? 0),
          pendingVerifications: Number(pendingVerif?.total ?? 0),
          totalFeesCollectedPaise: feeSummary.totalPaidPaise,
          totalOutstandingPaise: feeSummary.totalOutstandingPaise,
        },
        classDistribution,
        upcomingEvents,
        recentActivity,
      });
    } catch (error) {
      console.error('Admin dashboard error:', error);
      res.status(500).json({ error: 'Unable to load administration dashboard.' });
    }
  }
);

// Students Management
router.get(
  '/students',
  requireAuth,
  requireRoles('super_admin', 'school_admin', 'principal', 'accountant'),
  async (req, res) => {
    try {
      const search = String(req.query['search'] || '').trim();
      const classId = req.query['classId'] ? Number(req.query['classId']) : null;
      const statusFilter = String(req.query['status'] || '').trim();

      const rows = await db
        .select({
          id: students.id,
          admissionNumber: students.admissionNumber,
          fullName: students.fullName,
          dob: students.dob,
          gender: students.gender,
          classId: students.classId,
          sectionId: students.sectionId,
          className: classes.name,
          sectionName: sections.name,
          guardianName: students.guardianName,
          guardianPhone: students.guardianPhone,
          guardianEmail: students.guardianEmail,
          emergencyContact: students.emergencyContact,
          previousSchool: students.previousSchool,
          address: students.address,
          status: students.status,
          createdAt: students.createdAt,
          rfidCardUid: rfidCards.cardUid,
        })
        .from(students)
        .leftJoin(classes, eq(students.classId, classes.id))
        .leftJoin(sections, eq(students.sectionId, sections.id))
        .leftJoin(rfidCards, and(eq(rfidCards.studentId, students.id), eq(rfidCards.status, 'active')))
        .orderBy(desc(students.id));

      const filtered = rows.filter((r) => {
        if (classId && r.classId !== classId) return false;
        if (statusFilter && r.status !== statusFilter) return false;
        if (search) {
          const q = search.toLowerCase();
          return (
            r.fullName.toLowerCase().includes(q) ||
            r.admissionNumber.toLowerCase().includes(q) ||
            r.guardianName.toLowerCase().includes(q) ||
            r.guardianPhone.toLowerCase().includes(q)
          );
        }
        return true;
      });

      res.json({ students: filtered });
    } catch (error) {
      console.error('Students list error:', error);
      res.status(500).json({ error: 'Unable to fetch students.' });
    }
  }
);

router.post(
  '/students',
  requireAuth,
  requireRoles('super_admin', 'school_admin'),
  async (req: AuthenticatedRequest, res) => {
    try {
      const schema = z.object({
        fullName: z.string().min(2).max(120),
        dob: z.string().min(8),
        gender: z.string().min(1),
        classId: z.coerce.number().int().positive(),
        sectionId: z.coerce.number().int().positive(),
        guardianName: z.string().min(2),
        guardianPhone: z.string().min(7),
        guardianEmail: z.string().email(),
        emergencyContact: z.string().optional(),
        previousSchool: z.string().optional(),
        address: z.string().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid student registration fields.' });
        return;
      }

      const [ay] = await db.select().from(academicYears).where(eq(academicYears.isCurrent, true)).limit(1);
      const [school] = await db.select().from(schools).limit(1);

      const created = await db.transaction(async (tx) => {
        const [{ total }] = await tx.select({ total: count() }).from(students);
        const admissionNumber = `RIS-${new Date().getFullYear()}-${String(Number(total) + 1).padStart(4, '0')}`;

        const [student] = await tx
          .insert(students)
          .values({
            schoolId: school?.id ?? 1,
            admissionNumber,
            fullName: parsed.data.fullName.trim(),
            dob: parsed.data.dob,
            gender: parsed.data.gender,
            classId: parsed.data.classId,
            sectionId: parsed.data.sectionId,
            academicYearId: ay?.id ?? 1,
            guardianName: parsed.data.guardianName.trim(),
            guardianPhone: parsed.data.guardianPhone.trim(),
            guardianEmail: parsed.data.guardianEmail.toLowerCase().trim(),
            emergencyContact: parsed.data.emergencyContact?.trim() ?? '',
            previousSchool: parsed.data.previousSchool?.trim() ?? '',
            address: parsed.data.address?.trim() ?? '',
            status: 'active',
          })
          .returning();

        // Auto-link or create parent profile by email
        const existingParent = await tx
          .select()
          .from(parents)
          .where(eq(parents.email, student.guardianEmail))
          .limit(1);

        let parentId: number;
        if (existingParent[0]) {
          parentId = existingParent[0].id;
        } else {
          const [newParent] = await tx
            .insert(parents)
            .values({
              schoolId: school?.id ?? 1,
              fullName: student.guardianName,
              email: student.guardianEmail,
              phone: student.guardianPhone,
              address: student.address,
            })
            .returning();
          parentId = newParent.id;
        }

        await tx
          .insert(parentStudents)
          .values({ parentId, studentId: student.id, relationship: 'Guardian', isPrimary: true })
          .onConflictDoNothing();

        return student;
      });

      await writeAuditLog({
        actorUserId: req.authUser!.id,
        actorEmail: req.authUser!.email,
        actorRole: req.authUser!.roleKey,
        action: 'STUDENT_REGISTERED',
        entityType: 'student',
        entityId: created.id,
        details: { admissionNumber: created.admissionNumber, fullName: created.fullName },
      });

      res.status(201).json({ student: created });
    } catch (error) {
      console.error('Register student error:', error);
      res.status(500).json({ error: 'Failed to register student.' });
    }
  }
);

router.patch(
  '/students/:id',
  requireAuth,
  requireRoles('super_admin', 'school_admin'),
  async (req: AuthenticatedRequest, res) => {
    try {
      const id = Number(req.params['id']);
      const schema = z.object({
        fullName: z.string().min(2).optional(),
        classId: z.coerce.number().int().positive().optional(),
        sectionId: z.coerce.number().int().positive().optional(),
        guardianName: z.string().min(2).optional(),
        guardianPhone: z.string().min(7).optional(),
        emergencyContact: z.string().optional(),
        address: z.string().optional(),
        status: z.enum(['active', 'promoted', 'transferred', 'withdrawn']).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid student update payload.' });
        return;
      }

      const [updated] = await db
        .update(students)
        .set(parsed.data)
        .where(eq(students.id, id))
        .returning();

      if (!updated) {
        res.status(404).json({ error: 'Student not found.' });
        return;
      }

      await writeAuditLog({
        actorUserId: req.authUser!.id,
        actorEmail: req.authUser!.email,
        actorRole: req.authUser!.roleKey,
        action: 'STUDENT_UPDATED',
        entityType: 'student',
        entityId: id,
        details: parsed.data,
      });

      res.json({ student: updated });
    } catch (error) {
      console.error('Update student error:', error);
      res.status(500).json({ error: 'Failed to update student.' });
    }
  }
);

router.post(
  '/students/:id/documents',
  requireAuth,
  requireRoles('super_admin', 'school_admin'),
  docUpload.single('file'),
  async (req: AuthenticatedRequest, res) => {
    try {
      const studentId = Number(req.params['id']);
      if (!req.file) {
        res.status(400).json({ error: 'Valid PDF or image document (<= 5MB) is required.' });
        return;
      }
      const title = String(req.body['title'] || req.file.originalname);
      const docType = String(req.body['documentType'] || 'other');
      const storedPath = await storePrivateFile({
        folder: 'student_docs',
        prefix: 'sdoc',
        buffer: req.file.buffer,
        mimetype: req.file.mimetype,
      });

      const [doc] = await db
        .insert(studentDocuments)
        .values({
          studentId,
          title,
          documentType: docType,
          filePath: storedPath,
          mimeType: req.file.mimetype,
          fileSize: req.file.size,
          uploadedBy: req.authUser!.id,
        })
        .returning();

      res.status(201).json({ document: doc });
    } catch (error) {
      console.error('Upload student document error:', error);
      res.status(500).json({ error: 'Failed to upload student document.' });
    }
  }
);

router.get('/students/:id/documents', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const studentId = Number(req.params['id']);
    const user = req.authUser!;

    if (user.roleKey === 'parent') {
      const allowedIds = await getAuthorizedStudentIdsForParent(user.id);
      if (!allowedIds.includes(studentId)) {
        res.status(403).json({ error: 'Access denied to this student record.' });
        return;
      }
    } else if (user.roleKey === 'student') {
      const self = await getStudentForUser(user.id);
      if (!self || self.id !== studentId) {
        res.status(403).json({ error: 'Access denied.' });
        return;
      }
    } else if (!['super_admin', 'school_admin', 'principal'].includes(user.roleKey)) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }

    const docs = await db
      .select()
      .from(studentDocuments)
      .where(eq(studentDocuments.studentId, studentId))
      .orderBy(desc(studentDocuments.createdAt));

    res.json({ documents: docs });
  } catch (error) {
    console.error('Fetch student documents error:', error);
    res.status(500).json({ error: 'Failed to fetch documents.' });
  }
});

// Secure Private File Download (Strict RBAC + Path Confinement)
router.get('/private-file', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const relPath = String(req.query['path'] || '');
    const user = req.authUser!;

    if (!['super_admin', 'school_admin', 'principal', 'accountant'].includes(user.roleKey)) {
      if (user.roleKey === 'parent') {
        const allowedStudents = await getAuthorizedStudentIdsForParent(user.id);
        const ownSubs = await db
          .select({ screenshotPath: paymentSubmissions.screenshotPath })
          .from(paymentSubmissions)
          .where(eq(paymentSubmissions.parentUserId, user.id));
        const allowedPaths = new Set(ownSubs.map((s) => s.screenshotPath));

        for (const sid of allowedStudents) {
          const docs = await db
            .select({ filePath: studentDocuments.filePath })
            .from(studentDocuments)
            .where(eq(studentDocuments.studentId, sid));
          for (const d of docs) allowedPaths.add(d.filePath);
        }

        if (!allowedPaths.has(relPath)) {
          res.status(403).json({ error: 'Forbidden file access.' });
          return;
        }
      } else if (user.roleKey === 'student') {
        const self = await getStudentForUser(user.id);
        if (!self) {
          res.status(403).json({ error: 'Forbidden file access.' });
          return;
        }
        const docs = await db
          .select({ filePath: studentDocuments.filePath })
          .from(studentDocuments)
          .where(eq(studentDocuments.studentId, self.id));
        if (!docs.some((d) => d.filePath === relPath)) {
          res.status(403).json({ error: 'Forbidden file access.' });
          return;
        }
      } else {
        res.status(403).json({ error: 'Forbidden file access.' });
        return;
      }
    }

    const fileData = await readPrivateFile(relPath);
    if (!fileData) {
      res.status(404).json({ error: 'File not found.' });
      return;
    }

    res.setHeader('Content-Type', fileData.contentType);
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(fileData.buffer);
  } catch (error) {
    console.error('Private file download error:', error);
    res.status(500).json({ error: 'Failed to retrieve file.' });
  }
});

// Admissions Management
router.get(
  '/admissions',
  requireAuth,
  requireRoles('super_admin', 'school_admin', 'principal'),
  async (_req, res) => {
    try {
      const apps = await db
        .select({
          id: admissions.id,
          applicationNumber: admissions.applicationNumber,
          studentName: admissions.studentName,
          dob: admissions.dob,
          gender: admissions.gender,
          targetClassId: admissions.targetClassId,
          targetClassName: classes.name,
          parentName: admissions.parentName,
          parentEmail: admissions.parentEmail,
          parentPhone: admissions.parentPhone,
          previousSchool: admissions.previousSchool,
          address: admissions.address,
          documentsJson: admissions.documentsJson,
          status: admissions.status,
          reviewNotes: admissions.reviewNotes,
          createdStudentId: admissions.createdStudentId,
          createdAt: admissions.createdAt,
        })
        .from(admissions)
        .leftJoin(classes, eq(admissions.targetClassId, classes.id))
        .orderBy(desc(admissions.createdAt));

      const enquiries = await db
        .select()
        .from(admissionEnquiries)
        .orderBy(desc(admissionEnquiries.createdAt));

      res.json({ applications: apps, enquiries });
    } catch (error) {
      console.error('Admissions list error:', error);
      res.status(500).json({ error: 'Unable to load admissions.' });
    }
  }
);

router.post(
  '/admissions/:id/review',
  requireAuth,
  requireRoles('super_admin', 'school_admin'),
  async (req: AuthenticatedRequest, res) => {
    try {
      const id = Number(req.params['id']);
      const schema = z.object({
        action: z.enum(['verify', 'approve', 'reject']),
        sectionId: z.coerce.number().int().positive().optional(),
        reviewNotes: z.string().max(500).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid review action.' });
        return;
      }

      const result = await db.transaction(async (tx) => {
        const appRows = await tx.select().from(admissions).where(eq(admissions.id, id)).limit(1);
        const app = appRows[0];
        if (!app) throw new Error('Application not found.');

        if (parsed.data.action === 'verify') {
          const [updated] = await tx
            .update(admissions)
            .set({
              status: 'verified',
              reviewNotes: parsed.data.reviewNotes ?? app.reviewNotes,
              reviewedBy: req.authUser!.id,
            })
            .where(eq(admissions.id, id))
            .returning();
          return { application: updated, student: null };
        }

        if (parsed.data.action === 'reject') {
          const [updated] = await tx
            .update(admissions)
            .set({
              status: 'rejected',
              reviewNotes: parsed.data.reviewNotes || 'Application did not meet intake criteria.',
              reviewedBy: req.authUser!.id,
            })
            .where(eq(admissions.id, id))
            .returning();
          return { application: updated, student: null };
        }

        if (app.status === 'approved' && app.createdStudentId) {
          throw new Error('Application is already approved and converted to a student record.');
        }

        // Approve and auto-create Student + Parent linkage
        let sectionId = parsed.data.sectionId;
        if (!sectionId) {
          const secRows = await tx
            .select()
            .from(sections)
            .where(eq(sections.classId, app.targetClassId))
            .limit(1);
          sectionId = secRows[0]?.id;
        }
        if (!sectionId) throw new Error('No section exists for target class.');

        const [{ total }] = await tx.select({ total: count() }).from(students);
        const admissionNumber = `RIS-${new Date().getFullYear()}-${String(Number(total) + 1).padStart(4, '0')}`;

        const [createdStudent] = await tx
          .insert(students)
          .values({
            schoolId: app.schoolId,
            admissionNumber,
            fullName: app.studentName,
            dob: app.dob,
            gender: app.gender,
            classId: app.targetClassId,
            sectionId,
            academicYearId: app.academicYearId,
            guardianName: app.parentName,
            guardianPhone: app.parentPhone,
            guardianEmail: app.parentEmail,
            emergencyContact: app.emergencyContact,
            previousSchool: app.previousSchool,
            address: app.address,
            status: 'active',
          })
          .returning();

        const existingParent = await tx
          .select()
          .from(parents)
          .where(eq(parents.email, app.parentEmail))
          .limit(1);

        let parentId: number;
        if (existingParent[0]) {
          parentId = existingParent[0].id;
        } else {
          const [p] = await tx
            .insert(parents)
            .values({
              schoolId: app.schoolId,
              fullName: app.parentName,
              email: app.parentEmail,
              phone: app.parentPhone,
              address: app.address,
            })
            .returning();
          parentId = p.id;
        }

        await tx
          .insert(parentStudents)
          .values({ parentId, studentId: createdStudent.id, relationship: 'Guardian', isPrimary: true })
          .onConflictDoNothing();

        const [updated] = await tx
          .update(admissions)
          .set({
            status: 'approved',
            reviewNotes: parsed.data.reviewNotes || 'Approved and registered',
            reviewedBy: req.authUser!.id,
            createdStudentId: createdStudent.id,
          })
          .where(eq(admissions.id, id))
          .returning();

        return { application: updated, student: createdStudent };
      });

      await writeAuditLog({
        actorUserId: req.authUser!.id,
        actorEmail: req.authUser!.email,
        actorRole: req.authUser!.roleKey,
        action: `ADMISSION_${parsed.data.action.toUpperCase()}`,
        entityType: 'admission',
        entityId: id,
        details: { studentId: result.student?.id },
      });

      res.json(result);
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Failed to process admission review.';
      res.status(400).json({ error: msg });
    }
  }
);

router.patch(
  '/enquiries/:id',
  requireAuth,
  requireRoles('super_admin', 'school_admin', 'principal'),
  async (req: AuthenticatedRequest, res) => {
    try {
      const id = Number(req.params['id']);
      const schema = z.object({ status: z.enum(['new', 'contacted', 'converted', 'closed']) });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid enquiry status.' });
        return;
      }
      const [updated] = await db
        .update(admissionEnquiries)
        .set({ status: parsed.data.status })
        .where(eq(admissionEnquiries.id, id))
        .returning();
      if (!updated) {
        res.status(404).json({ error: 'Enquiry not found.' });
        return;
      }
      await writeAuditLog({
        actorUserId: req.authUser!.id,
        actorEmail: req.authUser!.email,
        actorRole: req.authUser!.roleKey,
        action: 'ENQUIRY_STATUS_UPDATED',
        entityType: 'admission_enquiry',
        entityId: id,
        details: { status: parsed.data.status },
      });
      res.json({ enquiry: updated });
    } catch (error) {
      console.error('Update enquiry error:', error);
      res.status(500).json({ error: 'Failed to update enquiry.' });
    }
  }
);

// Academic Metadata (Classes, Sections, Subjects, Years)
router.get('/academics/meta', requireAuth, async (_req, res) => {
  try {
    const classRows = await db.select().from(classes).orderBy(classes.numericOrder);
    const sectionRows = await db.select().from(sections).orderBy(sections.classId, sections.name);
    const subjectRows = await db.select().from(subjects).orderBy(subjects.name);
    const yearRows = await db.select().from(academicYears).orderBy(desc(academicYears.isCurrent));
    res.json({ classes: classRows, sections: sectionRows, subjects: subjectRows, academicYears: yearRows });
  } catch (error) {
    console.error('Academics meta error:', error);
    res.status(500).json({ error: 'Unable to load academic metadata.' });
  }
});

router.post(
  '/academics/subjects',
  requireAuth,
  requireRoles('super_admin', 'school_admin'),
  async (req, res) => {
    try {
      const schema = z.object({
        code: z.string().min(2).max(16),
        name: z.string().min(2).max(100),
        departmentName: z.string().min(2).max(80),
        periodsPerWeek: z.coerce.number().int().min(1).max(12),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid subject fields.' });
        return;
      }
      const [school] = await db.select().from(schools).limit(1);
      const [created] = await db
        .insert(subjects)
        .values({
          schoolId: school?.id ?? 1,
          code: parsed.data.code.toUpperCase().trim(),
          name: parsed.data.name.trim(),
          departmentName: parsed.data.departmentName.trim(),
          periodsPerWeek: parsed.data.periodsPerWeek,
        })
        .returning();
      res.status(201).json({ subject: created });
    } catch (error) {
      console.error('Create subject error:', error);
      res.status(500).json({ error: 'Failed to create subject.' });
    }
  }
);

// Users, Roles, Permissions & Audit Logs
router.get(
  '/users',
  requireAuth,
  requireRoles('super_admin', 'school_admin'),
  async (_req, res) => {
    try {
      const userRows = await db
        .select({
          id: users.id,
          email: users.email,
          fullName: users.fullName,
          phone: users.phone,
          roleKey: users.roleKey,
          isActive: users.isActive,
          mfaEnabled: users.mfaEnabled,
          lastLoginAt: users.lastLoginAt,
          createdAt: users.createdAt,
        })
        .from(users)
        .orderBy(desc(users.id));
      const roleRows = await db.select().from(roles);
      res.json({ users: userRows, roles: roleRows });
    } catch (error) {
      console.error('Users list error:', error);
      res.status(500).json({ error: 'Failed to load users.' });
    }
  }
);

router.post(
  '/users',
  requireAuth,
  requireRoles('super_admin', 'school_admin'),
  async (req: AuthenticatedRequest, res) => {
    try {
      const schema = z.object({
        email: z.string().email(),
        fullName: z.string().min(2),
        phone: z.string().optional(),
        roleKey: z.enum([
          'super_admin',
          'school_admin',
          'principal',
          'accountant',
          'teacher',
          'parent',
          'student',
          'employee',
        ]),
        password: z.string().min(8),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid user details.' });
        return;
      }
      if (parsed.data.roleKey === 'super_admin' && req.authUser!.roleKey !== 'super_admin') {
        res.status(403).json({ error: 'Only Super Administrator can create another Super Administrator.' });
        return;
      }
      const [school] = await db.select().from(schools).limit(1);
      const normalizedEmail = parsed.data.email.toLowerCase().trim();
      const created = await db.transaction(async (tx) => {
        const [u] = await tx
          .insert(users)
          .values({
            schoolId: school?.id ?? 1,
            email: normalizedEmail,
            fullName: parsed.data.fullName.trim(),
            phone: parsed.data.phone?.trim() ?? '',
            roleKey: parsed.data.roleKey,
            passwordHash: hashPassword(parsed.data.password),
            isActive: true,
          })
          .returning({
            id: users.id,
            email: users.email,
            fullName: users.fullName,
            roleKey: users.roleKey,
            isActive: users.isActive,
          });

        if (u.roleKey === 'parent') {
          const [existingParent] = await tx
            .select()
            .from(parents)
            .where(eq(parents.email, normalizedEmail))
            .limit(1);
          if (existingParent && !existingParent.userId) {
            await tx.update(parents).set({ userId: u.id }).where(eq(parents.id, existingParent.id));
          } else if (!existingParent) {
            await tx.insert(parents).values({
              schoolId: school?.id ?? 1,
              userId: u.id,
              fullName: u.fullName,
              email: normalizedEmail,
              phone: parsed.data.phone?.trim() ?? '',
            });
          }
        } else if (u.roleKey === 'teacher' || u.roleKey === 'employee') {
          const [existingEmp] = await tx
            .select()
            .from(employees)
            .where(eq(employees.email, normalizedEmail))
            .limit(1);
          if (existingEmp && !existingEmp.userId) {
            await tx.update(employees).set({ userId: u.id }).where(eq(employees.id, existingEmp.id));
          }
        }

        return u;
      });

      await writeAuditLog({
        actorUserId: req.authUser!.id,
        actorEmail: req.authUser!.email,
        actorRole: req.authUser!.roleKey,
        action: 'USER_CREATED',
        entityType: 'user',
        entityId: created.id,
        details: { email: created.email, roleKey: created.roleKey },
      });

      res.status(201).json({ user: created });
    } catch (error) {
      console.error('Create user error:', error);
      res.status(500).json({ error: 'Failed to create user.' });
    }
  }
);

router.patch(
  '/users/:id/status',
  requireAuth,
  requireRoles('super_admin', 'school_admin'),
  async (req: AuthenticatedRequest, res) => {
    try {
      const id = Number(req.params['id']);
      const { isActive } = z.object({ isActive: z.boolean() }).parse(req.body);
      const [target] = await db.select().from(users).where(eq(users.id, id)).limit(1);
      if (!target) {
        res.status(404).json({ error: 'User account not found.' });
        return;
      }
      if (target.roleKey === 'super_admin' && req.authUser!.roleKey !== 'super_admin') {
        res.status(403).json({ error: 'Only a Super Administrator can modify a Super Administrator account.' });
        return;
      }
      if (id === req.authUser!.id && !isActive) {
        res.status(400).json({ error: 'You cannot deactivate your own active session account.' });
        return;
      }
      const [updated] = await db.update(users).set({ isActive }).where(eq(users.id, id)).returning();
      await writeAuditLog({
        actorUserId: req.authUser!.id,
        actorEmail: req.authUser!.email,
        actorRole: req.authUser!.roleKey,
        action: isActive ? 'USER_ACTIVATED' : 'USER_DEACTIVATED',
        entityType: 'user',
        entityId: id,
      });
      res.json({ user: updated });
    } catch (error) {
      console.error('Update user status error:', error);
      res.status(400).json({ error: 'Failed to update account status.' });
    }
  }
);

router.patch(
  '/roles/:key',
  requireAuth,
  requireRoles('super_admin'),
  async (req: AuthenticatedRequest, res) => {
    try {
      const key = String(req.params['key']);
      const { permissionsJson } = z.object({ permissionsJson: z.array(z.string()) }).parse(req.body);
      const [updated] = await db
        .update(roles)
        .set({ permissionsJson })
        .where(eq(roles.key, key))
        .returning();
      await writeAuditLog({
        actorUserId: req.authUser!.id,
        actorEmail: req.authUser!.email,
        actorRole: req.authUser!.roleKey,
        action: 'ROLE_PERMISSIONS_UPDATED',
        entityType: 'role',
        entityId: key,
        details: { permissionsJson },
      });
      res.json({ role: updated });
    } catch (error) {
      console.error('Role permission update error:', error);
      res.status(400).json({ error: 'Failed to update role permissions.' });
    }
  }
);

router.get(
  '/audit-logs',
  requireAuth,
  requireRoles('super_admin', 'school_admin', 'principal'),
  async (_req, res) => {
    const logs = await db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(100);
    res.json({ logs });
  }
);

// School Settings & CMS Management
router.get(
  '/settings',
  requireAuth,
  requireRoles('super_admin', 'school_admin', 'accountant', 'principal'),
  async (_req, res) => {
    const [school] = await db.select().from(schools).limit(1);
    res.json({ school });
  }
);

router.patch(
  '/settings',
  requireAuth,
  requireRoles('super_admin', 'school_admin'),
  async (req: AuthenticatedRequest, res) => {
    try {
      const schema = z.object({
        name: z.string().min(2).optional(),
        tagline: z.string().optional(),
        address: z.string().optional(),
        city: z.string().optional(),
        phone: z.string().optional(),
        email: z.string().optional(),
        affiliationText: z.string().optional(),
        principalName: z.string().optional(),
        principalMessage: z.string().optional(),
        visionText: z.string().optional(),
        missionText: z.string().optional(),
        aboutText: z.string().optional(),
        mapLat: z.string().optional(),
        mapLng: z.string().optional(),
        upiId: z.string().optional(),
        upiPaymentLink: z.string().optional(),
        lateArrivalCutoff: z.string().optional(),
        retentionDays: z.coerce.number().int().min(365).optional(),
        demoMode: z.boolean().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid settings payload.' });
        return;
      }
      if (!isSafeLinkOrAsset(parsed.data.upiPaymentLink, true)) {
        res.status(400).json({ error: 'UPI payment link must use upi://, https://, or http://.' });
        return;
      }

      const [school] = await db.select().from(schools).limit(1);
      const [updated] = await db
        .update(schools)
        .set({ ...parsed.data, updatedAt: new Date() })
        .where(eq(schools.id, school.id))
        .returning();

      await writeAuditLog({
        actorUserId: req.authUser!.id,
        actorEmail: req.authUser!.email,
        actorRole: req.authUser!.roleKey,
        action: 'SCHOOL_SETTINGS_UPDATED',
        entityType: 'school',
        entityId: school.id,
      });

      res.json({ school: updated });
    } catch (error) {
      console.error('Update school settings error:', error);
      res.status(500).json({ error: 'Failed to update settings.' });
    }
  }
);

router.post(
  '/settings/upi-qr',
  requireAuth,
  requireRoles('super_admin', 'school_admin', 'accountant'),
  qrUpload.single('qr'),
  async (req: AuthenticatedRequest, res) => {
    try {
      if (!req.file) {
        res.status(400).json({ error: 'Valid PNG/JPEG/WEBP QR code image required.' });
        return;
      }
      const [school] = await db.select().from(schools).limit(1);
      const relPath = await storePrivateFile({
        folder: 'school_qr',
        prefix: 'upi_qr',
        buffer: req.file.buffer,
        mimetype: req.file.mimetype,
      });
      await db
        .update(schools)
        .set({ upiQrImagePath: relPath, updatedAt: new Date() })
        .where(eq(schools.id, school.id));

      await writeAuditLog({
        actorUserId: req.authUser!.id,
        actorEmail: req.authUser!.email,
        actorRole: req.authUser!.roleKey,
        action: 'UPI_QR_UPDATED',
        entityType: 'school',
        entityId: school.id,
      });

      res.json({ message: 'Official UPI QR updated.', upiQrImagePath: relPath });
    } catch (error) {
      console.error('UPI QR upload error:', error);
      res.status(500).json({ error: 'Failed to upload QR code.' });
    }
  }
);

// Authenticated view of School's UPI QR (accessible to parents & staff)
router.get('/upi-qr-image', requireAuth, async (_req, res) => {
  const [school] = await db.select().from(schools).limit(1);
  if (!school?.upiQrImagePath) {
    res.status(404).json({ error: 'No QR code uploaded yet.' });
    return;
  }
  const fileData = await readPrivateFile(school.upiQrImagePath);
  if (!fileData) {
    res.status(404).json({ error: 'QR image file not found.' });
    return;
  }
  res.setHeader('Content-Type', fileData.contentType);
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(fileData.buffer);
});

// CMS CRUD
router.get(
  '/cms',
  requireAuth,
  requireRoles('super_admin', 'school_admin', 'principal'),
  async (_req, res) => {
    const sectionsRows = await db.select().from(websiteContents).orderBy(websiteContents.sortOrder);
    const eventRows = await db.select().from(events).orderBy(events.eventDate);
    const announcementRows = await db.select().from(announcements).orderBy(desc(announcements.createdAt));
    const galleryRows = await db.select().from(galleryItems).orderBy(desc(galleryItems.id));
    res.json({
      sections: sectionsRows,
      events: eventRows,
      announcements: announcementRows,
      gallery: galleryRows,
    });
  }
);

router.post(
  '/cms/sections',
  requireAuth,
  requireRoles('super_admin', 'school_admin'),
  async (req: AuthenticatedRequest, res) => {
    try {
      const schema = z.object({
        sectionKey: z.string().min(2),
        title: z.string().min(2),
        subtitle: z.string().optional(),
        body: z.string().min(2),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid CMS section payload.' });
        return;
      }
      const [school] = await db.select().from(schools).limit(1);
      const [saved] = await db
        .insert(websiteContents)
        .values({
          schoolId: school.id,
          sectionKey: parsed.data.sectionKey.trim(),
          title: parsed.data.title.trim(),
          subtitle: parsed.data.subtitle?.trim() ?? '',
          body: parsed.data.body.trim(),
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [websiteContents.schoolId, websiteContents.sectionKey],
          set: {
            title: parsed.data.title.trim(),
            subtitle: parsed.data.subtitle?.trim() ?? '',
            body: parsed.data.body.trim(),
            updatedAt: new Date(),
          },
        })
        .returning();
      res.json({ section: saved });
    } catch (error) {
      console.error('CMS section save error:', error);
      res.status(500).json({ error: 'Failed to save CMS section.' });
    }
  }
);

router.post(
  '/cms/gallery',
  requireAuth,
  requireRoles('super_admin', 'school_admin'),
  async (req, res) => {
    try {
      const schema = z.object({
        title: z.string().min(2).max(120),
        category: z.string().min(2).max(40).default('Campus'),
        imageUrl: z.string().min(5).max(500),
        caption: z.string().max(300).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid gallery item payload.' });
        return;
      }
      if (!isSafeLinkOrAsset(parsed.data.imageUrl, false)) {
        res.status(400).json({ error: 'Gallery image URL must use https://, http://, or a local campus asset path.' });
        return;
      }
      const [school] = await db.select().from(schools).limit(1);
      const [created] = await db
        .insert(galleryItems)
        .values({
          schoolId: school.id,
          title: parsed.data.title.trim(),
          category: parsed.data.category.trim(),
          imageUrl: parsed.data.imageUrl.trim(),
          caption: parsed.data.caption?.trim() ?? '',
        })
        .returning();
      res.status(201).json({ item: created });
    } catch (error) {
      console.error('Create gallery item error:', error);
      res.status(500).json({ error: 'Failed to add gallery photo.' });
    }
  }
);

router.delete(
  '/cms/gallery/:id',
  requireAuth,
  requireRoles('super_admin', 'school_admin'),
  async (req: AuthenticatedRequest, res) => {
    const id = Number(req.params['id']);
    const [deleted] = await db.delete(galleryItems).where(eq(galleryItems.id, id)).returning();
    if (!deleted) {
      res.status(404).json({ error: 'Gallery item not found.' });
      return;
    }
    await writeAuditLog({
      actorUserId: req.authUser!.id,
      actorEmail: req.authUser!.email,
      actorRole: req.authUser!.roleKey,
      action: 'CMS_GALLERY_DELETED',
      entityType: 'gallery_item',
      entityId: id,
    });
    res.json({ deleted: true });
  }
);

router.post(
  '/cms/events',
  requireAuth,
  requireRoles('super_admin', 'school_admin', 'principal'),
  async (req, res) => {
    try {
      const schema = z.object({
        title: z.string().min(2),
        eventDate: z.string().min(8),
        location: z.string().min(2),
        description: z.string().min(2),
        category: z.string().default('Academic'),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid event payload.' });
        return;
      }
      const [school] = await db.select().from(schools).limit(1);
      const [created] = await db
        .insert(events)
        .values({
          schoolId: school.id,
          ...parsed.data,
          isPublic: true,
        })
        .returning();
      res.status(201).json({ event: created });
    } catch (error) {
      console.error('Create event error:', error);
      res.status(500).json({ error: 'Failed to create event.' });
    }
  }
);

router.delete(
  '/cms/events/:id',
  requireAuth,
  requireRoles('super_admin', 'school_admin'),
  async (req: AuthenticatedRequest, res) => {
    const id = Number(req.params['id']);
    const [deleted] = await db.delete(events).where(eq(events.id, id)).returning();
    if (!deleted) {
      res.status(404).json({ error: 'Event not found.' });
      return;
    }
    await writeAuditLog({
      actorUserId: req.authUser!.id,
      actorEmail: req.authUser!.email,
      actorRole: req.authUser!.roleKey,
      action: 'CMS_EVENT_DELETED',
      entityType: 'event',
      entityId: id,
    });
    res.json({ deleted: true });
  }
);

router.post(
  '/cms/announcements',
  requireAuth,
  requireRoles('super_admin', 'school_admin', 'principal', 'teacher'),
  async (req: AuthenticatedRequest, res) => {
    try {
      const schema = z.object({
        title: z.string().min(2),
        body: z.string().min(2),
        audience: z.enum(['all', 'public', 'parents', 'teachers', 'students', 'employees', 'class']),
        targetClassId: z.coerce.number().int().positive().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid announcement payload.' });
        return;
      }
      const [school] = await db.select().from(schools).limit(1);
      const [created] = await db
        .insert(announcements)
        .values({
          schoolId: school.id,
          title: parsed.data.title.trim(),
          body: parsed.data.body.trim(),
          audience: parsed.data.audience,
          targetClassId: parsed.data.targetClassId ?? null,
          isPublished: true,
          authorUserId: req.authUser!.id,
        })
        .returning();
      res.status(201).json({ announcement: created });
    } catch (error) {
      console.error('Create announcement error:', error);
      res.status(500).json({ error: 'Failed to publish announcement.' });
    }
  }
);

router.delete(
  '/cms/announcements/:id',
  requireAuth,
  requireRoles('super_admin', 'school_admin', 'principal'),
  async (req: AuthenticatedRequest, res) => {
    const id = Number(req.params['id']);
    const [deleted] = await db.delete(announcements).where(eq(announcements.id, id)).returning();
    if (!deleted) {
      res.status(404).json({ error: 'Announcement not found.' });
      return;
    }
    await writeAuditLog({
      actorUserId: req.authUser!.id,
      actorEmail: req.authUser!.email,
      actorRole: req.authUser!.roleKey,
      action: 'CMS_ANNOUNCEMENT_DELETED',
      entityType: 'announcement',
      entityId: id,
    });
    res.json({ deleted: true });
  }
);

export default router;
