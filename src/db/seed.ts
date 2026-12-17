import { count, eq } from 'drizzle-orm';
import { db } from './index.ts';
import {
  academicYears,
  admissions,
  admissionEnquiries,
  announcements,
  attendanceRecords,
  classes,
  classSubjects,
  departments,
  documentTemplates,
  employees,
  events,
  examinations,
  examinationSchedules,
  feeComponents,
  feeStructures,
  feeStructureItems,
  financialLedger,
  galleryItems,
  homework,
  installments,
  leaveRequests,
  marks,
  notifications,
  parents,
  parentStudents,
  paymentAllocations,
  payments,
  paymentSubmissions,
  periods,
  receipts,
  rfidCardHistory,
  rfidCards,
  rfidDevices,
  roles,
  rooms,
  routeStops,
  schools,
  sections,
  studentFeeAssignments,
  studentTransportAssignments,
  students,
  studyMaterials,
  subjects,
  teacherClassAssignments,
  timetables,
  transportRoutes,
  users,
  vehicles,
  drivers,
  employeeTasks,
  websiteContents,
} from './schema.ts';
import { DEFAULT_ROLE_PERMISSIONS, ROLE_LABELS, type RoleKey } from '../server/rbac.ts';
import { hashApiKey, hashPassword } from '../server/security.ts';

let seedPromise: Promise<void> | null = null;

export async function ensureSeeded(): Promise<void> {
  if (seedPromise) return seedPromise;
  seedPromise = runSeed().catch((err) => {
    seedPromise = null;
    throw err;
  });
  return seedPromise;
}

