-- Royal International School ERP — Supabase Row Level Security (RLS) Hardening
-- Run this once in the Supabase SQL Editor after pushing the Drizzle schema (`npx drizzle-kit push`).
-- Purpose: Blocks direct public PostgREST Data API reads/writes via SUPABASE_PUBLISHABLE_KEY (`anon`),
-- while server-side PostgreSQL connections (`postgres` / Drizzle / service role) continue operating normally.

DO $$
DECLARE
  tbl text;
  tables text[] := ARRAY[
    'schools',
    'school_settings',
    'roles',
    'users',
    'password_resets',
    'academic_years',
    'classes',
    'sections',
    'subjects',
    'class_subjects',
    'departments',
    'employees',
    'teacher_class_assignments',
    'parents',
    'students',
    'parent_students',
    'student_documents',
    'admission_enquiries',
    'admissions',
    'rfid_devices',
    'rfid_cards',
    'rfid_card_history',
    'rfid_events',
    'attendance_records',
    'attendance_correction_logs',
    'fee_components',
    'fee_structures',
    'fee_structure_items',
    'student_fee_assignments',
    'installments',
    'payment_submissions',
    'payments',
    'payment_allocations',
    'financial_ledger',
    'receipts',
    'refunds',
    'bank_statements',
    'reconciliation_records',
    'examinations',
    'examination_schedules',
    'marks',
    'homework',
    'submissions',
    'study_materials',
    'rooms',
    'periods',
    'timetables',
    'employee_attendance',
    'leave_requests',
    'employee_tasks',
    'drivers',
    'vehicles',
    'transport_routes',
    'route_stops',
    'student_transport_assignments',
    'document_templates',
    'generated_documents',
    'notifications',
    'announcements',
    'events',
    'gallery_items',
    'website_contents',
    'audit_logs'
  ];
BEGIN
  FOREACH tbl IN ARRAY tables LOOP
    IF to_regclass('public.' || tbl) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon, authenticated;', tbl);
    END IF;
  END LOOP;
END $$;
