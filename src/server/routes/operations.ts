import { Router } from 'express';
import { count, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  academicYears,
  attendanceRecords,
  classes,
  departments,
  documentTemplates,
  drivers,
  employeeAttendance,
  employees,
  employeeTasks,
  generatedDocuments,
  leaveRequests,
  payments,
  routeStops,
  schools,
  sections,
  studentFeeAssignments,
  students,
  studentTransportAssignments,
  transportRoutes,
  users,
  vehicles,
} from '../../db/schema.ts';
import { calculateFeeSummary } from '../domain/accounting.ts';
import { generateCertificatePdf } from '../domain/pdf.ts';
import {
  getAuthorizedStudentIdsForParent,
  getEmployeeForUser,
  getStudentForUser,
  requireAuth,
  requireRoles,
  type AuthenticatedRequest,
} from '../rbac.ts';
import { writeAuditLog } from '../security.ts';

const router = Router();

// ==================== HR & EMPLOYEE MANAGEMENT ====================
router.get(
  '/hr/overview',
  requireAuth,
  requireRoles('super_admin', 'school_admin', 'principal', 'employee', 'teacher', 'accountant'),
  async (req: AuthenticatedRequest, res) => {
    try {
      const user = req.authUser!;
      const isManager = ['super_admin', 'school_admin', 'principal'].includes(user.roleKey);
      const selfEmp = await getEmployeeForUser(user.id);

      const deptRows = await db.select().from(departments);
      const empRows = await db
        .select({
          id: employees.id,
          employeeCode: employees.employeeCode,
          fullName: employees.fullName,
          email: employees.email,
          phone: employees.phone,
          departmentId: employees.departmentId,
          departmentName: departments.name,
          designation: employees.designation,
          isTeacher: employees.isTeacher,
          joiningDate: employees.joiningDate,
          status: employees.status,
          leaveBalance: employees.leaveBalance,
        })
        .from(employees)
        .leftJoin(departments, eq(employees.departmentId, departments.id))
        .orderBy(employees.id);

      const allLeaves = await db
        .select({
          id: leaveRequests.id,
          employeeId: leaveRequests.employeeId,
          employeeName: employees.fullName,
          leaveType: leaveRequests.leaveType,
          startDate: leaveRequests.startDate,
          endDate: leaveRequests.endDate,
          daysCount: leaveRequests.daysCount,
          reason: leaveRequests.reason,
          status: leaveRequests.status,
          reviewNotes: leaveRequests.reviewNotes,
          createdAt: leaveRequests.createdAt,
        })
        .from(leaveRequests)
        .leftJoin(employees, eq(leaveRequests.employeeId, employees.id))
        .orderBy(desc(leaveRequests.createdAt));

      const allTasks = await db
        .select({
          id: employeeTasks.id,
          departmentName: departments.name,
          assignedToEmployeeId: employeeTasks.assignedToEmployeeId,
          assignedToName: employees.fullName,
          title: employeeTasks.title,
          description: employeeTasks.description,
          dueDate: employeeTasks.dueDate,
          status: employeeTasks.status,
          createdAt: employeeTasks.createdAt,
        })
        .from(employeeTasks)
        .leftJoin(departments, eq(employeeTasks.departmentId, departments.id))
        .leftJoin(employees, eq(employeeTasks.assignedToEmployeeId, employees.id))
        .orderBy(desc(employeeTasks.createdAt));

      const empAtt = await db
        .select({
          id: employeeAttendance.id,
          employeeId: employeeAttendance.employeeId,
          employeeName: employees.fullName,
          attendanceDate: employeeAttendance.attendanceDate,
          status: employeeAttendance.status,
          checkInTime: employeeAttendance.checkInTime,
          checkOutTime: employeeAttendance.checkOutTime,
        })
        .from(employeeAttendance)
        .leftJoin(employees, eq(employeeAttendance.employeeId, employees.id))
        .orderBy(desc(employeeAttendance.attendanceDate))
        .limit(50);

      res.json({
        selfEmployee: selfEmp,
        departments: deptRows,
        employees: isManager ? empRows : selfEmp ? empRows.filter((e) => e.id === selfEmp.id) : [],
        leaves: isManager ? allLeaves : selfEmp ? allLeaves.filter((l) => l.employeeId === selfEmp.id) : [],
        tasks: isManager ? allTasks : selfEmp ? allTasks.filter((t) => t.assignedToEmployeeId === selfEmp.id) : [],
        attendance: isManager ? empAtt : selfEmp ? empAtt.filter((a) => a.employeeId === selfEmp.id) : [],
      });
    } catch (error) {
      console.error('HR overview error:', error);
      res.status(500).json({ error: 'Failed to load HR portal.' });
    }
  }
);

