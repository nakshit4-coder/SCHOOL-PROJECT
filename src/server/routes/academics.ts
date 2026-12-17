import { Router } from 'express';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  academicYears,
  announcements,
  attendanceRecords,
  classes,
  employees,
  examinations,
  examinationSchedules,
  homework,
  installments,
  marks,
  paymentSubmissions,
  periods,
  receipts,
  rfidEvents,
  rooms,
  schools,
  sections,
  studentFeeAssignments,
  students,
  studyMaterials,
  subjects,
  submissions,
  teacherClassAssignments,
  timetables,
} from '../../db/schema.ts';
import { calculateFeeSummary, computeAcademicGrade, computeOutstandingPaise } from '../domain/accounting.ts';
import { generateReportCardPdf } from '../domain/pdf.ts';
import { detectTimetableConflicts, solveTimetable } from '../domain/timetable.ts';
import {
  getAuthorizedStudentIdsForParent,
  getEmployeeForUser,
  getStudentForUser,
  getTeacherAssignments,
  requireAuth,
  requireRoles,
  type AuthenticatedRequest,
} from '../rbac.ts';

const router = Router();

// ==================== TEACHER PORTAL ====================
router.get(
  '/teacher/overview',
  requireAuth,
  requireRoles('super_admin', 'school_admin', 'principal', 'teacher'),
  async (req: AuthenticatedRequest, res) => {
    try {
      const user = req.authUser!;
      const emp = await getEmployeeForUser(user.id);
      const isTeacherOnly = user.roleKey === 'teacher';

      const assignments = emp
        ? await db
            .select({
              id: teacherClassAssignments.id,
              classId: teacherClassAssignments.classId,
              className: classes.name,
              sectionId: teacherClassAssignments.sectionId,
              sectionName: sections.name,
              subjectId: teacherClassAssignments.subjectId,
              subjectName: subjects.name,
              isClassTeacher: teacherClassAssignments.isClassTeacher,
            })
            .from(teacherClassAssignments)
            .leftJoin(classes, eq(teacherClassAssignments.classId, classes.id))
            .leftJoin(sections, eq(teacherClassAssignments.sectionId, sections.id))
            .leftJoin(subjects, eq(teacherClassAssignments.subjectId, subjects.id))
            .where(eq(teacherClassAssignments.employeeId, emp.id))
        : [];

      const allowedClassIds = [...new Set(assignments.map((a) => a.classId))];

      // Teacher sees only students in their assigned classes
      const allStudents = await db
        .select({
          id: students.id,
          admissionNumber: students.admissionNumber,
          fullName: students.fullName,
          classId: students.classId,
          sectionId: students.sectionId,
          className: classes.name,
          sectionName: sections.name,
        })
        .from(students)
        .leftJoin(classes, eq(students.classId, classes.id))
        .leftJoin(sections, eq(students.sectionId, sections.id))
        .where(eq(students.status, 'active'));

      const scopedStudents = isTeacherOnly
        ? allStudents.filter((s) => allowedClassIds.includes(s.classId))
        : allStudents;

      const hwRows = await db
        .select({
          id: homework.id,
          classId: homework.classId,
          sectionId: homework.sectionId,
          subjectId: homework.subjectId,
          subjectName: subjects.name,
          className: classes.name,
          sectionName: sections.name,
          kind: homework.kind,
          title: homework.title,
          description: homework.description,
          dueDate: homework.dueDate,
          createdAt: homework.createdAt,
        })
        .from(homework)
        .leftJoin(subjects, eq(homework.subjectId, subjects.id))
        .leftJoin(classes, eq(homework.classId, classes.id))
        .leftJoin(sections, eq(homework.sectionId, sections.id))
        .orderBy(desc(homework.createdAt));

      const scopedHw = isTeacherOnly ? hwRows.filter((h) => allowedClassIds.includes(h.classId)) : hwRows;

      const materialRows = await db
        .select({
          id: studyMaterials.id,
          classId: studyMaterials.classId,
          className: classes.name,
          subjectId: studyMaterials.subjectId,
          subjectName: subjects.name,
          title: studyMaterials.title,
          description: studyMaterials.description,
          createdAt: studyMaterials.createdAt,
        })
        .from(studyMaterials)
        .leftJoin(classes, eq(studyMaterials.classId, classes.id))
        .leftJoin(subjects, eq(studyMaterials.subjectId, subjects.id))
        .orderBy(desc(studyMaterials.createdAt));

      const timetableRows = emp
        ? await db
            .select({
              id: timetables.id,
              dayOfWeek: timetables.dayOfWeek,
              periodLabel: periods.label,
              startTime: periods.startTime,
              endTime: periods.endTime,
              className: classes.name,
              sectionName: sections.name,
              subjectName: subjects.name,
              roomName: rooms.name,
            })
            .from(timetables)
            .leftJoin(periods, eq(timetables.periodId, periods.id))
            .leftJoin(classes, eq(timetables.classId, classes.id))
            .leftJoin(sections, eq(timetables.sectionId, sections.id))
            .leftJoin(subjects, eq(timetables.subjectId, subjects.id))
            .leftJoin(rooms, eq(timetables.roomId, rooms.id))
            .where(eq(timetables.teacherEmployeeId, emp.id))
        : [];

      const subRows = await db
        .select({
          id: submissions.id,
          homeworkId: submissions.homeworkId,
          studentId: submissions.studentId,
          studentName: students.fullName,
          content: submissions.content,
          status: submissions.status,
          feedback: submissions.feedback,
          score: submissions.score,
          submittedAt: submissions.submittedAt,
        })
        .from(submissions)
        .leftJoin(students, eq(submissions.studentId, students.id))
        .orderBy(desc(submissions.submittedAt));

      const allowedHomeworkIds = new Set(scopedHw.map((h) => h.id));
      const scopedSubmissions = isTeacherOnly
        ? subRows.filter((s) => allowedHomeworkIds.has(s.homeworkId))
        : subRows;

      const examRows = await db.select().from(examinations).orderBy(desc(examinations.id));

      res.json({
        assignments,
        students: scopedStudents,
        homework: scopedHw,
        materials: isTeacherOnly ? materialRows.filter((m) => allowedClassIds.includes(m.classId)) : materialRows,
        timetable: timetableRows,
        submissions: scopedSubmissions,
        exams: examRows,
      });
    } catch (error) {
      console.error('Teacher overview error:', error);
      res.status(500).json({ error: 'Unable to load teacher portal.' });
    }
  }
);