async function runSeed(): Promise<void> {
  const existing = await db.select({ total: count() }).from(schools);
  if (Number(existing[0]?.total ?? 0) > 0) {
    return;
  }

  const isDemoSeedEnabled = process.env['ENABLE_DEV_DEMO_SEED'] !== 'false';

  await db.transaction(async (tx) => {
    // 1. School (configurable branding & details - no invented official affiliations/addresses)
    const [school] = await tx
      .insert(schools)
      .values({
        code: 'RIS-MAIN',
        name: 'Royal International School',
        tagline: 'Academic Rigor, Character & Future-Ready Learning',
        address: 'Configurable Campus Address (Update in Admin > School Settings)',
        city: 'Campus City',
        phone: '+91-0000-000000 (Configure in Admin Settings)',
        email: 'admissions@royalinternational.edu.example',
        affiliationText: 'Affiliation details configurable in School Settings',
        principalName: 'Dr. Arthur Pendelton',
        principalMessage:
          'At Royal International School, we unite disciplined scholarship, ethical leadership, and connected campus infrastructure so every learner thrives with clarity and purpose.',
        visionText:
          'To nurture intellectually curious, compassionate, and resilient global citizens equipped with strong academic foundations and moral integrity.',
        missionText:
          'Deliver structured inquiry-led education supported by transparent family partnerships, modern laboratories, and accountable school governance.',
        aboutText:
          'Royal International School operates an integrated K-12 campus combining academic excellence, science and robotics laboratories, performing arts, athletics, and a unified digital campus infrastructure.',
        mapLat: '28.6139',
        mapLng: '77.2090',
        upiId: 'royalschool.fees@upi',
        upiPaymentLink: 'upi://pay?pa=royalschool.fees@upi&pn=Royal%20International%20School&cu=INR',
        lateArrivalCutoff: '08:30',
        demoMode: isDemoSeedEnabled,
      })
      .returning();

    // 2. 8 System Roles
    const roleKeys = Object.keys(DEFAULT_ROLE_PERMISSIONS) as RoleKey[];
    for (const rk of roleKeys) {
      await tx
        .insert(roles)
        .values({
          key: rk,
          name: ROLE_LABELS[rk],
          description: `${ROLE_LABELS[rk]} portal access and permissions`,
          permissionsJson: DEFAULT_ROLE_PERMISSIONS[rk],
          isSystem: true,
        })
        .onConflictDoNothing();
    }

    // 3. Academic Year
    const [ay] = await tx
      .insert(academicYears)
      .values({
        schoolId: school.id,
        name: '2026-2027',
        startDate: '2026-04-01',
        endDate: '2027-03-31',
        isCurrent: true,
      })
      .returning();

    // 4. Classes & Sections
    const classSpecs = [
      { name: 'Grade 1', order: 1, level: 'Primary' },
      { name: 'Grade 2', order: 2, level: 'Primary' },
      { name: 'Grade 3', order: 3, level: 'Primary' },
      { name: 'Grade 4', order: 4, level: 'Primary' },
      { name: 'Grade 5', order: 5, level: 'Primary' },
      { name: 'Grade 6', order: 6, level: 'Middle' },
      { name: 'Grade 7', order: 7, level: 'Middle' },
      { name: 'Grade 8', order: 8, level: 'Middle' },
      { name: 'Grade 9', order: 9, level: 'Senior' },
      { name: 'Grade 10', order: 10, level: 'Senior' },
    ];

    const createdClasses: Array<typeof classes.$inferSelect> = [];
    const createdSections: Array<typeof sections.$inferSelect> = [];

    for (const c of classSpecs) {
      const [cls] = await tx
        .insert(classes)
        .values({
          schoolId: school.id,
          name: c.name,
          numericOrder: c.order,
          programLevel: c.level,
        })
        .returning();
      createdClasses.push(cls);

      for (const secName of ['A', 'B']) {
        const [sec] = await tx
          .insert(sections)
          .values({
            schoolId: school.id,
            classId: cls.id,
            name: secName,
            capacity: 36,
          })
          .returning();
        createdSections.push(sec);
      }
    }

    // 5. Subjects
    const subjectList = [
      { code: 'ENG', name: 'English Literature & Composition', dept: 'Humanities', periods: 5 },
      { code: 'MAT', name: 'Mathematics', dept: 'Mathematics', periods: 6 },
      { code: 'SCI', name: 'Integrated Science', dept: 'Sciences', periods: 5 },
      { code: 'SST', name: 'Social Studies & Civics', dept: 'Humanities', periods: 4 },
      { code: 'CSC', name: 'Computer Science & Robotics', dept: 'Technology', periods: 4 },
    ];

    const createdSubjects: Array<typeof subjects.$inferSelect> = [];
    for (const s of subjectList) {
      const [sub] = await tx
        .insert(subjects)
        .values({
          schoolId: school.id,
          code: s.code,
          name: s.name,
          departmentName: s.dept,
          periodsPerWeek: s.periods,
        })
        .returning();
      createdSubjects.push(sub);

      for (const cls of createdClasses) {
        await tx.insert(classSubjects).values({
          classId: cls.id,
          subjectId: sub.id,
          periodsPerWeek: s.periods,
        });
      }
    }

    // 6. Departments
    const deptNames = ['Academics', 'Administration', 'Finance & Accounts', 'Transport & Fleet', 'IT & Facilities'];
    const createdDepts: Array<typeof departments.$inferSelect> = [];
    for (const dName of deptNames) {
      const [dept] = await tx
        .insert(departments)
        .values({ schoolId: school.id, name: dName, headName: `${dName} Lead` })
        .returning();
      createdDepts.push(dept);
    }

    if (!isDemoSeedEnabled) {
      return;
    }

    // 7. Users for all 8 Roles (Fictional development/demo accounts with real scrypt hashes)
    const demoPassHash = hashPassword('RoyalDemo#2026');
    const demoAccounts: Array<{ email: string; fullName: string; roleKey: RoleKey; phone: string }> = [
      { email: 'nakshit4@gmail.com', fullName: 'Platform Super Admin', roleKey: 'super_admin', phone: '+91-90000-00001' },
      { email: 'superadmin@royalschool.demo', fullName: 'Alistair Vance', roleKey: 'super_admin', phone: '+91-90000-00002' },
      { email: 'admin@royalschool.demo', fullName: 'Meera Krishnan', roleKey: 'school_admin', phone: '+91-90000-00003' },
      { email: 'principal@royalschool.demo', fullName: 'Dr. Arthur Pendelton', roleKey: 'principal', phone: '+91-90000-00004' },
      { email: 'accountant@royalschool.demo', fullName: 'Rajeshwari Iyer', roleKey: 'accountant', phone: '+91-90000-00005' },
      { email: 'teacher@royalschool.demo', fullName: 'Prof. Elena Rostova', roleKey: 'teacher', phone: '+91-90000-00006' },
      { email: 'parent@royalschool.demo', fullName: 'Vikramaditya Nair', roleKey: 'parent', phone: '+91-90000-00007' },
      { email: 'student@royalschool.demo', fullName: 'Aarav Nair', roleKey: 'student', phone: '+91-90000-00008' },
      { email: 'employee@royalschool.demo', fullName: 'Suresh Kulkarni', roleKey: 'employee', phone: '+91-90000-00009' },
    ];

    const userMap: Record<string, typeof users.$inferSelect> = {};
    for (const acc of demoAccounts) {
      const [u] = await tx
        .insert(users)
        .values({
          schoolId: school.id,
          email: acc.email,
          passwordHash: acc.email === 'nakshit4@gmail.com' ? null : demoPassHash,
          fullName: acc.fullName,
          phone: acc.phone,
          roleKey: acc.roleKey,
          isActive: true,
        })
        .returning();
      userMap[acc.email] = u;
    }

    // Extra teacher user for timetable diversity
    const [teacher2User] = await tx
      .insert(users)
      .values({
        schoolId: school.id,
        email: 'teacher2@royalschool.demo',
        passwordHash: demoPassHash,
        fullName: 'Dr. Siddharth Menon',
        phone: '+91-90000-00010',
        roleKey: 'teacher',
        isActive: true,
      })
      .returning();

    // 8. Employees & Teachers
    const [empTeacher1] = await tx
      .insert(employees)
      .values({
        schoolId: school.id,
        userId: userMap['teacher@royalschool.demo'].id,
        employeeCode: 'RIS-EMP-101',
        fullName: 'Prof. Elena Rostova',
        email: 'teacher@royalschool.demo',
        phone: '+91-90000-00006',
        departmentId: createdDepts[0].id,
        designation: 'Senior Mathematics Faculty',
        isTeacher: true,
        joiningDate: '2022-06-15',
        leaveBalance: 16,
      })
      .returning();

    const [empTeacher2] = await tx
      .insert(employees)
      .values({
        schoolId: school.id,
        userId: teacher2User.id,
        employeeCode: 'RIS-EMP-102',
        fullName: 'Dr. Siddharth Menon',
        email: 'teacher2@royalschool.demo',
        phone: '+91-90000-00010',
        departmentId: createdDepts[0].id,
        designation: 'Lead Science & Robotics Faculty',
        isTeacher: true,
        joiningDate: '2021-04-01',
        leaveBalance: 18,
      })
      .returning();

    const [empStaff] = await tx
      .insert(employees)
      .values({
        schoolId: school.id,
        userId: userMap['employee@royalschool.demo'].id,
        employeeCode: 'RIS-EMP-201',
        fullName: 'Suresh Kulkarni',
        email: 'employee@royalschool.demo',
        phone: '+91-90000-00009',
        departmentId: createdDepts[4].id,
        designation: 'Campus Facilities & IT Coordinator',
        isTeacher: false,
        joiningDate: '2023-01-10',
        leaveBalance: 14,
      })
      .returning();

    const [empAcc] = await tx
      .insert(employees)
      .values({
        schoolId: school.id,
        userId: userMap['accountant@royalschool.demo'].id,
        employeeCode: 'RIS-EMP-301',
        fullName: 'Rajeshwari Iyer',
        email: 'accountant@royalschool.demo',
        phone: '+91-90000-00005',
        departmentId: createdDepts[2].id,
        designation: 'Chief School Accountant',
        isTeacher: false,
        joiningDate: '2020-03-15',
        leaveBalance: 20,
      })
      .returning();

    // Assign teacher1 and teacher2 to Grade 8-A and Grade 9-A
    const grade8 = createdClasses[7];
    const grade9 = createdClasses[8];
    const grade5 = createdClasses[4];
    const grade8A = createdSections.find((s) => s.classId === grade8.id && s.name === 'A')!;
    const grade8B = createdSections.find((s) => s.classId === grade8.id && s.name === 'B')!;
    const grade9A = createdSections.find((s) => s.classId === grade9.id && s.name === 'A')!;
    const grade5A = createdSections.find((s) => s.classId === grade5.id && s.name === 'A')!;

    await tx.insert(teacherClassAssignments).values([
      {
        academicYearId: ay.id,
        employeeId: empTeacher1.id,
        classId: grade8.id,
        sectionId: grade8A.id,
        subjectId: createdSubjects[1].id, // Math
        isClassTeacher: true,
      },
      {
        academicYearId: ay.id,
        employeeId: empTeacher1.id,
        classId: grade8.id,
        sectionId: grade8A.id,
        subjectId: createdSubjects[0].id, // English
        isClassTeacher: false,
      },
      {
        academicYearId: ay.id,
        employeeId: empTeacher1.id,
        classId: grade9.id,
        sectionId: grade9A.id,
        subjectId: createdSubjects[1].id,
        isClassTeacher: false,
      },
      {
        academicYearId: ay.id,
        employeeId: empTeacher2.id,
        classId: grade8.id,
        sectionId: grade8A.id,
        subjectId: createdSubjects[2].id, // Science
        isClassTeacher: false,
      },
      {
        academicYearId: ay.id,
        employeeId: empTeacher2.id,
        classId: grade8.id,
        sectionId: grade8A.id,
        subjectId: createdSubjects[4].id, // CS
        isClassTeacher: false,
      },
      {
        academicYearId: ay.id,
        employeeId: empTeacher2.id,
        classId: grade5.id,
        sectionId: grade5A.id,
        subjectId: createdSubjects[2].id,
        isClassTeacher: true,
      },
    ]);

    // 9. Parents & Fictional Students (Multi-child linking for Parent Portal!)
    const [parent1] = await tx
      .insert(parents)
      .values({
        schoolId: school.id,
        userId: userMap['parent@royalschool.demo'].id,
        fullName: 'Vikramaditya Nair',
        email: 'parent@royalschool.demo',
        phone: '+91-90000-00007',
        occupation: 'Civil Engineer',
        address: 'Sector 14 Residential Enclave',
      })
      .returning();

    const [parent2] = await tx
      .insert(parents)
      .values({
        schoolId: school.id,
        fullName: 'Ananya Deshmukh',
        email: 'ananya.parent@royalschool.demo',
        phone: '+91-90000-00012',
        occupation: 'Architect',
        address: 'Cedar Park Avenue',
      })
      .returning();

    const [student1] = await tx
      .insert(students)
      .values({
        schoolId: school.id,
        userId: userMap['student@royalschool.demo'].id,
        admissionNumber: 'RIS-2026-0001',
        fullName: 'Aarav Nair',
        dob: '2013-05-14',
        gender: 'Male',
        classId: grade8.id,
        sectionId: grade8A.id,
        academicYearId: ay.id,
        guardianName: 'Vikramaditya Nair',
        guardianPhone: '+91-90000-00007',
        guardianEmail: 'parent@royalschool.demo',
        emergencyContact: '+91-90000-99001',
        previousSchool: 'St. Xavier Junior Academy',
        address: 'Sector 14 Residential Enclave',
        status: 'active',
      })
      .returning();

    const [student2] = await tx
      .insert(students)
      .values({
        schoolId: school.id,
        admissionNumber: 'RIS-2026-0002',
        fullName: 'Diya Nair',
        dob: '2016-09-22',
        gender: 'Female',
        classId: grade5.id,
        sectionId: grade5A.id,
        academicYearId: ay.id,
        guardianName: 'Vikramaditya Nair',
        guardianPhone: '+91-90000-00007',
        guardianEmail: 'parent@royalschool.demo',
        emergencyContact: '+91-90000-99001',
        address: 'Sector 14 Residential Enclave',
        status: 'active',
      })
      .returning();

    const [student3] = await tx
      .insert(students)
      .values({
        schoolId: school.id,
        admissionNumber: 'RIS-2026-0003',
        fullName: 'Kabir Deshmukh',
        dob: '2013-11-03',
        gender: 'Male',
        classId: grade8.id,
        sectionId: grade8A.id,
        academicYearId: ay.id,
        guardianName: 'Ananya Deshmukh',
        guardianPhone: '+91-90000-00012',
        guardianEmail: 'ananya.parent@royalschool.demo',
        emergencyContact: '+91-90000-99002',
        address: 'Cedar Park Avenue',
        status: 'active',
      })
      .returning();

    const [student4] = await tx
      .insert(students)
      .values({
        schoolId: school.id,
        admissionNumber: 'RIS-2026-0004',
        fullName: 'Riya Sharma',
        dob: '2012-03-18',
        gender: 'Female',
        classId: grade9.id,
        sectionId: grade9A.id,
        academicYearId: ay.id,
        guardianName: 'Prakash Sharma',
        guardianPhone: '+91-90000-00015',
        guardianEmail: 'prakash.s@royalschool.demo',
        emergencyContact: '+91-90000-99003',
        address: 'Maple Crest Apartments',
        status: 'active',
      })
      .returning();

    await tx.insert(parentStudents).values([
      { parentId: parent1.id, studentId: student1.id, relationship: 'Father', isPrimary: true },
      { parentId: parent1.id, studentId: student2.id, relationship: 'Father', isPrimary: true },
      { parentId: parent2.id, studentId: student3.id, relationship: 'Mother', isPrimary: true },
    ]);

    // 10. Admissions & Enquiries
    await tx.insert(admissionEnquiries).values([
      {
        schoolId: school.id,
        studentName: 'Ishaan Verma',
        parentName: 'Neha Verma',
        email: 'neha.verma@example.com',
        phone: '+91-98111-22334',
        targetClass: 'Grade 6',
        message: 'Interested in robotics lab and bus transport from East Avenue.',
        status: 'new',
      },
    ]);

    await tx.insert(admissions).values([
      {
        schoolId: school.id,
        applicationNumber: 'APP-2026-001',
        studentName: 'Zoya Merchant',
        dob: '2015-07-11',
        gender: 'Female',
        targetClassId: createdClasses[5].id,
        academicYearId: ay.id,
        parentName: 'Farhan Merchant',
        parentEmail: 'farhan.m@example.com',
        parentPhone: '+91-98222-33445',
        previousSchool: 'Horizon Primary School',
        address: 'Oakwood Residency',
        documentsJson: [{ name: 'Birth Certificate.pdf', path: 'verified_on_intake', verified: true }],
        status: 'verified',
      },
    ]);

    // 11. Fee Components, Structures & Student Assignments (Integer Paise: ₹1,000 = 100000 paise)
    const feeCompSpecs = [
      { code: 'TUI', name: 'Tuition Fee', amount: 100000, freq: 'monthly' },
      { code: 'TRN', name: 'Transport Fee', amount: 50000, freq: 'monthly' },
      { code: 'ANN', name: 'Annual Fee', amount: 60000, freq: 'annual' },
      { code: 'SMT', name: 'Smart Class Fee', amount: 20000, freq: 'monthly' },
      { code: 'EXM', name: 'Examination Fee', amount: 30000, freq: 'half_yearly' },
    ];
    const createdComps: Array<typeof feeComponents.$inferSelect> = [];
    for (const fc of feeCompSpecs) {
      const [comp] = await tx
        .insert(feeComponents)
        .values({
          schoolId: school.id,
          code: fc.code,
          name: fc.name,
          defaultAmountPaise: fc.amount,
          frequency: fc.freq,
          isActive: true,
        })
        .returning();
      createdComps.push(comp);
    }

    const [fsGrade8] = await tx
      .insert(feeStructures)
      .values({
        schoolId: school.id,
        academicYearId: ay.id,
        classId: grade8.id,
        name: 'Standard Academic & Facility Structure (2026-2027)',
        isActive: true,
      })
      .returning();

    for (const comp of createdComps.slice(0, 4)) {
      await tx.insert(feeStructureItems).values({
        feeStructureId: fsGrade8.id,
        feeComponentId: comp.id,
        amountPaise: comp.defaultAmountPaise,
        dueDate: '2026-12-31',
      });
    }

    // Assign fees to students
    const assignForStudent = async (stId: number, siblingDiscount = false) => {
      const [a1] = await tx
        .insert(studentFeeAssignments)
        .values({
          studentId: stId,
          academicYearId: ay.id,
          feeComponentId: createdComps[0].id,
          title: 'Tuition Fee — Term II',
          dueDate: '2026-12-31',
          amountPaise: 100000,
          discountPaise: siblingDiscount ? 10000 : 0,
          discountReason: siblingDiscount ? 'Sibling Concession (10%)' : '',
          paidPaise: 0,
          status: 'pending',
        })
        .returning();

      const [a2] = await tx
        .insert(studentFeeAssignments)
        .values({
          studentId: stId,
          academicYearId: ay.id,
          feeComponentId: createdComps[1].id,
          title: 'Transport Fee — December',
          dueDate: '2026-12-20',
          amountPaise: 50000,
          paidPaise: 0,
          status: 'pending',
        })
        .returning();

      const [a3] = await tx
        .insert(studentFeeAssignments)
        .values({
          studentId: stId,
          academicYearId: ay.id,
          feeComponentId: createdComps[2].id,
          title: 'Annual Development Fee',
          dueDate: '2026-11-30',
          amountPaise: 60000,
          paidPaise: 60000,
          status: 'paid',
        })
        .returning();

      const [a4] = await tx
        .insert(studentFeeAssignments)
        .values({
          studentId: stId,
          academicYearId: ay.id,
          feeComponentId: createdComps[3].id,
          title: 'Smart Class & Robotics Lab Fee',
          dueDate: '2026-12-31',
          amountPaise: 20000,
          paidPaise: 0,
          status: 'pending',
        })
        .returning();

      return [a1, a2, a3, a4];
    };

    const s1Fees = await assignForStudent(student1.id, false);
    await assignForStudent(student2.id, true);
    await assignForStudent(student3.id, false);
    await assignForStudent(student4.id, false);

    // Installment schedule for Student 1
    await tx.insert(installments).values([
      {
        studentId: student1.id,
        academicYearId: ay.id,
        label: 'Installment 1 (Annual & Setup)',
        dueDate: '2026-11-30',
        amountPaise: 60000,
        paidPaise: 60000,
        status: 'paid',
      },
      {
        studentId: student1.id,
        academicYearId: ay.id,
        label: 'Installment 2 (Term II Tuition + Smart Class + Transport)',
        dueDate: '2026-12-31',
        amountPaise: 170000,
        paidPaise: 0,
        status: 'pending',
      },
    ]);

    // One settled payment + receipt for Student 1 (Annual Fee ₹600)
    const [settledPay] = await tx
      .insert(payments)
      .values({
        studentId: student1.id,
        academicYearId: ay.id,
        amountPaise: 60000,
        paymentMethod: 'upi_online',
        transactionReference: 'UTR631100994421',
        clearanceStatus: 'cleared',
        status: 'settled',
        paymentDate: '2026-11-20',
        verifiedBy: userMap['accountant@royalschool.demo'].id,
      })
      .returning();

    await tx.insert(paymentAllocations).values({
      paymentId: settledPay.id,
      studentFeeAssignmentId: s1Fees[2].id,
      amountPaise: 60000,
    });

    await tx.insert(financialLedger).values({
      studentId: student1.id,
      paymentId: settledPay.id,
      entryType: 'credit_payment',
      amountPaise: 60000,
      description: 'Verified UPI payment UTR631100994421',
      actorUserId: userMap['accountant@royalschool.demo'].id,
    });

    await tx.insert(receipts).values({
      receiptNumber: 'RIS-RCPT-2026-00001',
      paymentId: settledPay.id,
      studentId: student1.id,
      previousBalancePaise: 230000,
      amountPaidPaise: 60000,
      remainingBalancePaise: 170000,
      snapshotJson: {
        schoolName: school.name,
        schoolAddress: school.address,
        schoolPhone: school.phone,
        studentName: student1.fullName,
        admissionNumber: student1.admissionNumber,
        guardianName: student1.guardianName,
        guardianPhone: student1.guardianPhone,
        paymentMethod: 'UPI Online Verification',
        transactionReference: 'UTR631100994421',
        paymentDate: '2026-11-20',
        verifiedBy: 'accountant@royalschool.demo',
        breakdown: [{ title: 'Annual Development Fee', allocatedPaise: 60000 }],
      },
      status: 'issued',
    });

    // One pending UPI verification submission from Parent 1 for Student 2
    await tx.insert(paymentSubmissions).values({
      studentId: student2.id,
      parentUserId: userMap['parent@royalschool.demo'].id,
      amountPaise: 90000,
      upiReference: 'UTR634998812205',
      paymentDate: '2026-12-15',
      screenshotPath: 'demo_upi_receipt_placeholder',
      notes: 'Paid Term II Tuition Fee after 10% sibling discount',
      allocationJson: [],
      status: 'pending_verification',
    });

    // 12. 2 Custom RFID Reader/Writer Devices & Cards
    const dev1Key = 'ris_dev_gate1_demo_key_2026';
    const dev2Key = 'ris_dev_gate2_demo_key_2026';
    const [dev1] = await tx
      .insert(rfidDevices)
      .values({
        schoolId: school.id,
        deviceCode: 'RIS-GATE-01',
        name: 'Main Gate Entry Reader',
        location: 'North Academic Gate',
        directionMode: 'entry',
        apiKeyHash: hashApiKey(dev1Key),
        apiKeyPrefix: dev1Key.slice(0, 14),
        firmwareVersion: '1.2.0',
        status: 'active',
        lastHeartbeatAt: new Date(),
      })
      .returning();

    await tx.insert(rfidDevices).values({
      schoolId: school.id,
      deviceCode: 'RIS-GATE-02',
      name: 'Library & Exit Reader',
      location: 'South Bus & Exit Wing',
      directionMode: 'exit',
      apiKeyHash: hashApiKey(dev2Key),
      apiKeyPrefix: dev2Key.slice(0, 14),
      firmwareVersion: '1.2.0',
      status: 'active',
      lastHeartbeatAt: new Date(),
    });

    const cardPairs = [
      { uid: 'E2003412011801', student: student1 },
      { uid: 'E2003412011802', student: student2 },
      { uid: 'E2003412011803', student: student3 },
      { uid: 'E2003412011804', student: student4 },
    ];
    for (const cp of cardPairs) {
      const [card] = await tx
        .insert(rfidCards)
        .values({
          schoolId: school.id,
          cardUid: cp.uid,
          studentId: cp.student.id,
          status: 'active',
          assignedAt: new Date(),
          notes: 'Initial enrollment card',
        })
        .returning();
      await tx.insert(rfidCardHistory).values({
        cardId: card.id,
        studentId: cp.student.id,
        action: 'assigned',
        reason: 'Initial student enrollment',
        actorUserId: userMap['admin@royalschool.demo'].id,
      });
    }

    // Today's attendance sample
    const todayIso = new Date().toISOString().slice(0, 10);
    await tx.insert(attendanceRecords).values([
      {
        studentId: student1.id,
        classId: student1.classId,
        sectionId: student1.sectionId,
        attendanceDate: todayIso,
        status: 'present',
        source: 'rfid',
        entryTime: '08:12',
      },
      {
        studentId: student2.id,
        classId: student2.classId,
        sectionId: student2.sectionId,
        attendanceDate: todayIso,
        status: 'present',
        source: 'rfid',
        entryTime: '08:14',
      },
      {
        studentId: student3.id,
        classId: student3.classId,
        sectionId: student3.sectionId,
        attendanceDate: todayIso,
        status: 'late',
        source: 'rfid',
        entryTime: '08:42',
      },
    ]);

    // 13. Rooms, Periods & Timetable
    const [r101] = await tx.insert(rooms).values({ schoolId: school.id, name: 'Room 101', roomType: 'classroom', capacity: 40 }).returning();
    const [r102] = await tx.insert(rooms).values({ schoolId: school.id, name: 'Room 102', roomType: 'classroom', capacity: 40 }).returning();
    const [rLab] = await tx.insert(rooms).values({ schoolId: school.id, name: 'Robotics & Science Lab', roomType: 'lab', capacity: 36 }).returning();

    const periodSpecs = [
      { num: 1, label: 'Period 1', start: '08:30', end: '09:15', brk: false },
      { num: 2, label: 'Period 2', start: '09:15', end: '10:00', brk: false },
      { num: 3, label: 'Morning Break', start: '10:00', end: '10:20', brk: true },
      { num: 4, label: 'Period 3', start: '10:20', end: '11:05', brk: false },
      { num: 5, label: 'Period 4', start: '11:05', end: '11:50', brk: false },
      { num: 6, label: 'Period 5', start: '11:50', end: '12:35', brk: false },
    ];
    const createdPeriods: Array<typeof periods.$inferSelect> = [];
    for (const ps of periodSpecs) {
      const [p] = await tx
        .insert(periods)
        .values({
          schoolId: school.id,
          periodNumber: ps.num,
          label: ps.label,
          startTime: ps.start,
          endTime: ps.end,
          isBreak: ps.brk,
        })
        .returning();
      createdPeriods.push(p);
    }

    await tx.insert(timetables).values([
      {
        academicYearId: ay.id,
        classId: grade8.id,
        sectionId: grade8A.id,
        dayOfWeek: 'Mon',
        periodId: createdPeriods[0].id,
        subjectId: createdSubjects[1].id,
        teacherEmployeeId: empTeacher1.id,
        roomId: r101.id,
      },
      {
        academicYearId: ay.id,
        classId: grade8.id,
        sectionId: grade8A.id,
        dayOfWeek: 'Mon',
        periodId: createdPeriods[1].id,
        subjectId: createdSubjects[2].id,
        teacherEmployeeId: empTeacher2.id,
        roomId: rLab.id,
      },
      {
        academicYearId: ay.id,
        classId: grade8.id,
        sectionId: grade8A.id,
        dayOfWeek: 'Tue',
        periodId: createdPeriods[0].id,
        subjectId: createdSubjects[0].id,
        teacherEmployeeId: empTeacher1.id,
        roomId: r101.id,
      },
      {
        academicYearId: ay.id,
        classId: grade5.id,
        sectionId: grade5A.id,
        dayOfWeek: 'Mon',
        periodId: createdPeriods[3].id,
        subjectId: createdSubjects[2].id,
        teacherEmployeeId: empTeacher2.id,
        roomId: r102.id,
      },
    ]);

    // 14. Exams & Marks
    const [exam1] = await tx
      .insert(examinations)
      .values({
        schoolId: school.id,
        academicYearId: ay.id,
        name: 'Mid-Term Assessment 2026',
        startDate: '2026-10-12',
        endDate: '2026-10-22',
        isPublished: true,
      })
      .returning();

    for (const sub of createdSubjects.slice(0, 4)) {
      await tx.insert(examinationSchedules).values({
        examinationId: exam1.id,
        classId: grade8.id,
        subjectId: sub.id,
        examDate: '2026-10-15',
        startTime: '09:30',
        maxMarks: 100,
        passingMarks: 35,
      });
    }

    await tx.insert(marks).values([
      {
        examinationId: exam1.id,
        studentId: student1.id,
        subjectId: createdSubjects[0].id,
        obtainedMarks: 88,
        maxMarks: 100,
        grade: 'A',
        remarks: 'Strong analytical writing',
        enteredBy: userMap['teacher@royalschool.demo'].id,
      },
      {
        examinationId: exam1.id,
        studentId: student1.id,
        subjectId: createdSubjects[1].id,
        obtainedMarks: 94,
        maxMarks: 100,
        grade: 'A+',
        remarks: 'Excellent problem solving',
        enteredBy: userMap['teacher@royalschool.demo'].id,
      },
      {
        examinationId: exam1.id,
        studentId: student1.id,
        subjectId: createdSubjects[2].id,
        obtainedMarks: 91,
        maxMarks: 100,
        grade: 'A+',
        remarks: 'Consistent lab performance',
        enteredBy: teacher2User.id,
      },
      {
        examinationId: exam1.id,
        studentId: student3.id,
        subjectId: createdSubjects[1].id,
        obtainedMarks: 82,
        maxMarks: 100,
        grade: 'A',
        remarks: 'Good improvement',
        enteredBy: userMap['teacher@royalschool.demo'].id,
      },
    ]);

    // 15. Homework & Study Materials
    await tx.insert(homework).values([
      {
        classId: grade8.id,
        sectionId: grade8A.id,
        subjectId: createdSubjects[1].id,
        teacherUserId: userMap['teacher@royalschool.demo'].id,
        kind: 'homework',
        title: 'Linear Equations & Coordinate Graphs Set 4',
        description: 'Complete exercises 4.2 questions 1 to 12 in your graph notebook and upload a scan or typed summary.',
        dueDate: '2026-12-22',
      },
      {
        classId: grade8.id,
        sectionId: grade8A.id,
        subjectId: createdSubjects[2].id,
        teacherUserId: teacher2User.id,
        kind: 'assignment',
        title: 'Robotics Sensor Calibration Lab Report',
        description: 'Document ultrasonic distance measurements and error variance across 5 test distances.',
        dueDate: '2026-12-24',
      },
    ]);

    await tx.insert(studyMaterials).values([
      {
        classId: grade8.id,
        subjectId: createdSubjects[1].id,
        teacherUserId: userMap['teacher@royalschool.demo'].id,
        title: 'Grade 8 Algebra & Geometry Formula Compendium',
        description: 'Reference sheet covering linear systems, congruence, and mensuration.',
      },
    ]);

    // 16. HR Leave & Tasks
    await tx.insert(leaveRequests).values([
      {
        employeeId: empStaff.id,
        leaveType: 'casual',
        startDate: '2026-12-28',
        endDate: '2026-12-29',
        daysCount: 2,
        reason: 'Family travel',
        status: 'pending',
      },
    ]);

    await tx.insert(employeeTasks).values([
      {
        departmentId: createdDepts[4].id,
        assignedToEmployeeId: empStaff.id,
        assignedByUserId: userMap['admin@royalschool.demo'].id,
        title: 'Verify North Gate RFID Reader Enclosure',
        description: 'Inspect weatherproof housing and backup battery voltage on RIS-GATE-01.',
        dueDate: '2026-12-20',
        status: 'in_progress',
      },
    ]);

    // 17. Transport Fleet, Routes & Stops
    const [drv1] = await tx
      .insert(drivers)
      .values({
        schoolId: school.id,
        fullName: 'Mahesh Yadav',
        phone: '+91-98333-44556',
        licenseNumber: 'DL-RIS-2021-8891',
        status: 'active',
      })
      .returning();

    const [veh1] = await tx
      .insert(vehicles)
      .values({
        schoolId: school.id,
        registrationNumber: 'RIS-BUS-01',
        vehicleType: 'AC Coach 42-Seater',
        capacity: 42,
        driverId: drv1.id,
        insuranceExpiry: '2027-08-30',
        fitnessExpiry: '2027-06-15',
        status: 'active',
      })
      .returning();

    const [route1] = await tx
      .insert(transportRoutes)
      .values({
        schoolId: school.id,
        name: 'Route A — North Enclave & Central Boulevard',
        vehicleId: veh1.id,
        monthlyFeePaise: 50000,
      })
      .returning();

    const [stop1] = await tx
      .insert(routeStops)
      .values({
        routeId: route1.id,
        stopName: 'Sector 14 Main Gate',
        pickupTime: '07:25',
        dropTime: '14:40',
        stopOrder: 1,
        lat: '28.6289',
        lng: '77.2190',
      })
      .returning();

    await tx.insert(routeStops).values({
      routeId: route1.id,
      stopName: 'Cedar Park Crossing',
      pickupTime: '07:45',
      dropTime: '14:25',
      stopOrder: 2,
      lat: '28.6199',
      lng: '77.2140',
    });

    await tx.insert(studentTransportAssignments).values([
      { studentId: student1.id, routeId: route1.id, stopId: stop1.id, status: 'active' },
      { studentId: student2.id, routeId: route1.id, stopId: stop1.id, status: 'active' },
    ]);

    // 18. Document Templates
    await tx.insert(documentTemplates).values([
      {
        schoolId: school.id,
        templateKey: 'bonafide',
        name: 'Bonafide Student Certificate',
        bodyTemplate:
          'This is to certify that {{student_name}} (Admission No: {{admission_number}}), son/daughter of {{guardian_name}}, is a bonafide full-time student of {{class_section}} at {{school_name}} during the Academic Session {{academic_year}}. Their date of birth as recorded in the school register is {{dob}}.',
      },
      {
        schoolId: school.id,
        templateKey: 'transfer_certificate',
        name: 'Transfer Certificate',
        bodyTemplate:
          'This certifies that {{student_name}} (Admission No: {{admission_number}}), ward of {{guardian_name}}, studied in {{class_section}} at {{school_name}} during {{academic_year}}. All school dues have been settled and the student is eligible for admission to the next academic level.',
      },
      {
        schoolId: school.id,
        templateKey: 'character_certificate',
        name: 'Character & Conduct Certificate',
        bodyTemplate:
          'This is to certify that {{student_name}} (Admission No: {{admission_number}}) of {{class_section}} at {{school_name}} has demonstrated exemplary conduct, discipline, and active participation in school academics and co-curricular life during {{academic_year}}.',
      },
    ]);

    // 19. Public Website CMS, Events, Announcements, Gallery (using generated local images)
    await tx.insert(websiteContents).values([
      {
        schoolId: school.id,
        sectionKey: 'academic_programmes',
        title: 'Structured K–12 Academic Programmes',
        subtitle: 'Primary, Middle & Senior Wings',
        body: 'Foundational literacy and numeracy in Primary (Grades 1–5), inquiry-driven sciences and humanities in Middle (Grades 6–8), and rigorous board-aligned preparation with STEM laboratories in Senior Wing (Grades 9–12).',
        sortOrder: 1,
      },
      {
        schoolId: school.id,
        sectionKey: 'facilities',
        title: 'Laboratories, Library & Athletics Infrastructure',
        subtitle: 'Purpose-built learning environments',
        body: 'Dedicated Physics, Chemistry, Biology, and Robotics laboratories, a 14,000-volume sunlit library hall, smart classrooms, and regulation athletics track with football turf.',
        sortOrder: 2,
      },
      {
        schoolId: school.id,
        sectionKey: 'admissions_info',
        title: 'Admissions Open for Academic Session 2026–2027',
        subtitle: 'Transparent Online Application & Review',
        body: 'Parents can submit an online admission enquiry or complete the full admission application directly through the website. Application status updates and document verification are tracked in real time.',
        sortOrder: 3,
      },
      {
        schoolId: school.id,
        sectionKey: 'downloads',
        title: 'Important School Circulars & Handbooks',
        subtitle: 'Publicly accessible academic calendars and admission guidelines',
        body: 'Academic Calendar 2026-2027 | Fee Payment & UPI Verification Guide | Campus Transport & Safety Charter',
        sortOrder: 4,
      },
      {
        schoolId: school.id,
        sectionKey: 'faculty',
        title: 'Leadership & Academic Faculty',
        subtitle: 'Experienced educators and department chairs',
        body: 'Dr. Arthur Pendelton (Principal) · Prof. Elena Rostova (Head of Mathematics) · Dr. Siddharth Menon (Lead Sciences & Robotics) · Meera Krishnan (School Administration)',
        sortOrder: 5,
      },
    ]);

    await tx.insert(events).values([
      {
        schoolId: school.id,
        title: 'Annual STEM & Robotics Exhibition',
        eventDate: '2026-12-28',
        location: 'Main Academic Atrium & Robotics Lab',
        description: 'Student teams present autonomous rovers, IoT weather stations, and mathematical modeling projects.',
        category: 'Academics',
        isPublic: true,
      },
      {
        schoolId: school.id,
        title: 'Inter-House Athletics Championship',
        eventDate: '2027-01-16',
        location: 'Royal Athletics Complex',
        description: 'Track and field qualifiers, relay finals, and house trophy ceremony.',
        category: 'Sports',
        isPublic: true,
      },
    ]);

    await tx.insert(announcements).values([
      {
        schoolId: school.id,
        title: 'Term II Fee Installment & UPI Verification Window',
        body: 'Parents may submit Term II fees via the official school UPI QR in the Parent Portal and upload the transaction reference for accountant verification.',
        audience: 'all',
        isPublished: true,
        authorUserId: userMap['admin@royalschool.demo'].id,
      },
      {
        schoolId: school.id,
        title: 'RFID Smart Card Entry Active at North & South Gates',
        body: 'Students are requested to tap their assigned RFID identity cards upon arrival and departure. Parents receive real-time entry/exit records in the Parent Portal.',
        audience: 'public',
        isPublished: true,
        authorUserId: userMap['admin@royalschool.demo'].id,
      },
    ]);

    await tx.insert(galleryItems).values([
      {
        schoolId: school.id,
        title: 'Main Academic Campus',
        category: 'Campus',
        imageUrl: '/src/assets/images/hero_school_campus_1797467127964.jpg',
        caption: 'Limestone and navy academic quadrangle during morning arrival.',
      },
      {
        schoolId: school.id,
        title: 'Science & Robotics Laboratory',
        category: 'Laboratories',
        imageUrl: '/src/assets/images/campus_science_lab_1797467128282.jpg',
        caption: 'Students conducting robotics prototyping and analytical chemistry experiments.',
      },
      {
        schoolId: school.id,
        title: 'Central Library Hall',
        category: 'Library',
        imageUrl: '/src/assets/images/campus_library_hall_1797467129012.jpg',
        caption: 'Double-height timber reading room and reference collection.',
      },
      {
        schoolId: school.id,
        title: 'Athletics Track & Sports Complex',
        category: 'Sports',
        imageUrl: '/src/assets/images/campus_sports_complex_1797467126375.jpg',
        caption: 'Eight-lane regulation track and turf stadium.',
      },
    ]);

    await tx.insert(notifications).values([
      {
        userId: userMap['parent@royalschool.demo'].id,
        title: 'Welcome to the Parent Portal',
        message: 'Your account is linked to Aarav Nair (Grade 8-A) and Diya Nair (Grade 5-A).',
        category: 'system',
        linkPath: '/portal/parent',
      },
      {
        userId: userMap['accountant@royalschool.demo'].id,
        title: '1 Pending UPI Verification',
        message: 'Vikramaditya Nair submitted UTR634998812205 for ₹900.00. Please verify against bank records.',
        category: 'fee',
        linkPath: '/portal/accounting',
      },
    ]);
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  ensureSeeded()
    .then(() => {
      console.log('Seed completed.');
      process.exit(0);
    })
    .catch((err) => {
      console.error('Seed failed:', err);
      process.exit(1);
    });
}