router.post(
  '/hr/employees',
  requireAuth,
  requireRoles('super_admin', 'school_admin'),
  async (req, res) => {
    try {
      const schema = z.object({
        fullName: z.string().min(2),
        email: z.string().email(),
        phone: z.string().min(7),
        departmentId: z.coerce.number().int().positive(),
        designation: z.string().min(2),
        isTeacher: z.boolean().default(false),
        joiningDate: z.string().min(8),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid employee details.' });
        return;
      }

      const [school] = await db.select().from(schools).limit(1);
      const [{ total }] = await db.select({ total: count() }).from(employees);
      const employeeCode = `RIS-EMP-${String(Number(total) + 301)}`;

      const normalizedEmail = parsed.data.email.toLowerCase().trim();
      const [existingUser] = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, normalizedEmail))
        .limit(1);

      const [created] = await db
        .insert(employees)
        .values({
          schoolId: school.id,
          userId: existingUser?.id ?? null,
          employeeCode,
          ...parsed.data,
          email: normalizedEmail,
        })
        .returning();
      res.status(201).json({ employee: created });
    } catch (error) {
      console.error('Create employee error:', error);
      res.status(500).json({ error: 'Failed to register employee.' });
    }
  }
);

router.post(
  '/hr/attendance/check-in',
  requireAuth,
  requireRoles('super_admin', 'school_admin', 'principal', 'accountant', 'teacher', 'employee'),
  async (req: AuthenticatedRequest, res) => {
  try {
    const emp = await getEmployeeForUser(req.authUser!.id);
    if (!emp) {
      res.status(404).json({ error: 'Employee profile not linked to your account.' });
      return;
    }
    const today = new Date().toISOString().slice(0, 10);
    const nowTime = new Date().toTimeString().slice(0, 5);
    const status = nowTime > '08:45' ? 'late' : 'present';

    const [saved] = await db
      .insert(employeeAttendance)
      .values({
        employeeId: emp.id,
        attendanceDate: today,
        status,
        checkInTime: nowTime,
        markedBy: req.authUser!.id,
      })
      .onConflictDoUpdate({
        target: [employeeAttendance.employeeId, employeeAttendance.attendanceDate],
        set: { checkOutTime: nowTime },
      })
      .returning();

    res.json({ record: saved });
  } catch (error) {
    console.error('Employee check-in error:', error);
    res.status(500).json({ error: 'Failed to record attendance.' });
  }
});