router.post(
  '/teacher/attendance',
  requireAuth,
  requireRoles('super_admin', 'school_admin', 'teacher'),
  async (req: AuthenticatedRequest, res) => {
    try {
      const schema = z.object({
        attendanceDate: z.string().min(8),
        records: z.array(
          z.object({
            studentId: z.coerce.number().int().positive(),
            status: z.enum(['present', 'absent', 'late', 'excused']),
          })
        ),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid attendance payload.' });
        return;
      }

      if (req.authUser!.roleKey === 'teacher') {
        const assigns = await getTeacherAssignments(req.authUser!.id);
        const allowedClasses = new Set(assigns.map((a) => a.classId));
        const stIds = parsed.data.records.map((r) => r.studentId);
        if (stIds.length > 0) {
          const stRows = await db.select().from(students).where(inArray(students.id, stIds));
          for (const s of stRows) {
            if (!allowedClasses.has(s.classId)) {
              res.status(403).json({ error: 'Forbidden: Student belongs to an unassigned class.' });
              return;
            }
          }
        }
      }

      await db.transaction(async (tx) => {
        for (const item of parsed.data.records) {
          const [st] = await tx.select().from(students).where(eq(students.id, item.studentId)).limit(1);
          if (!st) continue;
          await tx
            .insert(attendanceRecords)
            .values({
              studentId: st.id,
              classId: st.classId,
              sectionId: st.sectionId,
              attendanceDate: parsed.data.attendanceDate,
              status: item.status,
              source: 'manual',
              markedBy: req.authUser!.id,
            })
            .onConflictDoUpdate({
              target: [attendanceRecords.studentId, attendanceRecords.attendanceDate],
              set: {
                status: item.status,
                markedBy: req.authUser!.id,
                updatedAt: new Date(),
              },
            });
        }
      });

      res.json({ saved: parsed.data.records.length });
    } catch (error) {
      console.error('Mark attendance error:', error);
      res.status(500).json({ error: 'Failed to save class attendance.' });
    }
  }
);

router.post(
  '/teacher/homework',
  requireAuth,
  requireRoles('super_admin', 'school_admin', 'teacher'),
  async (req: AuthenticatedRequest, res) => {
    try {
      const schema = z.object({
        classId: z.coerce.number().int().positive(),
        sectionId: z.coerce.number().int().positive(),
        subjectId: z.coerce.number().int().positive(),
        kind: z.enum(['homework', 'assignment']).default('homework'),
        title: z.string().min(2),
        description: z.string().min(4),
        dueDate: z.string().min(8),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid homework fields.' });
        return;
      }

      if (req.authUser!.roleKey === 'teacher') {
        const assigns = await getTeacherAssignments(req.authUser!.id);
        const authorized = assigns.some(
          (a) => a.classId === parsed.data.classId && a.subjectId === parsed.data.subjectId
        );
        if (!authorized) {
          res.status(403).json({ error: 'You are not assigned to this class and subject.' });
          return;
        }
      }

      const [created] = await db
        .insert(homework)
        .values({
          ...parsed.data,
          teacherUserId: req.authUser!.id,
        })
        .returning();

      res.status(201).json({ homework: created });
    } catch (error) {
      console.error('Create homework error:', error);
      res.status(500).json({ error: 'Failed to create homework.' });
    }
  }
);

router.post(
  '/teacher/materials',
  requireAuth,
  requireRoles('super_admin', 'school_admin', 'teacher'),
  async (req: AuthenticatedRequest, res) => {
    try {
      const schema = z.object({
        classId: z.coerce.number().int().positive(),
        subjectId: z.coerce.number().int().positive(),
        title: z.string().min(2),
        description: z.string().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid study material payload.' });
        return;
      }
      if (req.authUser!.roleKey === 'teacher') {
        const assigns = await getTeacherAssignments(req.authUser!.id);
        const authorized = assigns.some(
          (a) => a.classId === parsed.data.classId && a.subjectId === parsed.data.subjectId
        );
        if (!authorized) {
          res.status(403).json({ error: 'You are not assigned to this class and subject.' });
          return;
        }
      }
      const [created] = await db
        .insert(studyMaterials)
        .values({
          classId: parsed.data.classId,
          subjectId: parsed.data.subjectId,
          teacherUserId: req.authUser!.id,
          title: parsed.data.title.trim(),
          description: parsed.data.description?.trim() ?? '',
        })
        .returning();
      res.status(201).json({ material: created });
    } catch (error) {
      console.error('Create study material error:', error);
      res.status(500).json({ error: 'Failed to upload study material.' });
    }
  }
);

router.patch(
  '/teacher/submissions/:id/feedback',
  requireAuth,
  requireRoles('super_admin', 'school_admin', 'teacher'),
  async (req: AuthenticatedRequest, res) => {
    const id = Number(req.params['id']);
    const schema = z.object({ feedback: z.string().min(1), score: z.string().optional() });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Feedback text required.' });
      return;
    }

    const [sub] = await db.select().from(submissions).where(eq(submissions.id, id)).limit(1);
    if (!sub) {
      res.status(404).json({ error: 'Submission not found.' });
      return;
    }

    if (req.authUser!.roleKey === 'teacher') {
      const [hw] = await db.select().from(homework).where(eq(homework.id, sub.homeworkId)).limit(1);
      const assigns = await getTeacherAssignments(req.authUser!.id);
      const authorized = hw && assigns.some((a) => a.classId === hw.classId && a.subjectId === hw.subjectId);
      if (!authorized) {
        res.status(403).json({ error: 'You are not authorized to grade submissions for this class.' });
        return;
      }
    }

    const [updated] = await db
      .update(submissions)
      .set({ feedback: parsed.data.feedback, score: parsed.data.score ?? '', status: 'graded' })
      .where(eq(submissions.id, id))
      .returning();
    res.json({ submission: updated });
  }
);

// ==================== PARENT PORTAL (Multi-child scoped) ====================
router.get(
  '/parent/overview',
  requireAuth,
  requireRoles('parent', 'super_admin'),
  async (req: AuthenticatedRequest, res) => {
    try {
      const user = req.authUser!;
      let studentIds = await getAuthorizedStudentIdsForParent(user.id);
      if (user.roleKey === 'super_admin' && studentIds.length === 0) {
        const firstTwo = await db.select({ id: students.id }).from(students).limit(2);
        studentIds = firstTwo.map((s) => s.id);
      }

      if (studentIds.length === 0) {
        res.json({ children: [], announcements: [], schoolUpi: null });
        return;
      }

      const [school] = await db.select().from(schools).limit(1);
      const childProfiles = await db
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
          status: students.status,
        })
        .from(students)
        .leftJoin(classes, eq(students.classId, classes.id))
        .leftJoin(sections, eq(students.sectionId, sections.id))
        .where(inArray(students.id, studentIds));

      const todayIso = new Date().toISOString().slice(0, 10);

      const childrenData = await Promise.all(
        childProfiles.map(async (child) => {
          const att = await db
            .select()
            .from(attendanceRecords)
            .where(eq(attendanceRecords.studentId, child.id))
            .orderBy(desc(attendanceRecords.attendanceDate))
            .limit(30);

          const rfidLogs = await db
            .select()
            .from(rfidEvents)
            .where(eq(rfidEvents.studentId, child.id))
            .orderBy(desc(rfidEvents.eventTimestamp))
            .limit(15);

          const feeAssignments = await db
            .select()
            .from(studentFeeAssignments)
            .where(eq(studentFeeAssignments.studentId, child.id));

          const rcpts = await db
            .select()
            .from(receipts)
            .where(eq(receipts.studentId, child.id))
            .orderBy(desc(receipts.createdAt));

          const hw = await db
            .select({
              id: homework.id,
              subjectName: subjects.name,
              kind: homework.kind,
              title: homework.title,
              description: homework.description,
              dueDate: homework.dueDate,
            })
            .from(homework)
            .leftJoin(subjects, eq(homework.subjectId, subjects.id))
            .where(and(eq(homework.classId, child.classId), eq(homework.sectionId, child.sectionId)))
            .orderBy(desc(homework.createdAt));

          // Strictly ONLY published examination results!
          const publishedMarks = await db
            .select({
              examinationId: examinations.id,
              examName: examinations.name,
              subjectName: subjects.name,
              obtainedMarks: marks.obtainedMarks,
              maxMarks: marks.maxMarks,
              grade: marks.grade,
              remarks: marks.remarks,
            })
            .from(marks)
            .innerJoin(examinations, and(eq(marks.examinationId, examinations.id), eq(examinations.isPublished, true)))
            .leftJoin(subjects, eq(marks.subjectId, subjects.id))
            .where(eq(marks.studentId, child.id));

          const tt = await db
            .select({
              dayOfWeek: timetables.dayOfWeek,
              periodLabel: periods.label,
              startTime: periods.startTime,
              endTime: periods.endTime,
              subjectName: subjects.name,
              roomName: rooms.name,
            })
            .from(timetables)
            .leftJoin(periods, eq(timetables.periodId, periods.id))
            .leftJoin(subjects, eq(timetables.subjectId, subjects.id))
            .leftJoin(rooms, eq(timetables.roomId, rooms.id))
            .where(and(eq(timetables.classId, child.classId), eq(timetables.sectionId, child.sectionId)));

          const subs = await db
            .select({
              id: paymentSubmissions.id,
              amountPaise: paymentSubmissions.amountPaise,
              upiReference: paymentSubmissions.upiReference,
              paymentDate: paymentSubmissions.paymentDate,
              status: paymentSubmissions.status,
              rejectionReason: paymentSubmissions.rejectionReason,
              createdAt: paymentSubmissions.createdAt,
            })
            .from(paymentSubmissions)
            .where(eq(paymentSubmissions.studentId, child.id))
            .orderBy(desc(paymentSubmissions.createdAt));

          const instRows = await db
            .select()
            .from(installments)
            .where(eq(installments.studentId, child.id))
            .orderBy(installments.dueDate);

          return {
            profile: child,
            attendance: att,
            rfidEvents: rfidLogs,
            feeSummary: calculateFeeSummary(feeAssignments),
            feeAssignments: feeAssignments.map((f) => ({
              ...f,
              outstandingPaise: computeOutstandingPaise(f),
            })),
            paymentSubmissions: subs,
            installments: instRows,
            receipts: rcpts,
            homework: hw,
            results: publishedMarks,
            timetable: tt,
            todayAttendance: att.find((a) => a.attendanceDate === todayIso) || null,
          };
        })
      );

      const ann = await db
        .select()
        .from(announcements)
        .where(eq(announcements.isPublished, true))
        .orderBy(desc(announcements.createdAt))
        .limit(10);

      res.json({
        children: childrenData,
        announcements: ann.filter((a) => ['all', 'parents', 'public'].includes(a.audience)),
        schoolUpi: school
          ? {
              upiId: school.upiId,
              upiPaymentLink: school.upiPaymentLink,
              hasQrImage: Boolean(school.upiQrImagePath),
            }
          : null,
      });
    } catch (error) {
      console.error('Parent overview error:', error);
      res.status(500).json({ error: 'Unable to load parent portal.' });
    }
  }
);

