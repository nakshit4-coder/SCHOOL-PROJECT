# Database Schema Documentation

Defined in `src/db/schema.ts` using Drizzle ORM (`pg-core`) and deployed on Cloud SQL (PostgreSQL).

## Core Domain Groups (62 Tables)
1. **Institution & Auth**: `schools`, `roles`, `users`, `password_resets`, `audit_logs`, `academic_years`, `website_contents`, `events`, `announcements`, `gallery_items`.
2. **Admissions & Students**: `admission_enquiries`, `admissions`, `classes`, `sections`, `subjects`, `students`, `student_documents`, `parents`, `parent_students`.
3. **Accounting & Fees (Integer Paise)**: `fee_components`, `fee_structures`, `fee_structure_items`, `student_fee_assignments`, `payment_submissions`, `payments`, `payment_allocations`, `receipts`, `refunds`, `financial_ledger`, `bank_statements`, `reconciliation_records`.
4. **RFID & Attendance**: `rfid_devices`, `rfid_cards`, `rfid_card_history`, `rfid_events`, `attendance_records`, `attendance_correction_logs`.
5. **Academics, Exams & Timetable**: `teacher_class_assignments`, `homework`, `study_materials`, `submissions`, `examinations`, `examination_schedules`, `marks`, `rooms`, `periods`, `timetables`.
6. **HR, Transport, Documents & Notifications**: `departments`, `employees`, `employee_attendance`, `leave_requests`, `employee_tasks`, `drivers`, `vehicles`, `transport_routes`, `route_stops`, `student_transport_assignments`, `document_templates`, `generated_documents`, `notifications`.

## Key Integrity Constraints
- Unique constraints on `users.email`, `students.admission_number`, `rfid_devices.device_code`, `rfid_cards.card_uid`, `rfid_events.event_uuid`, `payment_submissions.upi_reference`, `payments.transaction_reference`, `receipts.receipt_number`, and `(attendance_records.student_id, attendance_records.attendance_date)`.
- Composite uniqueness on timetables preventing overlapping `(academic_year_id, class_id, section_id, day_of_week, period_id)`, `(academic_year_id, teacher_employee_id, day_of_week, period_id)`, and `(academic_year_id, room_id, day_of_week, period_id)`.
