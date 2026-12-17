# API Documentation

All endpoints are mounted under `/api` in `server.ts`. Protected routes require `Authorization: Bearer <token>`.

## Health & Authentication (`/api/auth`)
- `GET /api/health` — Service health probe.
- `POST /api/auth/login` — Email/password login returning `ris.*` session token and role permissions.
- `POST /api/auth/google` — Validates Firebase Auth ID token and provisions/syncs user session.
- `GET /api/auth/providers` — Returns enabled auth providers (`firebase`, public `supabase` URL & publishable key).
- `POST /api/auth/supabase` — Validates Supabase Auth JWT via `SUPABASE_JWKS_URL` and provisions/syncs user session.
- `POST /api/auth/register-parent` — Self-service parent account creation (returns `parent` role permissions).
- `GET /api/auth/me` — Current authenticated user profile and school UPI metadata.
- `PATCH /api/auth/profile` & `POST /api/auth/change-password` — Profile, MFA preference, and password updates.
- `POST /api/auth/password-reset/request` & `/confirm` — Timed token password reset flow.
- `GET /api/auth/demo-accounts` — Returns demo accounts only when `school.demoMode` is enabled.

## Public Website (`/api/public`)
- `GET /api/public/overview` — School metadata, CMS sections, public events, announcements, gallery, and classes.
- `POST /api/public/enquiries` — Admission enquiry submission (rate-limited).
- `POST /api/public/applications` — Multipart admission application with document upload.
- `GET /api/public/applications/track` — Lookup application status by `applicationNumber` + `email`.

## Administration & CMS (`/api/admin` & `/api/notifications`)
- `GET /api/admin/dashboard` — KPIs, class distribution, attendance, fee totals, recent audit logs.
- `GET / POST / PATCH /api/admin/students`, `GET / POST /api/admin/students/:id/documents`
- `GET /api/admin/private-file?path=...` — RBAC-scoped and path-confined private attachment download.
- `GET /api/admin/admissions`, `POST /api/admin/admissions/:id/review` (`verify` | `approve` | `reject`), `PATCH /api/admin/enquiries/:id`.
- `GET / POST /api/admin/users`, `PATCH /api/admin/users/:id/status`, `PATCH /api/admin/roles/:key`, `GET /api/admin/audit-logs`.
- `GET / PATCH /api/admin/settings` (validates safe UPI/HTTP links), `POST /api/admin/settings/upi-qr`, `GET /api/admin/upi-qr-image`.
- `GET /api/admin/cms`, `POST /api/admin/cms/sections`, `POST / DELETE /api/admin/cms/gallery`, `POST / DELETE /api/admin/cms/events`, `POST / DELETE /api/admin/cms/announcements`.
- `GET /api/notifications`, `PATCH /api/notifications/:id/read`, `POST /api/notifications/read-all`.

## Accounting (`/api/accounting`)
- `GET /api/accounting/dashboard`, `GET /api/accounting/fee-structures`, `POST /api/accounting/fee-structures`, `POST /api/accounting/apply-structure`, `POST /api/accounting/fee-components`, `PATCH /api/accounting/fee-components/:id/toggle`, `POST /api/accounting/assign-fee`, `POST /api/accounting/assignments/:id/late-fee`.
- `GET /api/accounting/student-ledger/:studentId` (strict parent/student ownership scoped).
- `POST /api/accounting/submissions` (parent screenshot + UTR upload), `GET /api/accounting/submissions`, `POST /api/accounting/submissions/:id/approve`, `POST /api/accounting/submissions/:id/reject`.
- `POST /api/accounting/offline-payments`, `POST /api/accounting/payments/:id/cheque-status`.
- `GET /api/accounting/receipts`, `GET /api/accounting/receipts/:id/pdf`, `POST /api/accounting/receipts/:id/cancel`.
- `GET / POST /api/accounting/refunds`, `POST /api/accounting/refunds/:id/review`.
- `POST /api/accounting/reconciliation/import-csv`, `GET /api/accounting/reconciliation`.
- `GET /api/accounting/reports`, `GET /api/accounting/reports/export.xlsx`.

## RFID Hardware & Attendance (`/api/rfid`)
- `POST /api/rfid/devices/register`, `POST /api/rfid/devices/:id/rotate-key`, `PATCH /api/rfid/devices/:id`, `GET /api/rfid/devices/status`.
- `POST /api/rfid/devices/heartbeat`, `POST /api/rfid/attendance`, `POST /api/rfid/attendance/batch` (device headers `X-Device-Code` + `X-Device-Key`).
- `GET / POST /api/rfid/cards`, `PATCH /api/rfid/cards/:id` (activate/deactivate or reassign student), `POST /api/rfid/cards/:id/replace-lost`.
- `GET /api/rfid/attendance-logs` (teacher class-scoped), `POST /api/rfid/attendance/manual-correct` (teacher class-scoped).
- `POST /api/rfid/simulator/tap` (demo mode only), `GET /api/rfid/esp32-firmware`.

## Academics & Portals (`/api/academics`)
- `GET /api/academics/teacher/overview`, `POST /api/academics/teacher/attendance`, `/homework`, `/materials`, `PATCH /api/academics/teacher/submissions/:id/feedback`.
- `GET /api/academics/parent/overview`, `GET /api/academics/student/overview`, `POST /api/academics/student/homework/:homeworkId/submit`.
- `GET / POST /api/academics/exams`, `POST /api/academics/exams/:id/schedules`, `PATCH /api/academics/exams/:id/publish`, `POST / GET /api/academics/exams/:id/marks` (role & publication scoped), `GET /api/academics/exams/:examId/report-card/:studentId/pdf`.
- `GET /api/academics/timetable`, `POST /api/academics/timetable/manual`, `POST /api/academics/timetable/auto-generate`.

## Operations (`/api/operations`)
- `GET /api/operations/hr/overview`, `POST /api/operations/hr/employees`, `/attendance/check-in`, `/leaves`, `/leaves/:id/review`, `/tasks`, `PATCH /api/operations/hr/tasks/:id/status` (manager or assigned employee only).
- `GET /api/operations/transport/overview`, `POST /api/operations/transport/vehicles`, `/routes`, `/assign-student`.
- `GET /api/operations/documents/overview`, `POST /api/operations/documents/generate`, `GET /api/operations/documents/:id/pdf` (manager or linked parent/student only).
- `GET /api/operations/analytics`, `GET /api/operations/channels`.