// ==================== STUDENT PORTAL ====================
router.get(
  '/student/overview',
  requireAuth,
  requireRoles('student', 'super_admin'),
  async (req: AuthenticatedRequest, res) => {
    try {
      const user = req.authUser!;
      let student = await getStudentForUser(user.id);
      if (user.roleKey === 'super_admin' && !student) {
        const rows = await db.select().from(students).limit(1);
        student = rows[0] ?? null;
      }

      if (!student) {
        res.status(404).json({ error: 'Student profile not linked to this account.' });
        return;
      }

      const [cls] = await db.select().from(classes).where(eq(classes.id, student.classId)).limit(1);
      const [sec] = await db.select().from(sections).where(eq(sections.id, student.sectionId)).limit(1);

      const tt = await db
        .select({
          dayOfWeek: timetables.dayOfWeek,
          periodLabel: periods.label,
          startTime: periods.startTime,
          endTime: periods.endTime,
          subjectName: subjects.name,
          roomName: rooms.name,
        })
        .from(timetables)
        .leftJoin(periods, eq(timetables.periodId, periods.id))
        .leftJoin(subjects, eq(timetables.subjectId, subjects.id))
        .leftJoin(rooms, eq(timetables.roomId, rooms.id))
        .where(and(eq(timetables.classId, student.classId), eq(timetables.sectionId, student.sectionId)));

      const hw = await db
        .select({
          id: homework.id,
          subjectName: subjects.name,
          kind: homework.kind,
          title: homework.title,
          description: homework.description,
          dueDate: homework.dueDate,
        })
        .from(homework)
        .leftJoin(subjects, eq(homework.subjectId, subjects.id))
        .where(and(eq(homework.classId, student.classId), eq(homework.sectionId, student.sectionId)))
        .orderBy(desc(homework.createdAt));

      const mySubs = await db
        .select()
        .from(submissions)
        .where(eq(submissions.studentId, student.id));

      const materials = await db
        .select({
          id: studyMaterials.id,
          subjectName: subjects.name,
          title: studyMaterials.title,
          description: studyMaterials.description,
          createdAt: studyMaterials.createdAt,
        })
        .from(studyMaterials)
        .leftJoin(subjects, eq(studyMaterials.subjectId, subjects.id))
        .where(eq(studyMaterials.classId, student.classId));

      const schedules = await db
        .select({
          examName: examinations.name,
          subjectName: subjects.name,
          examDate: examinationSchedules.examDate,
          startTime: examinationSchedules.startTime,
          maxMarks: examinationSchedules.maxMarks,
        })
        .from(examinationSchedules)
        .leftJoin(examinations, eq(examinationSchedules.examinationId, examinations.id))
        .leftJoin(subjects, eq(examinationSchedules.subjectId, subjects.id))
        .where(eq(examinationSchedules.classId, student.classId));

      const publishedResults = await db
        .select({
          examinationId: examinations.id,
          examName: examinations.name,
          subjectName: subjects.name,
          obtainedMarks: marks.obtainedMarks,
          maxMarks: marks.maxMarks,
          grade: marks.grade,
          remarks: marks.remarks,
        })
        .from(marks)
        .innerJoin(examinations, and(eq(marks.examinationId, examinations.id), eq(examinations.isPublished, true)))
        .leftJoin(subjects, eq(marks.subjectId, subjects.id))
        .where(eq(marks.studentId, student.id));

      const att = await db
        .select()
        .from(attendanceRecords)
        .where(eq(attendanceRecords.studentId, student.id))
        .orderBy(desc(attendanceRecords.attendanceDate))
        .limit(30);

      const ann = await db
        .select()
        .from(announcements)
        .where(eq(announcements.isPublished, true))
        .orderBy(desc(announcements.createdAt))
        .limit(8);

      res.json({
        profile: { ...student, className: cls?.name ?? '', sectionName: sec?.name ?? '' },
        timetable: tt,
        homework: hw.map((h) => ({
          ...h,
          submission: mySubs.find((s) => s.homeworkId === h.id) || null,
        })),
        materials,
        examSchedules: schedules,
        results: publishedResults,
        attendance: att,
        announcements: ann.filter((a) => ['all', 'students', 'public'].includes(a.audience)),
      });
    } catch (error) {
      console.error('Student overview error:', error);
      res.status(500).json({ error: 'Unable to load student portal.' });
    }
  }
);