router.post(
  '/hr/leaves',
  requireAuth,
  requireRoles('super_admin', 'school_admin', 'principal', 'accountant', 'teacher', 'employee'),
  async (req: AuthenticatedRequest, res) => {
  try {
    const emp = await getEmployeeForUser(req.authUser!.id);
    if (!emp) {
      res.status(404).json({ error: 'Employee profile not linked to your account.' });
      return;
    }
    const schema = z.object({
      leaveType: z.enum(['casual', 'sick', 'earned']),
      startDate: z.string().min(8),
      endDate: z.string().min(8),
      daysCount: z.coerce.number().int().min(1).max(30),
      reason: z.string().min(4),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid leave application.' });
      return;
    }

    const [created] = await db
      .insert(leaveRequests)
      .values({
        employeeId: emp.id,
        ...parsed.data,
        status: 'pending',
      })
      .returning();

    res.status(201).json({ leave: created });
  } catch (error) {
    console.error('Leave apply error:', error);
    res.status(500).json({ error: 'Failed to submit leave application.' });
  }
});

router.post(
  '/hr/leaves/:id/review',
  requireAuth,
  requireRoles('super_admin', 'school_admin', 'principal'),
  async (req: AuthenticatedRequest, res) => {
    try {
      const id = Number(req.params['id']);
      const { decision, reviewNotes } = z
        .object({ decision: z.enum(['approved', 'rejected']), reviewNotes: z.string().optional() })
        .parse(req.body);

      const updated = await db.transaction(async (tx) => {
        const [lr] = await tx.select().from(leaveRequests).where(eq(leaveRequests.id, id)).limit(1);
        if (!lr || lr.status !== 'pending') throw new Error('Leave request is not pending.');

        const [saved] = await tx
          .update(leaveRequests)
          .set({
            status: decision,
            reviewNotes: reviewNotes?.trim() ?? '',
            reviewedBy: req.authUser!.id,
          })
          .where(eq(leaveRequests.id, id))
          .returning();

        if (decision === 'approved') {
          const [emp] = await tx.select().from(employees).where(eq(employees.id, lr.employeeId)).limit(1);
          if (emp) {
            await tx
              .update(employees)
              .set({ leaveBalance: Math.max(0, emp.leaveBalance - lr.daysCount) })
              .where(eq(employees.id, emp.id));
          }
        }
        return saved;
      });

      res.json({ leave: updated });
    } catch (error: unknown) {
      res.status(400).json({ error: error instanceof Error ? error.message : 'Leave review failed.' });
    }
  }
);

router.post(
  '/hr/tasks',
  requireAuth,
  requireRoles('super_admin', 'school_admin', 'principal'),
  async (req: AuthenticatedRequest, res) => {
    try {
      const schema = z.object({
        departmentId: z.coerce.number().int().positive(),
        assignedToEmployeeId: z.coerce.number().int().positive(),
        title: z.string().min(2),
        description: z.string().min(3),
        dueDate: z.string().min(8),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid task fields.' });
        return;
      }
      const [created] = await db
        .insert(employeeTasks)
        .values({
          ...parsed.data,
          assignedByUserId: req.authUser!.id,
          status: 'pending',
        })
        .returning();
      res.status(201).json({ task: created });
    } catch (error) {
      console.error('Create task error:', error);
      res.status(500).json({ error: 'Failed to assign task.' });
    }
  }
);

router.patch(
  '/hr/tasks/:id/status',
  requireAuth,
  requireRoles('super_admin', 'school_admin', 'principal', 'accountant', 'teacher', 'employee'),
  async (req: AuthenticatedRequest, res) => {
    const id = Number(req.params['id']);
    const parsed = z.object({ status: z.enum(['pending', 'in_progress', 'completed']) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid task status.' });
      return;
    }

    const [task] = await db.select().from(employeeTasks).where(eq(employeeTasks.id, id)).limit(1);
    if (!task) {
      res.status(404).json({ error: 'Task not found.' });
      return;
    }

    const isManager = ['super_admin', 'school_admin', 'principal'].includes(req.authUser!.roleKey);
    if (!isManager) {
      const selfEmp = await getEmployeeForUser(req.authUser!.id);
      if (!selfEmp || selfEmp.id !== task.assignedToEmployeeId) {
        res.status(403).json({ error: 'Forbidden: You can only update tasks assigned to you.' });
        return;
      }
    }

    const [updated] = await db
      .update(employeeTasks)
      .set({ status: parsed.data.status })
      .where(eq(employeeTasks.id, id))
      .returning();
    res.json({ task: updated });
  }
);

// ==================== TRANSPORT MANAGEMENT ====================
router.get(
  '/transport/overview',
  requireAuth,
  requireRoles('super_admin', 'school_admin', 'principal', 'accountant'),
  async (_req, res) => {
    const vehicleRows = await db
      .select({
        id: vehicles.id,
        registrationNumber: vehicles.registrationNumber,
        vehicleType: vehicles.vehicleType,
        capacity: vehicles.capacity,
        driverName: drivers.fullName,
        driverPhone: drivers.phone,
        gpsDeviceSerial: vehicles.gpsDeviceSerial,
        insuranceExpiry: vehicles.insuranceExpiry,
        fitnessExpiry: vehicles.fitnessExpiry,
        status: vehicles.status,
      })
      .from(vehicles)
      .leftJoin(drivers, eq(vehicles.driverId, drivers.id));

    const driverRows = await db.select().from(drivers);
    const routeRows = await db
      .select({
        id: transportRoutes.id,
        name: transportRoutes.name,
        vehicleId: transportRoutes.vehicleId,
        vehicleReg: vehicles.registrationNumber,
        monthlyFeePaise: transportRoutes.monthlyFeePaise,
      })
      .from(transportRoutes)
      .leftJoin(vehicles, eq(transportRoutes.vehicleId, vehicles.id));

    const stopRows = await db.select().from(routeStops).orderBy(routeStops.stopOrder);
    const assignments = await db
      .select({
        id: studentTransportAssignments.id,
        studentId: studentTransportAssignments.studentId,
        studentName: students.fullName,
        admissionNumber: students.admissionNumber,
        routeId: studentTransportAssignments.routeId,
        routeName: transportRoutes.name,
        stopId: studentTransportAssignments.stopId,
        stopName: routeStops.stopName,
        pickupTime: routeStops.pickupTime,
      })
      .from(studentTransportAssignments)
      .leftJoin(students, eq(studentTransportAssignments.studentId, students.id))
      .leftJoin(transportRoutes, eq(studentTransportAssignments.routeId, transportRoutes.id))
      .leftJoin(routeStops, eq(studentTransportAssignments.stopId, routeStops.id));

    const gpsConfigured = Boolean(process.env['GPS_PROVIDER_API_URL'] && process.env['GPS_PROVIDER_API_KEY']);

    res.json({
      vehicles: vehicleRows,
      drivers: driverRows,
      routes: routeRows,
      stops: stopRows,
      assignments,
      gpsIntegration: {
        configured: gpsConfigured,
        status: gpsConfigured ? 'Connected' : 'Hardware/GPS API Not Configured',
      },
    });
  }
);

router.post(
  '/transport/vehicles',
  requireAuth,
  requireRoles('super_admin', 'school_admin'),
  async (req, res) => {
    try {
      const schema = z.object({
        registrationNumber: z.string().min(4).max(30),
        vehicleType: z.string().min(2).default('School Bus'),
        capacity: z.coerce.number().int().min(4).max(100),
        driverId: z.coerce.number().int().positive().optional(),
        gpsDeviceSerial: z.string().optional(),
        insuranceExpiry: z.string().optional(),
        fitnessExpiry: z.string().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid vehicle details.' });
        return;
      }
      const [school] = await db.select().from(schools).limit(1);
      const [created] = await db
        .insert(vehicles)
        .values({
          schoolId: school.id,
          registrationNumber: parsed.data.registrationNumber.trim().toUpperCase(),
          vehicleType: parsed.data.vehicleType.trim(),
          capacity: parsed.data.capacity,
          driverId: parsed.data.driverId ?? null,
          gpsDeviceSerial: parsed.data.gpsDeviceSerial?.trim() ?? '',
          insuranceExpiry: parsed.data.insuranceExpiry ?? '',
          fitnessExpiry: parsed.data.fitnessExpiry ?? '',
          status: 'active',
        })
        .returning();
      res.status(201).json({ vehicle: created });
    } catch (error) {
      console.error('Create vehicle error:', error);
      res.status(400).json({ error: 'Failed to register vehicle (registration may already exist).' });
    }
  }
);

router.post(
  '/transport/routes',
  requireAuth,
  requireRoles('super_admin', 'school_admin'),
  async (req, res) => {
    try {
      const schema = z.object({
        name: z.string().min(2),
        vehicleId: z.coerce.number().int().positive().optional(),
        monthlyFeeRupees: z.coerce.number().positive(),
        stops: z.array(
          z.object({
            stopName: z.string().min(2),
            pickupTime: z.string().min(4),
            dropTime: z.string().min(4),
          })
        ),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid transport route payload.' });
        return;
      }

      const [school] = await db.select().from(schools).limit(1);
      const created = await db.transaction(async (tx) => {
        const [route] = await tx
          .insert(transportRoutes)
          .values({
            schoolId: school.id,
            name: parsed.data.name.trim(),
            vehicleId: parsed.data.vehicleId ?? null,
            monthlyFeePaise: Math.round(parsed.data.monthlyFeeRupees * 100),
          })
          .returning();

        for (let i = 0; i < parsed.data.stops.length; i++) {
          const s = parsed.data.stops[i];
          await tx.insert(routeStops).values({
            routeId: route.id,
            stopName: s.stopName.trim(),
            pickupTime: s.pickupTime,
            dropTime: s.dropTime,
            stopOrder: i + 1,
          });
        }
        return route;
      });
      res.status(201).json({ route: created });
    } catch (error) {
      console.error('Create route error:', error);
      res.status(500).json({ error: 'Failed to create transport route.' });
    }
  }
);

router.post(
  '/transport/assign-student',
  requireAuth,
  requireRoles('super_admin', 'school_admin'),
  async (req, res) => {
    try {
      const schema = z.object({
        studentId: z.coerce.number().int().positive(),
        routeId: z.coerce.number().int().positive(),
        stopId: z.coerce.number().int().positive(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid student route assignment.' });
        return;
      }
      const [saved] = await db
        .insert(studentTransportAssignments)
        .values({ ...parsed.data, status: 'active' })
        .onConflictDoUpdate({
          target: studentTransportAssignments.studentId,
          set: { routeId: parsed.data.routeId, stopId: parsed.data.stopId, status: 'active' },
        })
        .returning();
      res.json({ assignment: saved });
    } catch (error) {
      console.error('Transport assign error:', error);
      res.status(500).json({ error: 'Failed to assign transport route.' });
    }
  }
);

// ==================== DOCUMENT & CERTIFICATE GENERATION ====================
router.get(
  '/documents/overview',
  requireAuth,
  requireRoles('super_admin', 'school_admin', 'principal'),
  async (_req, res) => {
    const templates = await db.select().from(documentTemplates);
    const docs = await db
      .select({
        id: generatedDocuments.id,
        documentNumber: generatedDocuments.documentNumber,
        templateKey: generatedDocuments.templateKey,
        title: generatedDocuments.title,
        studentName: students.fullName,
        admissionNumber: students.admissionNumber,
        status: generatedDocuments.status,
        createdAt: generatedDocuments.createdAt,
      })
      .from(generatedDocuments)
      .leftJoin(students, eq(generatedDocuments.studentId, students.id))
      .orderBy(desc(generatedDocuments.createdAt));
    res.json({ templates, documents: docs });
  }
);

router.post(
  '/documents/generate',
  requireAuth,
  requireRoles('super_admin', 'school_admin', 'principal'),
  async (req: AuthenticatedRequest, res) => {
    try {
      const schema = z.object({
        templateKey: z.string().min(2),
        studentId: z.coerce.number().int().positive(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Select certificate template and student.' });
        return;
      }

      const [tpl] = await db
        .select()
        .from(documentTemplates)
        .where(eq(documentTemplates.templateKey, parsed.data.templateKey))
        .limit(1);
      if (!tpl) {
        res.status(404).json({ error: 'Template not found.' });
        return;
      }

      const [st] = await db
        .select({
          id: students.id,
          fullName: students.fullName,
          admissionNumber: students.admissionNumber,
          dob: students.dob,
          guardianName: students.guardianName,
          className: classes.name,
          sectionName: sections.name,
          ayName: academicYears.name,
        })
        .from(students)
        .leftJoin(classes, eq(students.classId, classes.id))
        .leftJoin(sections, eq(students.sectionId, sections.id))
        .leftJoin(academicYears, eq(students.academicYearId, academicYears.id))
        .where(eq(students.id, parsed.data.studentId))
        .limit(1);
      if (!st) {
        res.status(404).json({ error: 'Student not found.' });
        return;
      }

      const [school] = await db.select().from(schools).limit(1);
      const rendered = tpl.bodyTemplate
        .replace(/\{\{student_name\}\}/g, st.fullName)
        .replace(/\{\{admission_number\}\}/g, st.admissionNumber)
        .replace(/\{\{guardian_name\}\}/g, st.guardianName)
        .replace(/\{\{class_section\}\}/g, `${st.className} - ${st.sectionName}`)
        .replace(/\{\{school_name\}\}/g, school.name)
        .replace(/\{\{academic_year\}\}/g, st.ayName || '2026-2027')
        .replace(/\{\{dob\}\}/g, st.dob);

      const docNo = `RIS-DOC-${new Date().getFullYear()}-${Math.floor(10000 + Math.random() * 89999)}`;
      const [created] = await db
        .insert(generatedDocuments)
        .values({
          documentNumber: docNo,
          templateKey: tpl.templateKey,
          studentId: st.id,
          title: tpl.name,
          renderedContent: rendered,
          status: 'approved',
          issuedBy: req.authUser!.id,
        })
        .returning();

      await writeAuditLog({
        actorUserId: req.authUser!.id,
        actorEmail: req.authUser!.email,
        actorRole: req.authUser!.roleKey,
        action: 'CERTIFICATE_GENERATED',
        entityType: 'generated_document',
        entityId: created.id,
        details: { documentNumber: docNo, templateKey: tpl.templateKey, studentId: st.id },
      });

      res.status(201).json({ document: created });
    } catch (error) {
      console.error('Generate document error:', error);
      res.status(500).json({ error: 'Failed to generate certificate.' });
    }
  }
);

router.get('/documents/:id/pdf', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const id = Number(req.params['id']);
    const [docRow] = await db.select().from(generatedDocuments).where(eq(generatedDocuments.id, id)).limit(1);
    if (!docRow) {
      res.status(404).json({ error: 'Document not found.' });
      return;
    }

    const user = req.authUser!;
    if (!['super_admin', 'school_admin', 'principal'].includes(user.roleKey)) {
      if (user.roleKey === 'parent' && docRow.studentId) {
        const allowed = await getAuthorizedStudentIdsForParent(user.id);
        if (!allowed.includes(docRow.studentId)) {
          res.status(403).json({ error: 'Access denied to this certificate.' });
          return;
        }
      } else if (user.roleKey === 'student' && docRow.studentId) {
        const self = await getStudentForUser(user.id);
        if (!self || self.id !== docRow.studentId) {
          res.status(403).json({ error: 'Access denied to this certificate.' });
          return;
        }
      } else {
        res.status(403).json({ error: 'Access denied to this certificate.' });
        return;
      }
    }

    const [school] = await db.select().from(schools).limit(1);
    const pdfBuf = await generateCertificatePdf({
      schoolName: school.name,
      schoolAddress: school.address,
      documentNumber: docRow.documentNumber,
      title: docRow.title,
      bodyText: docRow.renderedContent,
      issuedDate: new Date(docRow.createdAt).toISOString().slice(0, 10),
      principalName: school.principalName,
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${docRow.documentNumber}.pdf"`);
    res.send(pdfBuf);
  } catch (error) {
    console.error('Certificate PDF error:', error);
    res.status(500).json({ error: 'Failed to generate PDF.' });
  }
});

// ==================== ANALYTICS & NOTIFICATION ADAPTERS ====================
router.get(
  '/analytics',
  requireAuth,
  requireRoles('super_admin', 'school_admin', 'principal', 'accountant'),
  async (_req, res) => {
    const studentRows = await db
      .select({
        id: students.id,
        status: students.status,
        className: classes.name,
      })
      .from(students)
      .leftJoin(classes, eq(students.classId, classes.id));

    const attRows = await db.select().from(attendanceRecords);
    const feeRows = await db.select().from(studentFeeAssignments);
    const paymentRows = await db.select().from(payments);
    const empRows = await db.select().from(employees);
    const taskRows = await db.select().from(employeeTasks);

    const byClass: Record<string, number> = {};
    for (const s of studentRows.filter((x) => x.status === 'active')) {
      const cname = s.className || 'Unassigned';
      byClass[cname] = (byClass[cname] || 0) + 1;
    }

    const attStats = { present: 0, late: 0, absent: 0, excused: 0 };
    for (const a of attRows) {
      if (a.status in attStats) {
        attStats[a.status as keyof typeof attStats] += 1;
      }
    }

    res.json({
      studentStrength: {
        active: studentRows.filter((s) => s.status === 'active').length,
        transferred: studentRows.filter((s) => s.status === 'transferred').length,
        withdrawn: studentRows.filter((s) => s.status === 'withdrawn').length,
        byClass: Object.entries(byClass).map(([className, count]) => ({ className, count })),
      },
      attendanceBreakdown: Object.entries(attStats).map(([status, count]) => ({ status, count })),
      financialSummary: calculateFeeSummary(feeRows),
      settledPaymentsCount: paymentRows.filter((p) => p.status === 'settled').length,
      hrSummary: {
        totalEmployees: empRows.length,
        teachers: empRows.filter((e) => e.isTeacher).length,
        tasksCompleted: taskRows.filter((t) => t.status === 'completed').length,
        tasksPending: taskRows.filter((t) => t.status !== 'completed').length,
      },
    });
  }
);

router.get(
  '/channels',
  requireAuth,
  requireRoles('super_admin', 'school_admin'),
  async (_req, res) => {
    res.json({
      channels: [
        {
          id: 'in_app',
          name: 'In-App Notification Center',
          configured: true,
          status: 'Active',
        },
        {
          id: 'email',
          name: 'Email (SMTP)',
          configured: Boolean(process.env['SMTP_HOST'] && process.env['SMTP_USER']),
          status: process.env['SMTP_HOST'] ? 'Configured' : 'Not Configured (Set SMTP_HOST, SMTP_USER, SMTP_PASS)',
        },
        {
          id: 'sms',
          name: 'SMS Gateway',
          configured: Boolean(process.env['SMS_PROVIDER_URL'] && process.env['SMS_PROVIDER_KEY']),
          status: process.env['SMS_PROVIDER_KEY'] ? 'Configured' : 'Not Configured (Set SMS_PROVIDER_URL, SMS_PROVIDER_KEY)',
        },
        {
          id: 'whatsapp',
          name: 'WhatsApp Business API',
          configured: Boolean(process.env['WHATSAPP_API_URL'] && process.env['WHATSAPP_ACCESS_TOKEN']),
          status: process.env['WHATSAPP_ACCESS_TOKEN']
            ? 'Configured'
            : 'Not Configured (Set WHATSAPP_API_URL, WHATSAPP_ACCESS_TOKEN)',
        },
        {
          id: 'supabase_auth',
          name: 'Supabase Auth (JWKS + Service Role)',
          configured: Boolean(
            process.env['SUPABASE_URL'] &&
              process.env['SUPABASE_PUBLISHABLE_KEY'] &&
              process.env['SUPABASE_SECRET_KEY'] &&
              process.env['SUPABASE_JWKS_URL']
          ),
          status: process.env['SUPABASE_URL'] && process.env['SUPABASE_JWKS_URL']
            ? 'Configured'
            : 'Not Configured (Set SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, SUPABASE_SECRET_KEY, SUPABASE_JWKS_URL)',
        },
      ],
    });
  }
);

export default router;
