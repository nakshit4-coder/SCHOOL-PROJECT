import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

// 1. Schools & Settings (Configurable branding, contact, UPI QR, GPS/notification config)
export const schools = pgTable('schools', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  tagline: text('tagline').notNull().default('Excellence in Education & Character'),
  address: text('address').notNull().default('Configure official campus address in Admin Settings'),
  city: text('city').notNull().default(''),
  phone: text('phone').notNull().default('Configure official phone in Admin Settings'),
  email: text('email').notNull().default('Configure official email in Admin Settings'),
  affiliationText: text('affiliation_text').notNull().default('Configure official affiliation details in Admin Settings'),
  principalName: text('principal_name').notNull().default('Dr. Arthur Pendelton'),
  principalMessage: text('principal_message').notNull().default(''),
  visionText: text('vision_text').notNull().default(''),
  missionText: text('mission_text').notNull().default(''),
  aboutText: text('about_text').notNull().default(''),
  mapLat: text('map_lat').notNull().default('28.6139'),
  mapLng: text('map_lng').notNull().default('77.2090'),
  upiId: text('upi_id').notNull().default(''),
  upiPaymentLink: text('upi_payment_link').notNull().default(''),
  upiQrImagePath: text('upi_qr_image_path').notNull().default(''),
  lateArrivalCutoff: text('late_arrival_cutoff').notNull().default('08:30'),
  retentionDays: integer('retention_days').notNull().default(2555),
  demoMode: boolean('demo_mode').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const schoolSettings = pgTable('school_settings', {
  id: serial('id').primaryKey(),
  schoolId: integer('school_id').references(() => schools.id).notNull(),
  settingKey: text('setting_key').notNull(),
  settingValue: jsonb('setting_value').$type<Record<string, unknown>>().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (t) => [uniqueIndex('school_settings_school_key_idx').on(t.schoolId, t.settingKey)]);

// 2. Roles, Permissions, Users
export const roles = pgTable('roles', {
  id: serial('id').primaryKey(),
  key: text('key').notNull().unique(), // super_admin, school_admin, principal, accountant, teacher, parent, student, employee
  name: text('name').notNull(),
  description: text('description').notNull(),
  permissionsJson: jsonb('permissions_json').$type<string[]>().notNull().default([]),
  isSystem: boolean('is_system').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  schoolId: integer('school_id').references(() => schools.id).notNull(),
  uid: text('uid').unique(), // Firebase Auth UID when signed in with Google
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash'), // scrypt salt:hash for email/password auth
  fullName: text('full_name').notNull(),
  phone: text('phone').notNull().default(''),
  roleKey: text('role_key').references(() => roles.key).notNull().default('parent'),
  isActive: boolean('is_active').notNull().default(true),
  mfaEnabled: boolean('mfa_enabled').notNull().default(false),
  mfaSecret: text('mfa_secret'),
  avatarUrl: text('avatar_url').notNull().default(''),
  lastLoginAt: timestamp('last_login_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (t) => [index('users_role_idx').on(t.roleKey)]);

export const passwordResets = pgTable('password_resets', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id).notNull(),
  tokenHash: text('token_hash').notNull().unique(),
  expiresAt: timestamp('expires_at').notNull(),
  usedAt: timestamp('used_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 3. Academic Structure
export const academicYears = pgTable('academic_years', {
  id: serial('id').primaryKey(),
  schoolId: integer('school_id').references(() => schools.id).notNull(),
  name: text('name').notNull(), // e.g., 2026-2027
  startDate: text('start_date').notNull(),
  endDate: text('end_date').notNull(),
  isCurrent: boolean('is_current').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (t) => [uniqueIndex('academic_years_school_name_idx').on(t.schoolId, t.name)]);

export const classes = pgTable('classes', {
  id: serial('id').primaryKey(),
  schoolId: integer('school_id').references(() => schools.id).notNull(),
  name: text('name').notNull(), // Grade 1 .. Grade 12
  numericOrder: integer('numeric_order').notNull(),
  programLevel: text('program_level').notNull().default('Primary'), // Primary, Middle, Senior
});

export const sections = pgTable('sections', {
  id: serial('id').primaryKey(),
  schoolId: integer('school_id').references(() => schools.id).notNull(),
  classId: integer('class_id').references(() => classes.id).notNull(),
  name: text('name').notNull(), // A, B, C
  capacity: integer('capacity').notNull().default(40),
}, (t) => [uniqueIndex('sections_class_name_idx').on(t.classId, t.name)]);

export const subjects = pgTable('subjects', {
  id: serial('id').primaryKey(),
  schoolId: integer('school_id').references(() => schools.id).notNull(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  departmentName: text('department_name').notNull().default('General Academics'),
  periodsPerWeek: integer('periods_per_week').notNull().default(5),
});

export const classSubjects = pgTable('class_subjects', {
  id: serial('id').primaryKey(),
  classId: integer('class_id').references(() => classes.id).notNull(),
  subjectId: integer('subject_id').references(() => subjects.id).notNull(),
  periodsPerWeek: integer('periods_per_week').notNull().default(5),
}, (t) => [uniqueIndex('class_subjects_unique_idx').on(t.classId, t.subjectId)]);

// 4. Departments, Employees, Teachers
export const departments = pgTable('departments', {
  id: serial('id').primaryKey(),
  schoolId: integer('school_id').references(() => schools.id).notNull(),
  name: text('name').notNull(),
  headName: text('head_name').notNull().default(''),
});

export const employees = pgTable('employees', {
  id: serial('id').primaryKey(),
  schoolId: integer('school_id').references(() => schools.id).notNull(),
  userId: integer('user_id').references(() => users.id),
  employeeCode: text('employee_code').notNull().unique(),
  fullName: text('full_name').notNull(),
  email: text('email').notNull(),
  phone: text('phone').notNull().default(''),
  departmentId: integer('department_id').references(() => departments.id).notNull(),
  designation: text('designation').notNull(),
  isTeacher: boolean('is_teacher').notNull().default(false),
  joiningDate: text('joining_date').notNull(),
  status: text('status').notNull().default('active'), // active, on_leave, resigned
  leaveBalance: integer('leave_balance').notNull().default(18),
  availabilityJson: jsonb('availability_json').$type<Record<string, number[]>>().notNull().default({}),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const teacherClassAssignments = pgTable('teacher_class_assignments', {
  id: serial('id').primaryKey(),
  academicYearId: integer('academic_year_id').references(() => academicYears.id).notNull(),
  employeeId: integer('employee_id').references(() => employees.id).notNull(),
  classId: integer('class_id').references(() => classes.id).notNull(),
  sectionId: integer('section_id').references(() => sections.id).notNull(),
  subjectId: integer('subject_id').references(() => subjects.id).notNull(),
  isClassTeacher: boolean('is_class_teacher').notNull().default(false),
}, (t) => [
  uniqueIndex('teacher_assign_unique_idx').on(t.academicYearId, t.employeeId, t.classId, t.sectionId, t.subjectId),
]);

// 5. Students, Parents & Admissions
export const parents = pgTable('parents', {
  id: serial('id').primaryKey(),
  schoolId: integer('school_id').references(() => schools.id).notNull(),
  userId: integer('user_id').references(() => users.id),
  fullName: text('full_name').notNull(),
  email: text('email').notNull(),
  phone: text('phone').notNull(),
  occupation: text('occupation').notNull().default(''),
  address: text('address').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const students = pgTable('students', {
  id: serial('id').primaryKey(),
  schoolId: integer('school_id').references(() => schools.id).notNull(),
  userId: integer('user_id').references(() => users.id),
  admissionNumber: text('admission_number').notNull().unique(),
  fullName: text('full_name').notNull(),
  dob: text('dob').notNull(),
  gender: text('gender').notNull(),
  classId: integer('class_id').references(() => classes.id).notNull(),
  sectionId: integer('section_id').references(() => sections.id).notNull(),
  academicYearId: integer('academic_year_id').references(() => academicYears.id).notNull(),
  guardianName: text('guardian_name').notNull(),
  guardianPhone: text('guardian_phone').notNull(),
  guardianEmail: text('guardian_email').notNull(),
  emergencyContact: text('emergency_contact').notNull().default(''),
  previousSchool: text('previous_school').notNull().default(''),
  address: text('address').notNull().default(''),
  photoPath: text('photo_path').notNull().default(''),
  status: text('status').notNull().default('active'), // active, promoted, transferred, withdrawn
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (t) => [index('students_class_sec_idx').on(t.classId, t.sectionId)]);

export const parentStudents = pgTable('parent_students', {
  id: serial('id').primaryKey(),
  parentId: integer('parent_id').references(() => parents.id).notNull(),
  studentId: integer('student_id').references(() => students.id).notNull(),
  relationship: text('relationship').notNull().default('Guardian'),
  isPrimary: boolean('is_primary').notNull().default(true),
}, (t) => [uniqueIndex('parent_student_unique_idx').on(t.parentId, t.studentId)]);

export const studentDocuments = pgTable('student_documents', {
  id: serial('id').primaryKey(),
  studentId: integer('student_id').references(() => students.id).notNull(),
  title: text('title').notNull(),
  documentType: text('document_type').notNull(), // birth_certificate, tc, id_proof, report_card
  filePath: text('file_path').notNull(),
  mimeType: text('mime_type').notNull(),
  fileSize: integer('file_size').notNull(),
  uploadedBy: integer('uploaded_by').references(() => users.id),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const admissionEnquiries = pgTable('admission_enquiries', {
  id: serial('id').primaryKey(),
  schoolId: integer('school_id').references(() => schools.id).notNull(),
  studentName: text('student_name').notNull(),
  parentName: text('parent_name').notNull(),
  email: text('email').notNull(),
  phone: text('phone').notNull(),
  targetClass: text('target_class').notNull(),
  message: text('message').notNull().default(''),
  status: text('status').notNull().default('new'), // new, contacted, converted, closed
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const admissions = pgTable('admissions', {
  id: serial('id').primaryKey(),
  schoolId: integer('school_id').references(() => schools.id).notNull(),
  applicationNumber: text('application_number').notNull().unique(),
  studentName: text('student_name').notNull(),
  dob: text('dob').notNull(),
  gender: text('gender').notNull(),
  targetClassId: integer('target_class_id').references(() => classes.id).notNull(),
  academicYearId: integer('academic_year_id').references(() => academicYears.id).notNull(),
  parentName: text('parent_name').notNull(),
  parentEmail: text('parent_email').notNull(),
  parentPhone: text('parent_phone').notNull(),
  emergencyContact: text('emergency_contact').notNull().default(''),
  previousSchool: text('previous_school').notNull().default(''),
  address: text('address').notNull().default(''),
  documentsJson: jsonb('documents_json').$type<Array<{ name: string; path: string; verified: boolean }>>().notNull().default([]),
  status: text('status').notNull().default('submitted'), // submitted, under_review, verified, approved, rejected
  reviewNotes: text('review_notes').notNull().default(''),
  reviewedBy: integer('reviewed_by').references(() => users.id),
  createdStudentId: integer('created_student_id').references(() => students.id),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 6. RFID Hardware & Attendance
export const rfidDevices = pgTable('rfid_devices', {
  id: serial('id').primaryKey(),
  schoolId: integer('school_id').references(() => schools.id).notNull(),
  deviceCode: text('device_code').notNull().unique(),
  name: text('name').notNull(),
  location: text('location').notNull(),
  directionMode: text('direction_mode').notNull().default('auto'), // entry, exit, auto
  apiKeyHash: text('api_key_hash').notNull(),
  apiKeyPrefix: text('api_key_prefix').notNull(),
  firmwareVersion: text('firmware_version').notNull().default('1.0.0'),
  status: text('status').notNull().default('active'), // active, revoked
  lastHeartbeatAt: timestamp('last_heartbeat_at'),
  lastScanAt: timestamp('last_scan_at'),
  lastSyncCount: integer('last_sync_count').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const rfidCards = pgTable('rfid_cards', {
  id: serial('id').primaryKey(),
  schoolId: integer('school_id').references(() => schools.id).notNull(),
  cardUid: text('card_uid').notNull().unique(),
  studentId: integer('student_id').references(() => students.id),
  status: text('status').notNull().default('active'), // active, inactive, lost, replaced
  assignedAt: timestamp('assigned_at'),
  deactivatedAt: timestamp('deactivated_at'),
  notes: text('notes').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const rfidCardHistory = pgTable('rfid_card_history', {
  id: serial('id').primaryKey(),
  cardId: integer('card_id').references(() => rfidCards.id).notNull(),
  studentId: integer('student_id').references(() => students.id),
  action: text('action').notNull(), // registered, assigned, deactivated, lost_replaced, reassigned
  reason: text('reason').notNull().default(''),
  actorUserId: integer('actor_user_id').references(() => users.id),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const rfidEvents = pgTable('rfid_events', {
  id: serial('id').primaryKey(),
  eventUuid: text('event_uuid').notNull().unique(), // Prevents duplicate offline sync
  deviceId: integer('device_id').references(() => rfidDevices.id).notNull(),
  cardUid: text('card_uid').notNull(),
  studentId: integer('student_id').references(() => students.id),
  eventType: text('event_type').notNull(), // entry, exit
  eventTimestamp: timestamp('event_timestamp').notNull(),
  syncStatus: text('sync_status').notNull().default('processed'), // processed, duplicate_ignored, unassigned_card, error
  errorMessage: text('error_message').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (t) => [index('rfid_events_card_ts_idx').on(t.cardUid, t.eventTimestamp)]);

export const attendanceRecords = pgTable('attendance_records', {
  id: serial('id').primaryKey(),
  studentId: integer('student_id').references(() => students.id).notNull(),
  classId: integer('class_id').references(() => classes.id).notNull(),
  sectionId: integer('section_id').references(() => sections.id).notNull(),
  attendanceDate: text('attendance_date').notNull(), // YYYY-MM-DD
  status: text('status').notNull(), // present, absent, late, excused
  source: text('source').notNull().default('manual'), // rfid, manual
  entryTime: text('entry_time').notNull().default(''),
  exitTime: text('exit_time').notNull().default(''),
  markedBy: integer('marked_by').references(() => users.id),
  correctionReason: text('correction_reason').notNull().default(''),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (t) => [uniqueIndex('attendance_student_date_idx').on(t.studentId, t.attendanceDate)]);

export const attendanceCorrectionLogs = pgTable('attendance_correction_logs', {
  id: serial('id').primaryKey(),
  attendanceRecordId: integer('attendance_record_id').references(() => attendanceRecords.id).notNull(),
  previousStatus: text('previous_status').notNull(),
  newStatus: text('new_status').notNull(),
  reason: text('reason').notNull(),
  correctedBy: integer('corrected_by').references(() => users.id).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 7. Accounting, Fee Structures, UPI Payments, Receipts, Refunds, Reconciliation (All currency in INTEGER PAISE)
export const feeComponents = pgTable('fee_components', {
  id: serial('id').primaryKey(),
  schoolId: integer('school_id').references(() => schools.id).notNull(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  defaultAmountPaise: integer('default_amount_paise').notNull(),
  frequency: text('frequency').notNull().default('monthly'), // monthly, quarterly, half_yearly, annual, one_time
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const feeStructures = pgTable('fee_structures', {
  id: serial('id').primaryKey(),
  schoolId: integer('school_id').references(() => schools.id).notNull(),
  academicYearId: integer('academic_year_id').references(() => academicYears.id).notNull(),
  classId: integer('class_id').references(() => classes.id),
  name: text('name').notNull(),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const feeStructureItems = pgTable('fee_structure_items', {
  id: serial('id').primaryKey(),
  feeStructureId: integer('fee_structure_id').references(() => feeStructures.id).notNull(),
  feeComponentId: integer('fee_component_id').references(() => feeComponents.id).notNull(),
  amountPaise: integer('amount_paise').notNull(),
  dueDate: text('due_date').notNull(),
});

export const studentFeeAssignments = pgTable('student_fee_assignments', {
  id: serial('id').primaryKey(),
  studentId: integer('student_id').references(() => students.id).notNull(),
  academicYearId: integer('academic_year_id').references(() => academicYears.id).notNull(),
  feeComponentId: integer('fee_component_id').references(() => feeComponents.id).notNull(),
  title: text('title').notNull(),
  dueDate: text('due_date').notNull(),
  amountPaise: integer('amount_paise').notNull(),
  discountPaise: integer('discount_paise').notNull().default(0),
  discountReason: text('discount_reason').notNull().default(''),
  lateFeePaise: integer('late_fee_paise').notNull().default(0),
  paidPaise: integer('paid_paise').notNull().default(0),
  status: text('status').notNull().default('pending'), // pending, partially_paid, paid, overdue, waived
  carriedForwardFromId: integer('carried_forward_from_id'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (t) => [index('sfa_student_idx').on(t.studentId)]);

export const installments = pgTable('installments', {
  id: serial('id').primaryKey(),
  studentId: integer('student_id').references(() => students.id).notNull(),
  academicYearId: integer('academic_year_id').references(() => academicYears.id).notNull(),
  label: text('label').notNull(), // Installment 1 (Apr-Jun)
  dueDate: text('due_date').notNull(),
  amountPaise: integer('amount_paise').notNull(),
  paidPaise: integer('paid_paise').notNull().default(0),
  status: text('status').notNull().default('pending'),
});

export const paymentSubmissions = pgTable('payment_submissions', {
  id: serial('id').primaryKey(),
  studentId: integer('student_id').references(() => students.id).notNull(),
  parentUserId: integer('parent_user_id').references(() => users.id).notNull(),
  amountPaise: integer('amount_paise').notNull(),
  upiReference: text('upi_reference').notNull().unique(), // Prevents duplicate UTR submissions
  paymentDate: text('payment_date').notNull(),
  screenshotPath: text('screenshot_path').notNull(),
  notes: text('notes').notNull().default(''),
  allocationJson: jsonb('allocation_json').$type<Array<{ feeAssignmentId: number; amountPaise: number }>>().notNull().default([]),
  status: text('status').notNull().default('pending_verification'), // pending_verification, approved, rejected
  rejectionReason: text('rejection_reason').notNull().default(''),
  reviewedBy: integer('reviewed_by').references(() => users.id),
  reviewedAt: timestamp('reviewed_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const payments = pgTable('payments', {
  id: serial('id').primaryKey(),
  studentId: integer('student_id').references(() => students.id).notNull(),
  academicYearId: integer('academic_year_id').references(() => academicYears.id).notNull(),
  submissionId: integer('submission_id').references(() => paymentSubmissions.id).unique(),
  amountPaise: integer('amount_paise').notNull(),
  paymentMethod: text('payment_method').notNull(), // upi_online, cash, upi_offline, cheque, card
  transactionReference: text('transaction_reference').notNull().unique(),
  chequeNumber: text('cheque_number').notNull().default(''),
  bankName: text('bank_name').notNull().default(''),
  chequeDate: text('cheque_date').notNull().default(''),
  clearanceStatus: text('clearance_status').notNull().default('cleared'), // cleared, pending, bounced
  status: text('status').notNull().default('settled'), // settled, pending_clearance, bounced, cancelled, refunded
  paymentDate: text('payment_date').notNull(),
  verifiedBy: integer('verified_by').references(() => users.id).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (t) => [index('payments_student_idx').on(t.studentId)]);

export const paymentAllocations = pgTable('payment_allocations', {
  id: serial('id').primaryKey(),
  paymentId: integer('payment_id').references(() => payments.id).notNull(),
  studentFeeAssignmentId: integer('student_fee_assignment_id').references(() => studentFeeAssignments.id).notNull(),
  amountPaise: integer('amount_paise').notNull(),
});

export const financialLedger = pgTable('financial_ledger', {
  id: serial('id').primaryKey(),
  studentId: integer('student_id').references(() => students.id).notNull(),
  paymentId: integer('payment_id').references(() => payments.id),
  entryType: text('entry_type').notNull(), // debit_fee, credit_payment, credit_discount, debit_refund, reversal
  amountPaise: integer('amount_paise').notNull(),
  description: text('description').notNull(),
  actorUserId: integer('actor_user_id').references(() => users.id).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const receipts = pgTable('receipts', {
  id: serial('id').primaryKey(),
  receiptNumber: text('receipt_number').notNull().unique(),
  paymentId: integer('payment_id').references(() => payments.id).notNull().unique(),
  studentId: integer('student_id').references(() => students.id).notNull(),
  previousBalancePaise: integer('previous_balance_paise').notNull(),
  amountPaidPaise: integer('amount_paid_paise').notNull(),
  remainingBalancePaise: integer('remaining_balance_paise').notNull(),
  snapshotJson: jsonb('snapshot_json').$type<Record<string, unknown>>().notNull(),
  status: text('status').notNull().default('issued'), // issued, cancelled
  cancelReason: text('cancel_reason').notNull().default(''),
  cancelledBy: integer('cancelled_by').references(() => users.id),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const refunds = pgTable('refunds', {
  id: serial('id').primaryKey(),
  paymentId: integer('payment_id').references(() => payments.id).notNull(),
  studentId: integer('student_id').references(() => students.id).notNull(),
  amountPaise: integer('amount_paise').notNull(),
  reason: text('reason').notNull(),
  status: text('status').notNull().default('requested'), // requested, approved, rejected
  requestedBy: integer('requested_by').references(() => users.id).notNull(),
  approvedBy: integer('approved_by').references(() => users.id),
  refundDate: text('refund_date').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const bankStatements = pgTable('bank_statements', {
  id: serial('id').primaryKey(),
  batchCode: text('batch_code').notNull(),
  transactionDate: text('transaction_date').notNull(),
  upiReference: text('upi_reference').notNull(),
  amountPaise: integer('amount_paise').notNull(),
  payerNote: text('payer_note').notNull().default(''),
  uploadedBy: integer('uploaded_by').references(() => users.id).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const reconciliationRecords = pgTable('reconciliation_records', {
  id: serial('id').primaryKey(),
  bankStatementId: integer('bank_statement_id').references(() => bankStatements.id).notNull(),
  paymentId: integer('payment_id').references(() => payments.id),
  matchStatus: text('match_status').notNull(), // matched, unmatched_bank, duplicate_detected, investigating
  notes: text('notes').notNull().default(''),
  reconciledBy: integer('reconciled_by').references(() => users.id).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 8. Examinations, Results, Homework, Materials
export const examinations = pgTable('examinations', {
  id: serial('id').primaryKey(),
  schoolId: integer('school_id').references(() => schools.id).notNull(),
  academicYearId: integer('academic_year_id').references(() => academicYears.id).notNull(),
  name: text('name').notNull(),
  startDate: text('start_date').notNull(),
  endDate: text('end_date').notNull(),
  isPublished: boolean('is_published').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const examinationSchedules = pgTable('examination_schedules', {
  id: serial('id').primaryKey(),
  examinationId: integer('examination_id').references(() => examinations.id).notNull(),
  classId: integer('class_id').references(() => classes.id).notNull(),
  subjectId: integer('subject_id').references(() => subjects.id).notNull(),
  examDate: text('exam_date').notNull(),
  startTime: text('start_time').notNull().default('09:30'),
  maxMarks: integer('max_marks').notNull().default(100),
  passingMarks: integer('passing_marks').notNull().default(35),
}, (t) => [uniqueIndex('exam_sched_unique_idx').on(t.examinationId, t.classId, t.subjectId)]);

export const marks = pgTable('marks', {
  id: serial('id').primaryKey(),
  examinationId: integer('examination_id').references(() => examinations.id).notNull(),
  studentId: integer('student_id').references(() => students.id).notNull(),
  subjectId: integer('subject_id').references(() => subjects.id).notNull(),
  obtainedMarks: integer('obtained_marks').notNull(),
  maxMarks: integer('max_marks').notNull(),
  grade: text('grade').notNull(),
  remarks: text('remarks').notNull().default(''),
  enteredBy: integer('entered_by').references(() => users.id).notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (t) => [uniqueIndex('marks_exam_student_subj_idx').on(t.examinationId, t.studentId, t.subjectId)]);

export const homework = pgTable('homework', {
  id: serial('id').primaryKey(),
  classId: integer('class_id').references(() => classes.id).notNull(),
  sectionId: integer('section_id').references(() => sections.id).notNull(),
  subjectId: integer('subject_id').references(() => subjects.id).notNull(),
  teacherUserId: integer('teacher_user_id').references(() => users.id).notNull(),
  kind: text('kind').notNull().default('homework'), // homework, assignment
  title: text('title').notNull(),
  description: text('description').notNull(),
  dueDate: text('due_date').notNull(),
  attachmentPath: text('attachment_path').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const submissions = pgTable('submissions', {
  id: serial('id').primaryKey(),
  homeworkId: integer('homework_id').references(() => homework.id).notNull(),
  studentId: integer('student_id').references(() => students.id).notNull(),
  content: text('content').notNull().default(''),
  attachmentPath: text('attachment_path').notNull().default(''),
  status: text('status').notNull().default('submitted'), // submitted, graded, returned
  feedback: text('feedback').notNull().default(''),
  score: text('score').notNull().default(''),
  submittedAt: timestamp('submitted_at').defaultNow().notNull(),
}, (t) => [uniqueIndex('submission_hw_student_idx').on(t.homeworkId, t.studentId)]);

export const studyMaterials = pgTable('study_materials', {
  id: serial('id').primaryKey(),
  classId: integer('class_id').references(() => classes.id).notNull(),
  subjectId: integer('subject_id').references(() => subjects.id).notNull(),
  teacherUserId: integer('teacher_user_id').references(() => users.id).notNull(),
  title: text('title').notNull(),
  description: text('description').notNull().default(''),
  filePath: text('file_path').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 9. Timetable & Scheduling
export const rooms = pgTable('rooms', {
  id: serial('id').primaryKey(),
  schoolId: integer('school_id').references(() => schools.id).notNull(),
  name: text('name').notNull(),
  roomType: text('room_type').notNull().default('classroom'), // classroom, lab, hall
  capacity: integer('capacity').notNull().default(40),
});

export const periods = pgTable('periods', {
  id: serial('id').primaryKey(),
  schoolId: integer('school_id').references(() => schools.id).notNull(),
  periodNumber: integer('period_number').notNull(),
  label: text('label').notNull(),
  startTime: text('start_time').notNull(),
  endTime: text('end_time').notNull(),
  isBreak: boolean('is_break').notNull().default(false),
});

export const timetables = pgTable('timetables', {
  id: serial('id').primaryKey(),
  academicYearId: integer('academic_year_id').references(() => academicYears.id).notNull(),
  classId: integer('class_id').references(() => classes.id).notNull(),
  sectionId: integer('section_id').references(() => sections.id).notNull(),
  dayOfWeek: text('day_of_week').notNull(), // Mon, Tue, Wed, Thu, Fri, Sat
  periodId: integer('period_id').references(() => periods.id).notNull(),
  subjectId: integer('subject_id').references(() => subjects.id).notNull(),
  teacherEmployeeId: integer('teacher_employee_id').references(() => employees.id).notNull(),
  roomId: integer('room_id').references(() => rooms.id).notNull(),
}, (t) => [
  uniqueIndex('tt_class_slot_idx').on(t.academicYearId, t.classId, t.sectionId, t.dayOfWeek, t.periodId),
  uniqueIndex('tt_teacher_slot_idx').on(t.academicYearId, t.teacherEmployeeId, t.dayOfWeek, t.periodId),
  uniqueIndex('tt_room_slot_idx').on(t.academicYearId, t.roomId, t.dayOfWeek, t.periodId),
]);

// 10. HR Attendance, Leave & Tasks
export const employeeAttendance = pgTable('employee_attendance', {
  id: serial('id').primaryKey(),
  employeeId: integer('employee_id').references(() => employees.id).notNull(),
  attendanceDate: text('attendance_date').notNull(),
  status: text('status').notNull(), // present, absent, late, half_day, on_leave
  checkInTime: text('check_in_time').notNull().default(''),
  checkOutTime: text('check_out_time').notNull().default(''),
  markedBy: integer('marked_by').references(() => users.id),
}, (t) => [uniqueIndex('emp_att_unique_idx').on(t.employeeId, t.attendanceDate)]);

export const leaveRequests = pgTable('leave_requests', {
  id: serial('id').primaryKey(),
  employeeId: integer('employee_id').references(() => employees.id).notNull(),
  leaveType: text('leave_type').notNull(), // casual, sick, earned
  startDate: text('start_date').notNull(),
  endDate: text('end_date').notNull(),
  daysCount: integer('days_count').notNull(),
  reason: text('reason').notNull(),
  status: text('status').notNull().default('pending'), // pending, approved, rejected
  reviewedBy: integer('reviewed_by').references(() => users.id),
  reviewNotes: text('review_notes').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const employeeTasks = pgTable('employee_tasks', {
  id: serial('id').primaryKey(),
  departmentId: integer('department_id').references(() => departments.id).notNull(),
  assignedToEmployeeId: integer('assigned_to_employee_id').references(() => employees.id).notNull(),
  assignedByUserId: integer('assigned_by_user_id').references(() => users.id).notNull(),
  title: text('title').notNull(),
  description: text('description').notNull(),
  dueDate: text('due_date').notNull(),
  status: text('status').notNull().default('pending'), // pending, in_progress, completed
  attachmentPath: text('attachment_path').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 11. Transport Management
export const drivers = pgTable('drivers', {
  id: serial('id').primaryKey(),
  schoolId: integer('school_id').references(() => schools.id).notNull(),
  fullName: text('full_name').notNull(),
  phone: text('phone').notNull(),
  licenseNumber: text('license_number').notNull().unique(),
  status: text('status').notNull().default('active'),
});

export const vehicles = pgTable('vehicles', {
  id: serial('id').primaryKey(),
  schoolId: integer('school_id').references(() => schools.id).notNull(),
  registrationNumber: text('registration_number').notNull().unique(),
  vehicleType: text('vehicle_type').notNull().default('School Bus'),
  capacity: integer('capacity').notNull().default(42),
  driverId: integer('driver_id').references(() => drivers.id),
  gpsDeviceSerial: text('gps_device_serial').notNull().default(''),
  insuranceExpiry: text('insurance_expiry').notNull().default(''),
  fitnessExpiry: text('fitness_expiry').notNull().default(''),
  status: text('status').notNull().default('active'),
});

export const transportRoutes = pgTable('transport_routes', {
  id: serial('id').primaryKey(),
  schoolId: integer('school_id').references(() => schools.id).notNull(),
  name: text('name').notNull(),
  vehicleId: integer('vehicle_id').references(() => vehicles.id),
  monthlyFeePaise: integer('monthly_fee_paise').notNull().default(50000),
});

export const routeStops = pgTable('route_stops', {
  id: serial('id').primaryKey(),
  routeId: integer('route_id').references(() => transportRoutes.id).notNull(),
  stopName: text('stop_name').notNull(),
  pickupTime: text('pickup_time').notNull(),
  dropTime: text('drop_time').notNull(),
  stopOrder: integer('stop_order').notNull(),
  lat: text('lat').notNull().default(''),
  lng: text('lng').notNull().default(''),
});

export const studentTransportAssignments = pgTable('student_transport_assignments', {
  id: serial('id').primaryKey(),
  studentId: integer('student_id').references(() => students.id).notNull().unique(),
  routeId: integer('route_id').references(() => transportRoutes.id).notNull(),
  stopId: integer('stop_id').references(() => routeStops.id).notNull(),
  status: text('status').notNull().default('active'),
});

// 12. Documents & Certificates
export const documentTemplates = pgTable('document_templates', {
  id: serial('id').primaryKey(),
  schoolId: integer('school_id').references(() => schools.id).notNull(),
  templateKey: text('template_key').notNull().unique(), // bonafide, transfer_certificate, character_certificate, student_id
  name: text('name').notNull(),
  bodyTemplate: text('body_template').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const generatedDocuments = pgTable('generated_documents', {
  id: serial('id').primaryKey(),
  documentNumber: text('document_number').notNull().unique(),
  templateKey: text('template_key').notNull(),
  studentId: integer('student_id').references(() => students.id),
  employeeId: integer('employee_id').references(() => employees.id),
  title: text('title').notNull(),
  renderedContent: text('rendered_content').notNull(),
  status: text('status').notNull().default('approved'), // pending, approved
  issuedBy: integer('issued_by').references(() => users.id).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 13. Notifications, Announcements, CMS, Events, Gallery, Audit Logs
export const notifications = pgTable('notifications', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id).notNull(),
  title: text('title').notNull(),
  message: text('message').notNull(),
  category: text('category').notNull().default('general'), // fee, attendance, exam, homework, system
  isRead: boolean('is_read').notNull().default(false),
  linkPath: text('link_path').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (t) => [index('notif_user_read_idx').on(t.userId, t.isRead)]);

export const announcements = pgTable('announcements', {
  id: serial('id').primaryKey(),
  schoolId: integer('school_id').references(() => schools.id).notNull(),
  title: text('title').notNull(),
  body: text('body').notNull(),
  audience: text('audience').notNull().default('all'), // all, public, parents, teachers, students, employees, class
  targetClassId: integer('target_class_id').references(() => classes.id),
  isPublished: boolean('is_published').notNull().default(true),
  authorUserId: integer('author_user_id').references(() => users.id),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const events = pgTable('events', {
  id: serial('id').primaryKey(),
  schoolId: integer('school_id').references(() => schools.id).notNull(),
  title: text('title').notNull(),
  eventDate: text('event_date').notNull(),
  location: text('location').notNull(),
  description: text('description').notNull(),
  category: text('category').notNull().default('Academic'),
  isPublic: boolean('is_public').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const galleryItems = pgTable('gallery_items', {
  id: serial('id').primaryKey(),
  schoolId: integer('school_id').references(() => schools.id).notNull(),
  title: text('title').notNull(),
  category: text('category').notNull().default('Campus'),
  imageUrl: text('image_url').notNull(),
  caption: text('caption').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const websiteContents = pgTable('website_contents', {
  id: serial('id').primaryKey(),
  schoolId: integer('school_id').references(() => schools.id).notNull(),
  sectionKey: text('section_key').notNull(), // hero, about, vision, programs, facilities, downloads, faculty
  title: text('title').notNull(),
  subtitle: text('subtitle').notNull().default(''),
  body: text('body').notNull(),
  metadataJson: jsonb('metadata_json').$type<Record<string, unknown>>().notNull().default({}),
  sortOrder: integer('sort_order').notNull().default(0),
  isActive: boolean('is_active').notNull().default(true),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (t) => [uniqueIndex('website_section_key_idx').on(t.schoolId, t.sectionKey)]);

export const auditLogs = pgTable('audit_logs', {
  id: serial('id').primaryKey(),
  actorUserId: integer('actor_user_id').references(() => users.id),
  actorEmail: text('actor_email').notNull().default('system'),
  actorRole: text('actor_role').notNull().default('system'),
  action: text('action').notNull(),
  entityType: text('entity_type').notNull(),
  entityId: text('entity_id').notNull().default(''),
  detailsJson: jsonb('details_json').$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (t) => [index('audit_created_idx').on(t.createdAt)]);