router.post(
  '/student/homework/:homeworkId/submit',
  requireAuth,
  requireRoles('student', 'super_admin'),
  async (req: AuthenticatedRequest, res) => {
    try {
      const homeworkId = Number(req.params['homeworkId']);
      const { content } = z.object({ content: z.string().min(4) }).parse(req.body);
      const student = await getStudentForUser(req.authUser!.id);
      if (!student) {
        res.status(404).json({ error: 'Student profile not found.' });
        return;
      }
      const [sub] = await db
        .insert(submissions)
        .values({
          homeworkId,
          studentId: student.id,
          content: content.trim(),
          status: 'submitted',
        })
        .onConflictDoUpdate({
          target: [submissions.homeworkId, submissions.studentId],
          set: { content: content.trim(), submittedAt: new Date() },
        })
        .returning();
      res.status(201).json({ submission: sub });
    } catch (error) {
      console.error('Submit homework error:', error);
      res.status(400).json({ error: 'Failed to submit assignment.' });
    }
  }
);

// ==================== EXAMINATIONS & RESULTS ====================
router.get('/exams', requireAuth, async (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  if (!['super_admin', 'school_admin', 'principal', 'teacher', 'parent', 'student'].includes(user.roleKey)) {
    res.status(403).json({ error: 'Access denied to examination records.' });
    return;
  }

  const allExams = await db.select().from(examinations).orderBy(desc(examinations.id));
  const isStaff = ['super_admin', 'school_admin', 'principal', 'teacher'].includes(user.roleKey);
  const visibleExams = isStaff ? allExams : allExams.filter((e) => e.isPublished);
  const visibleExamIds = new Set(visibleExams.map((e) => e.id));

  const allSchedules = await db
    .select({
      id: examinationSchedules.id,
      examinationId: examinationSchedules.examinationId,
      classId: examinationSchedules.classId,
      className: classes.name,
      subjectId: examinationSchedules.subjectId,
      subjectName: subjects.name,
      examDate: examinationSchedules.examDate,
      startTime: examinationSchedules.startTime,
      maxMarks: examinationSchedules.maxMarks,
      passingMarks: examinationSchedules.passingMarks,
    })
    .from(examinationSchedules)
    .leftJoin(classes, eq(examinationSchedules.classId, classes.id))
    .leftJoin(subjects, eq(examinationSchedules.subjectId, subjects.id));

  const visibleSchedules = isStaff
    ? allSchedules
    : allSchedules.filter((s) => visibleExamIds.has(s.examinationId));

  res.json({ exams: visibleExams, schedules: visibleSchedules });
});

router.post(
  '/exams',
  requireAuth,
  requireRoles('super_admin', 'school_admin', 'principal'),
  async (req, res) => {
    try {
      const schema = z.object({
        name: z.string().min(2),
        startDate: z.string().min(8),
        endDate: z.string().min(8),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid exam details.' });
        return;
      }
      const [school] = await db.select().from(schools).limit(1);
      const [ay] = await db.select().from(academicYears).where(eq(academicYears.isCurrent, true)).limit(1);
      const [created] = await db
        .insert(examinations)
        .values({
          schoolId: school.id,
          academicYearId: ay.id,
          name: parsed.data.name.trim(),
          startDate: parsed.data.startDate,
          endDate: parsed.data.endDate,
          isPublished: false,
        })
        .returning();
      res.status(201).json({ exam: created });
    } catch (error) {
      console.error('Create exam error:', error);
      res.status(500).json({ error: 'Failed to create examination.' });
    }
  }
);

router.post(
  '/exams/:id/schedules',
  requireAuth,
  requireRoles('super_admin', 'school_admin', 'principal'),
  async (req, res) => {
    try {
      const examinationId = Number(req.params['id']);
      const schema = z.object({
        classId: z.coerce.number().int().positive(),
        subjectId: z.coerce.number().int().positive(),
        examDate: z.string().min(8),
        startTime: z.string().min(4).default('09:30'),
        maxMarks: z.coerce.number().int().min(10).default(100),
        passingMarks: z.coerce.number().int().min(1).default(35),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid exam schedule payload.' });
        return;
      }
      const [saved] = await db
        .insert(examinationSchedules)
        .values({
          examinationId,
          ...parsed.data,
        })
        .onConflictDoUpdate({
          target: [examinationSchedules.examinationId, examinationSchedules.classId, examinationSchedules.subjectId],
          set: {
            examDate: parsed.data.examDate,
            startTime: parsed.data.startTime,
            maxMarks: parsed.data.maxMarks,
            passingMarks: parsed.data.passingMarks,
          },
        })
        .returning();
      res.status(201).json({ schedule: saved });
    } catch (error) {
      console.error('Exam schedule error:', error);
      res.status(500).json({ error: 'Failed to schedule exam.' });
    }
  }
);

router.patch(
  '/exams/:id/publish',
  requireAuth,
  requireRoles('super_admin', 'school_admin', 'principal'),
  async (req, res) => {
    const id = Number(req.params['id']);
    const { isPublished } = z.object({ isPublished: z.boolean() }).parse(req.body);
    const [updated] = await db
      .update(examinations)
      .set({ isPublished })
      .where(eq(examinations.id, id))
      .returning();
    res.json({ exam: updated });
  }
);

router.post(
  '/exams/:id/marks',
  requireAuth,
  requireRoles('super_admin', 'school_admin', 'principal', 'teacher'),
  async (req: AuthenticatedRequest, res) => {
    try {
      const examinationId = Number(req.params['id']);
      const schema = z.object({
        studentId: z.coerce.number().int().positive(),
        subjectId: z.coerce.number().int().positive(),
        obtainedMarks: z.coerce.number().int().min(0),
        maxMarks: z.coerce.number().int().min(1),
        remarks: z.string().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success || parsed.data.obtainedMarks > parsed.data.maxMarks) {
        res.status(400).json({ error: 'Obtained marks cannot exceed maximum marks.' });
        return;
      }

      if (req.authUser!.roleKey === 'teacher') {
        const assigns = await getTeacherAssignments(req.authUser!.id);
        const [st] = await db.select().from(students).where(eq(students.id, parsed.data.studentId)).limit(1);
        const ok =
          st &&
          assigns.some((a) => a.classId === st.classId && a.subjectId === parsed.data.subjectId);
        if (!ok) {
          res.status(403).json({ error: 'You are not authorized to enter marks for this student/subject.' });
          return;
        }
      }

      const { grade } = computeAcademicGrade(parsed.data.obtainedMarks, parsed.data.maxMarks);
      const [saved] = await db
        .insert(marks)
        .values({
          examinationId,
          studentId: parsed.data.studentId,
          subjectId: parsed.data.subjectId,
          obtainedMarks: parsed.data.obtainedMarks,
          maxMarks: parsed.data.maxMarks,
          grade,
          remarks: parsed.data.remarks?.trim() ?? '',
          enteredBy: req.authUser!.id,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [marks.examinationId, marks.studentId, marks.subjectId],
          set: {
            obtainedMarks: parsed.data.obtainedMarks,
            maxMarks: parsed.data.maxMarks,
            grade,
            remarks: parsed.data.remarks?.trim() ?? '',
            enteredBy: req.authUser!.id,
            updatedAt: new Date(),
          },
        })
        .returning();

      res.json({ mark: saved });
    } catch (error) {
      console.error('Enter marks error:', error);
      res.status(500).json({ error: 'Failed to save marks.' });
    }
  }
);

router.get('/exams/:examId/marks', requireAuth, async (req: AuthenticatedRequest, res) => {
  const examId = Number(req.params['examId']);
  const user = req.authUser!;
  if (!['super_admin', 'school_admin', 'principal', 'teacher', 'parent', 'student'].includes(user.roleKey)) {
    res.status(403).json({ error: 'Forbidden: You do not have permission to view examination marks.' });
    return;
  }

  const [exam] = await db.select().from(examinations).where(eq(examinations.id, examId)).limit(1);
  if (!exam) {
    res.status(404).json({ error: 'Exam not found.' });
    return;
  }

  if ((user.roleKey === 'parent' || user.roleKey === 'student') && !exam.isPublished) {
    res.status(403).json({ error: 'Examination results have not been published yet.' });
    return;
  }

  const rows = await db
    .select({
      id: marks.id,
      studentId: marks.studentId,
      classId: students.classId,
      studentName: students.fullName,
      admissionNumber: students.admissionNumber,
      subjectId: marks.subjectId,
      subjectName: subjects.name,
      obtainedMarks: marks.obtainedMarks,
      maxMarks: marks.maxMarks,
      grade: marks.grade,
      remarks: marks.remarks,
    })
    .from(marks)
    .leftJoin(students, eq(marks.studentId, students.id))
    .leftJoin(subjects, eq(marks.subjectId, subjects.id))
    .where(eq(marks.examinationId, examId));

  let scopedRows = rows;
  if (user.roleKey === 'parent') {
    const allowedIds = await getAuthorizedStudentIdsForParent(user.id);
    scopedRows = rows.filter((r) => allowedIds.includes(r.studentId));
  } else if (user.roleKey === 'student') {
    const self = await getStudentForUser(user.id);
    scopedRows = self ? rows.filter((r) => r.studentId === self.id) : [];
  } else if (user.roleKey === 'teacher') {
    const assigns = await getTeacherAssignments(user.id);
    scopedRows = rows.filter((r) =>
      assigns.some((a) => a.classId === r.classId && a.subjectId === r.subjectId)
    );
  }

  res.json({ exam, marks: scopedRows });
});

router.get('/exams/:examId/report-card/:studentId/pdf', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const examId = Number(req.params['examId']);
    const studentId = Number(req.params['studentId']);
    const user = req.authUser!;

    const [exam] = await db.select().from(examinations).where(eq(examinations.id, examId)).limit(1);
    if (!exam) {
      res.status(404).json({ error: 'Examination not found.' });
      return;
    }

    if (user.roleKey === 'parent') {
      const allowed = await getAuthorizedStudentIdsForParent(user.id);
      if (!allowed.includes(studentId) || !exam.isPublished) {
        res.status(403).json({ error: 'Report card not accessible.' });
        return;
      }
    } else if (user.roleKey === 'student') {
      const self = await getStudentForUser(user.id);
      if (!self || self.id !== studentId || !exam.isPublished) {
        res.status(403).json({ error: 'Report card not accessible.' });
        return;
      }
    } else if (user.roleKey === 'teacher') {
      const assigns = await getTeacherAssignments(user.id);
      const [stCheck] = await db.select({ classId: students.classId }).from(students).where(eq(students.id, studentId)).limit(1);
      if (!stCheck || !assigns.some((a) => a.classId === stCheck.classId)) {
        res.status(403).json({ error: 'Report card not accessible outside your assigned classes.' });
        return;
      }
    } else if (!['super_admin', 'school_admin', 'principal'].includes(user.roleKey)) {
      res.status(403).json({ error: 'Report card not accessible.' });
      return;
    }

    const [st] = await db
      .select({
        fullName: students.fullName,
        admissionNumber: students.admissionNumber,
        className: classes.name,
        sectionName: sections.name,
        ayName: academicYears.name,
      })
      .from(students)
      .leftJoin(classes, eq(students.classId, classes.id))
      .leftJoin(sections, eq(students.sectionId, sections.id))
      .leftJoin(academicYears, eq(students.academicYearId, academicYears.id))
      .where(eq(students.id, studentId))
      .limit(1);

    const markRows = await db
      .select({
        subjectName: subjects.name,
        maxMarks: marks.maxMarks,
        obtainedMarks: marks.obtainedMarks,
        grade: marks.grade,
        remarks: marks.remarks,
      })
      .from(marks)
      .leftJoin(subjects, eq(marks.subjectId, subjects.id))
      .where(and(eq(marks.examinationId, examId), eq(marks.studentId, studentId)));

    const totalObtained = markRows.reduce((s, m) => s + m.obtainedMarks, 0);
    const totalMax = markRows.reduce((s, m) => s + m.maxMarks, 0);
    const { percentage, grade } = computeAcademicGrade(totalObtained, totalMax);
    const [school] = await db.select().from(schools).limit(1);

    const pdfBuf = await generateReportCardPdf({
      schoolName: school?.name || 'Royal International School',
      schoolAddress: school?.address || '',
      examName: exam.name,
      academicYear: st?.ayName || '2026-2027',
      studentName: st?.fullName || '',
      admissionNumber: st?.admissionNumber || '',
      className: st?.className || '',
      sectionName: st?.sectionName || '',
      subjects: markRows.map((m) => ({
        subjectName: m.subjectName || '',
        maxMarks: m.maxMarks,
        obtainedMarks: m.obtainedMarks,
        grade: m.grade,
        remarks: m.remarks,
      })),
      totalObtained,
      totalMax,
      percentage,
      overallGrade: grade,
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="ReportCard_${st?.admissionNumber}.pdf"`);
    res.send(pdfBuf);
  } catch (error) {
    console.error('Report card PDF error:', error);
    res.status(500).json({ error: 'Failed to generate report card PDF.' });
  }
});

// ==================== TIMETABLE & CONSTRAINT SOLVER ====================
router.get('/timetable', requireAuth, async (_req, res) => {
  const entries = await db
    .select({
      id: timetables.id,
      classId: timetables.classId,
      className: classes.name,
      sectionId: timetables.sectionId,
      sectionName: sections.name,
      dayOfWeek: timetables.dayOfWeek,
      periodId: timetables.periodId,
      periodLabel: periods.label,
      startTime: periods.startTime,
      endTime: periods.endTime,
      subjectId: timetables.subjectId,
      subjectName: subjects.name,
      teacherEmployeeId: timetables.teacherEmployeeId,
      teacherName: employees.fullName,
      roomId: timetables.roomId,
      roomName: rooms.name,
    })
    .from(timetables)
    .leftJoin(classes, eq(timetables.classId, classes.id))
    .leftJoin(sections, eq(timetables.sectionId, sections.id))
    .leftJoin(periods, eq(timetables.periodId, periods.id))
    .leftJoin(subjects, eq(timetables.subjectId, subjects.id))
    .leftJoin(employees, eq(timetables.teacherEmployeeId, employees.id))
    .leftJoin(rooms, eq(timetables.roomId, rooms.id));

  const roomRows = await db.select().from(rooms).orderBy(rooms.name);
  const periodRows = await db.select().from(periods).orderBy(periods.periodNumber);
  const teacherRows = await db.select().from(employees).where(eq(employees.isTeacher, true));

  res.json({ entries, rooms: roomRows, periods: periodRows, teachers: teacherRows });
});

router.post(
  '/timetable/manual',
  requireAuth,
  requireRoles('super_admin', 'school_admin'),
  async (req, res) => {
    try {
      const schema = z.object({
        classId: z.coerce.number().int().positive(),
        sectionId: z.coerce.number().int().positive(),
        dayOfWeek: z.enum(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']),
        periodId: z.coerce.number().int().positive(),
        subjectId: z.coerce.number().int().positive(),
        teacherEmployeeId: z.coerce.number().int().positive(),
        roomId: z.coerce.number().int().positive(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid timetable entry.' });
        return;
      }

      const [ay] = await db.select().from(academicYears).where(eq(academicYears.isCurrent, true)).limit(1);
      const existing = await db.select().from(timetables).where(eq(timetables.academicYearId, ay.id));

      const conflicts = detectTimetableConflicts([
        ...existing.map((e) => ({
          classId: e.classId,
          sectionId: e.sectionId,
          dayOfWeek: e.dayOfWeek,
          periodId: e.periodId,
          subjectId: e.subjectId,
          teacherEmployeeId: e.teacherEmployeeId,
          roomId: e.roomId,
        })),
        parsed.data,
      ]);

      if (conflicts.length > 0) {
        res.status(409).json({ error: 'Timetable conflict detected', conflicts });
        return;
      }

      const [created] = await db
        .insert(timetables)
        .values({ academicYearId: ay.id, ...parsed.data })
        .returning();

      res.status(201).json({ entry: created });
    } catch (error) {
      console.error('Manual timetable error:', error);
      res.status(409).json({ error: 'Timetable slot conflict (teacher, class, or room already booked).' });
    }
  }
);

router.post(
  '/timetable/auto-generate',
  requireAuth,
  requireRoles('super_admin', 'school_admin'),
  async (req, res) => {
    try {
      const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
      const [ay] = await db.select().from(academicYears).where(eq(academicYears.isCurrent, true)).limit(1);
      const periodRows = await db.select().from(periods).orderBy(periods.periodNumber);
      const roomRows = await db.select().from(rooms);
      const assigns = await db
        .select({
          classId: teacherClassAssignments.classId,
          sectionId: teacherClassAssignments.sectionId,
          subjectId: teacherClassAssignments.subjectId,
          subjectName: subjects.name,
          periodsPerWeek: subjects.periodsPerWeek,
          teacherEmployeeId: teacherClassAssignments.employeeId,
          teacherName: employees.fullName,
          availabilityJson: employees.availabilityJson,
        })
        .from(teacherClassAssignments)
        .leftJoin(subjects, eq(teacherClassAssignments.subjectId, subjects.id))
        .leftJoin(employees, eq(teacherClassAssignments.employeeId, employees.id))
        .where(eq(teacherClassAssignments.academicYearId, ay.id));

      if (assigns.length === 0) {
        res.status(400).json({ error: 'No teacher-class-subject assignments found to schedule.' });
        return;
      }

      const slots = days.flatMap((dayOfWeek) =>
        periodRows.map((p) => ({ dayOfWeek, periodId: p.id, isBreak: p.isBreak }))
      );

      const teacherAvailability: Record<number, Record<string, number[]>> = {};
      for (const a of assigns) {
        if (a.availabilityJson) {
          teacherAvailability[a.teacherEmployeeId] = a.availabilityJson;
        }
      }

      const result = solveTimetable({
        requirements: assigns.map((a) => ({
          classId: a.classId,
          sectionId: a.sectionId,
          subjectId: a.subjectId,
          subjectName: a.subjectName || 'Subject',
          teacherEmployeeId: a.teacherEmployeeId,
          teacherName: a.teacherName || 'Teacher',
          periodsPerWeek: Math.min(a.periodsPerWeek || 3, 4),
        })),
        slots,
        rooms: roomRows.map((r) => ({ id: r.id, name: r.name, roomType: r.roomType })),
        teacherAvailability,
      });

      if (!result.success) {
        res.status(422).json({
          error: 'Could not generate conflict-free timetable.',
          conflicts: result.conflicts,
        });
        return;
      }

      const replaceExisting = Boolean(req.body?.replaceExisting);
      if (replaceExisting) {
        await db.transaction(async (tx) => {
          await tx.delete(timetables).where(eq(timetables.academicYearId, ay.id));
          await tx.insert(timetables).values(
            result.schedule.map((item) => ({
              academicYearId: ay.id,
              ...item,
            }))
          );
        });
      }

      res.json({
        generatedCount: result.schedule.length,
        saved: replaceExisting,
        schedule: result.schedule,
      });
    } catch (error) {
      console.error('Auto timetable error:', error);
      res.status(500).json({ error: 'Timetable solver failed.' });
    }
  }
);

export default router;
