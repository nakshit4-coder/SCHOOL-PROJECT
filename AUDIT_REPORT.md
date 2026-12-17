# Royal International School ERP — Comprehensive Technical Audit Report

**Audit Date:** December 17, 2026  
**Scope Baseline:** `Royal International School Project Scope (1).pdf` (Sections 1–25)  
**Verified Automated Suite:** `npm test` — **4 test files / 22 passing tests** (unit + live Express/PostgreSQL integration); `npm run lint` (`tsc --noEmit`) and `npm run build` (`vite build`) pass; `bun audit` shows **0 High/Critical advisories** (1 moderate dev-only `esbuild <=0.24.2` advisory inside `drizzle-kit`).

---

## 1. Executive Summary

Royal International School ERP is a working full-stack monorepo implementing the public school website, 8-role authentication and RBAC, student & admissions management, multi-portal academics, double-entry-style fee & accounting workflows (integer paise), RFID attendance & ESP32 firmware export, examinations & report cards, automatic timetable generation, HR & tasks, transport routes, certificates, and notifications.

**Honest Readiness Verdict:**
- **Core ERP & Database:** Genuine PostgreSQL-backed system (**63 `pgTable` tables** in `src/db/schema.ts`), **no fake login** and **no `localStorage` data store**.
- **Cloudflare Pages + Supabase Readiness:**
  - The **React SPA (`dist/`)**, **PDF generation (`pdf-lib`)**, **Excel export (pure-JS OOXML ZIP)**, **Firebase/Supabase JWT verification (`jose`)**, and **Private File Storage (`src/lib/storage.ts` -> Supabase Storage)** are **Cloudflare/Edge-compatible**.
  - **HOWEVER**, the HTTP API layer (`server.ts` + 8 files in `src/server/routes/*.ts`) still runs on **Node.js Express 4, Multer, `node:crypto` (`scryptSync`), and `node-postgres` (`pg` TCP sockets)**. It does **not** yet run natively inside Cloudflare Pages Functions on Cloudflare's free tier. You can deploy the frontend to **Cloudflare Pages (free)** today while hosting the Express API on a low-cost/free Node host, or port the 8 route modules to Hono + Web Crypto + Supabase Data API / Edge Functions to eliminate Node hosting completely (details in Section 14).
- **Physical Hardware & Paid Gateways:** Physical ESP32 RFID readers, email (SMTP), SMS, WhatsApp, Live Fleet GPS, and bank auto-sync remain unlinked until physical hardware and live third-party provider credentials are connected.

---

## 2. Current Frontend & Backend Architecture

### Frontend (`src/`)
- **Framework:** React 19 SPA bundled by Vite 8 (`vite.config.ts`) + TypeScript 7 (`strict`-compatible `tsc --noEmit`).
- **Styling & UI:** Tailwind CSS v4 (`@tailwindcss/vite`, `@import "tailwindcss";` in `src/index.css`), `lucide-react` icons, `recharts` analytics charts, `react-hook-form` + `zod`, `@vis.gl/react-google-maps`.
- **Client Auth & State:** `src/context/AuthContext.tsx` manages session state, dark mode toggle, Firebase Google Sign-In (`src/lib/firebase.ts`), and Supabase OAuth/Magic-Link Sign-In (`src/lib/supabase.ts`).
- **API Resolution:** `resolveApiUrl()` in `src/lib/firebase.ts` prefixes `/api/*` requests with `VITE_API_BASE_URL` when split across Cloudflare Pages frontend + separate backend origin, or uses same-origin `/api/*` in unified dev/Node deployment.
- **UI Modules (`src/components/`):**
  - `public/PublicWebsite.tsx`, `public/CampusMap.tsx`, `public/LoginPortal.tsx`
  - `erp/ErpShell.tsx`, `erp/DashboardOverview.tsx`, `erp/StudentsAdmissionsModule.tsx`, `erp/AccountingModule.tsx`, `erp/RfidAttendanceModule.tsx`, `erp/AcademicsPortalsModule.tsx`, `erp/OperationsModule.tsx`

### Backend (`server.ts`, `src/server/`, `src/db/`, `src/lib/`)
- **HTTP Server:** Express 4 (`server.ts`) mounting Vite middleware in development (`NODE_ENV !== 'production'`) or serving `dist/` static SPA in production. Supports `ALLOWED_ORIGINS` CORS headers for split Cloudflare Pages deployments.
- **Route Modules (`src/server/routes/` — 8 files):**
  1. `auth.ts` — Email/password login, external Google/Supabase exchange, parent registration, forgot/reset password, demo account listing.
  2. `public.ts` — Public school metadata, CMS sections, events, announcements, gallery, downloadable forms, admission enquiry submission.
  3. `admin.ts` — Dashboard KPIs, student CRUD/transfer/documents, admission review/approval, academic classes/sections/subjects, user management, RBAC role permissions matrix, school settings/UPI QR, CMS/events/gallery/announcements CRUD, private file streaming.
  4. `accounting.ts` — Dashboard, fee components/structures/assignments, late-fee/concession adjustments, parent UPI proof upload + duplicate UTR checks, accountant verification queue, offline cash/UPI/cheque recording & clearance, receipt PDF + cancellation, refunds, bank CSV import & reconciliation, collection/pending reports & PDF/XLSX export.
  5. `rfid.ts` — Device registration/key rotation, card assignment/deactivation/replacement, ESP32 device heartbeat, single tap & offline batch attendance (`X-Device-Code` / `X-Device-Key`), manual attendance marking & correction audit, monthly reports, simulator endpoint (blocked when `demoMode === false`), `.ino` ESP32 firmware generator.
  6. `academics.ts` — Teacher overview, homework create & submissions/grading, study materials, examinations/schedules/publish/marks/report card PDF, timetable grid + conflict checks + automatic generator.
  7. `operations.ts` — HR departments/employees/attendance/leaves/tasks, transport vehicles/routes/stops/student assignments, certificates (`bonafide`, `transfer`, `character`) + PDF download, analytics overview, audit logs.
  8. `notifications.ts` — User-scoped in-app notifications list & mark-read (`GET /`, `PATCH /:id/read`, `PATCH /read-all`).
- **Domain Services (`src/server/domain/`):** `accounting.ts`, `pdf.ts`, `rfid.ts`, `timetable.ts`.
- **Database Layer (`src/db/`):** `schema.ts` (63 `pgTable` tables), `index.ts` (PostgreSQL pool + Drizzle ORM), `seed.ts` (idempotent lazy seed on first `/api/*` request), `drizzle.config.ts`.

---

## 3. Technologies & Dependencies Inventory

### Production Dependencies (`package.json`)
| Package | Purpose | Edge / Workers Compatibility |
|---|---|---|
| `react`, `react-dom` (19.0.1) | Frontend UI framework | Static bundle (Cloudflare Pages) |
| `lucide-react`, `recharts`, `clsx`, `tailwind-merge` | Icons, charts, styling utilities | Static bundle (Cloudflare Pages) |
| `react-hook-form`, `@hookform/resolvers`, `zod` | Forms & validation schemas | Edge-compatible |
| `@vis.gl/react-google-maps` | Campus interactive map | Static bundle (Cloudflare Pages) |
| `firebase` (13.5.1) | Client-side Google OAuth popup (`AuthContext`) | Static bundle |
| `@supabase/supabase-js` (2.120.1) | Client Auth + Server Private Storage client (`src/lib/storage.ts`) | Edge-compatible (HTTP REST) |
| `jose` (6.3.1) | Remote JWKS JWT verification (`firebase-admin.ts`, `supabase-admin.ts`) | Edge-compatible (Web Crypto) |
| `pdf-lib` (1.17.1) | Pure-JS vector PDF generation (receipts, report cards, certificates, fee reports) | Edge-compatible (zero `fs` / AFM font files) |
| `express` (4.21.2), `multer` (2.5.0), `@types/multer` | Node HTTP routing & multipart uploads | **Node.js only** |
| `pg` (8.23.1), `drizzle-orm` (0.45.4) | PostgreSQL TCP pool + Drizzle ORM | **`pg` requires Node TCP** |
| `dotenv` (17.2.3) | Local `.env` loading | Node dev (`tsx server.ts`) |
| `@google/genai` (2.4.0) | Installed in initial template (`npm` manifest); **unused in ERP code** | Unused |
| `vitest` (5.1.2), `drizzle-kit` (0.31.11), `vite` (8.3.0), `@tailwindcss/vite` | Test runner, schema tooling, frontend build | Dev/CI only (note: currently under `dependencies` in `package.json`) |

*(Audit cleanup: removed unused `exceljs`, `pdfkit`, `@types/pdfkit`, and `firebase-admin`, eliminating 3 High `unzipper`/`exceljs` advisories and removing native Node gRPC/`fs` runtime traps from PDF/Excel/Firebase verification.)*

---

## 4. Data Source Audit: Real Database vs. `localStorage` vs. Mock Data

1. **PostgreSQL Persistence (Real DB):** All academic, financial, HR, admission, RFID, transport, document, CMS, notification, and audit data is persisted in **63 PostgreSQL tables** (`src/db/schema.ts`) via Drizzle ORM. Zero mock CRUD handlers exist.
2. **`localStorage` Audit:**
   - Searched entire `src/` directory: `window.localStorage` is used **only** for the light/dark UI theme key `ris_theme` (`src/context/AuthContext.tsx:45,58`).
   - Authentication session tokens (`ris.*` and Supabase tokens) are stored **exclusively in JavaScript memory** (`src/lib/firebase.ts`, `src/lib/supabase.ts`), preventing XSS token harvesting from `localStorage`.
3. **Seed / Demo Data Behavior:**
   - `src/db/seed.ts` seeds demo role accounts, sample classes/students, sample fees, sample CMS sections, and 2 demo ESP32 device keys when `ENABLE_DEV_DEMO_SEED !== 'false'`.
   - When `demoMode === false` in school settings (`Admin -> Website CMS & Settings`), `/api/auth/demo-accounts`, `/api/rfid/simulator/tap`, and forgot-password demo reset token previews are disabled server-side.

---

## 5. Feature Status Matrix (Scope Sections 1–25)

### Completed & Verified Working Features
- **Public School Website & CMS (`PublicWebsite.tsx`, `OperationsModule.tsx`, `public.ts`):** Dynamic branding, Vision/Mission, Principal's Message, Leadership & Faculty, Academics, Infrastructure, Gallery, Events, Announcements, Google Maps integration (`CampusMap.tsx`), Important Downloads, Admission Enquiry form + admin triage, inline CMS edit/create/delete.
- **Role-Based Auth & 8 Portals (`auth.ts`, `rbac.ts`, `ErpShell.tsx`):** `super_admin`, `school_admin`, `principal`, `accountant`, `teacher`, `parent`, `student`, `employee` with per-role module navigation and customizable RBAC permission matrix (`GET/PUT /api/admin/roles`).
- **Central Admin, Principal & Student/Admissions (`DashboardOverview.tsx`, `StudentsAdmissionsModule.tsx`, `admin.ts`):** Student enrollment with automatic admission number (`RIS-YYYY-NNNN`), parent profile creation + auto-linking on guardian email match, admission workflow (`approve` auto-enrolls student + parent), student transfer/withdrawal, private birth/transfer document upload/streaming.
- **Complete Accounting & Fee System (`AccountingModule.tsx`, `accounting.ts`, `domain/accounting.ts`, `domain/pdf.ts`):** Configurable fee components & reusable fee structure templates, class/student fee assignment, late fees & concessions, parent UPI QR/link + screenshot proof upload, unique `upi_reference` enforcement (`409` duplicate prevention), Accountant verification queue (mandatory rejection reason), offline Cash/UPI/Cheque (`pending`/`cleared`/`bounced`), school-branded PDF receipts (`pdf-lib`), receipt cancellation with audit log, **refund request + atomic ledger reversal**, bank CSV import & reconciliation matching, collection/pending reports + PDF & OOXML `.xlsx` export.
- **RFID Software, Simulator & Firmware (`RfidAttendanceModule.tsx`, `rfid.ts`, `domain/rfid.ts`):** Card registration, activate/deactivate, replace/reassign with `rfid_card_history`, ESP32 device registration + key rotation (SHA-256 stored hashes), heartbeat, live tap & offline batch sync idempotency (`eventUuid`), 120s duplicate-tap cooldown, class-wise attendance marking + teacher/admin correction audit, dev simulator guarded by `demoMode`, downloadable ESP32 Arduino/MFRC522 `.ino` sketch.
- **Teacher, Parent & Student Portals (`AcademicsPortalsModule.tsx`, `academics.ts`):** Teacher assigned classes, homework creation & submission grading, study materials, class attendance; Parent multi-child switcher, attendance/RFID logs, homework, exam marks/report card PDF, fee ledger, UPI payment submission & verification tracker, receipt PDF, certificates; Student profile, timetable, homework submission, exam schedules/results, attendance history.
- **Exams, Timetable, HR, Transport, Certificates & Notifications (`academics.ts`, `operations.ts`, `notifications.ts`, `domain/timetable.ts`):** Exam creation/schedules/marks entry/grades/publish controls/report card PDF; conflict-free automatic timetable generator + printable views; HR directory/attendance/leaves/tasks; Transport vehicles/routes/stops/assignments; Bonafide/Transfer/Character PDF certificates; in-app notifications.

### Partially Completed Features (Working Core, Missing Sub-Capabilities)
1. **Installment Plans (`installments`, `installmentPayments` tables):** Parent portal renders seeded/existing installments cleanly, but there is **no Accountant UI or API endpoint** to create, edit, or mark individual installment schedules paid (`POST/PATCH /api/accounting/installments`).
2. **Academic Year Session Management (`academic_years`):** Current academic year is seeded and used across fees/exams/timetable, and `studentFeeAssignments.carriedForwardFromId` exists in schema, **but** no UI/API workflow exists yet to create a new Academic Year, promote classes in bulk, or carry forward unpaid balances into the new session.
3. **Timetable Rooms, Periods & Teacher Availability Configuration:** `timetable.ts` uses `rooms`, `timetablePeriods`, and `teacherAvailability` tables populated by `seed.ts`, **but** there is no admin CRUD UI to add/edit rooms, working days, bell timings, or teacher unavailable slots before regenerating.
4. **Two-Factor Authentication (`mfaEnabled`, `mfaSecret`):** The profile panel toggles `users.mfaEnabled` in the database, **but** no TOTP enrollment QR flow or login step verification is implemented yet. *(Label updated in `ErpShell.tsx` to state clearly that preference is stored only.)*
5. **Custom Certificate Templates (`document_templates` table):** Certificate generation supports `bonafide`, `transfer`, and `character`, **but** no Admin editor UI exists to customize `documentTemplates.bodyTemplate` HTML/text from the browser.
6. **Student Portal Account Provisioning:** `students.userId` links a student record to a login, **but** `POST /api/admin/students` does not auto-create a `student` user login credential unless linked manually or seeded.
7. **HR Task File Attachments (`employee_tasks.attachment_path`):** Column exists in schema, **but** task creation/update routes and UI currently accept text details without file upload.
8. **External Messaging, Live GPS & Bank API Integration:** Email (SMTP), SMS, WhatsApp Business, Fleet GPS, and direct bank APIs are cleanly stubbed behind env vars (no crashes, honest status) and require external provider credentials per Scope §24.

### Missing Features (Hardware & Out-of-Browser Scope)
1. **Physical RFID Reader/Writer Hardware Integration:** Two custom ESP32 + MFRC522 devices are specified as physical deliverables in Scope §§7.1 & 22; live campus Wi-Fi/TLS flashing (`WiFiClientSecure` Root CA setup) and hardware testing cannot be completed inside a cloud sandbox.
2. **Direct Browser-to-RFID Card Writing (USB/Serial):** Scope §7.2 mentions using an RFID writer for writing/enrollment; browsers cannot write raw MFRC522 sectors without WebSerial/native companion tools—card UID enrollment currently accepts scanned/keyboard-wedged or ESP32-read UID strings.
3. **Student Marks Analytics Comparison Charts:** Marks table and percentage calculations exist, whereas comparative multi-exam/class trend charts across terms are minimal.

---

## 6. Interactive Controls audit: Working vs. Non-Working Buttons & Incomplete Forms

- Inspected all 9 component files (`PublicWebsite.tsx`, `LoginPortal.tsx`, `ErpShell.tsx`, `DashboardOverview.tsx`, `StudentsAdmissionsModule.tsx`, `AccountingModule.tsx`, `RfidAttendanceModule.tsx`, `AcademicsPortalsModule.tsx`, `OperationsModule.tsx`):
  - **Working Controls:** All navigation tabs, login/Google/Supabase buttons, parent registration, forgot/reset password, admission enquiry form & admin triage modal/status dropdown, student creation/transfer, fee structure builder, late-fee/concession adjustments, UPI proof upload + approve/reject modal, offline cash/UPI/cheque recording & cheque clearance buttons, receipt PDF download/cancel modal, refund request & Principal approve/reject buttons, bank CSV upload & auto-match reconciliation, report PDF/XLSX export buttons, RFID card register/activate/deactivate/reassign/replace/simulator/ESP32 `.ino` download, homework/material/submission/grading modals, exam/schedule/marks/publish/report card PDF, timetable auto-generate + print, HR employee/leave/task/check-in, transport vehicle/route/assign, certificate generate/PDF, CMS CRUD buttons, and Super Admin RBAC permission checkboxes are **all wired to live backend endpoints**.
  - **Caveats Found & Clarified:**
    - `ErpShell.tsx` `mfaEnabled` checkbox updates DB state (`PATCH /api/auth/mfa`) but previously implied active 2FA enforcement; relabeled to explicitly disclose TOTP verification is not enforced at login yet.
    - `ErpShell.tsx` notification panel uses existing `GET /api/notifications`, `PATCH /:id/read`, and `PATCH /read-all` endpoints cleanly.

---

## 7. Authentication & Login System Audit

- **Local Email/Password Auth (`src/server/routes/auth.ts`, `src/server/security.ts`):**
  - Salted per-user 16-byte random salt + `scryptSync(password, salt, 64)` verified with `crypto.timingSafeEqual`.
  - Sessions are HMAC-SHA256 signed stateless `ris.<payload>.<sig>` tokens (8h expiry), checking `users.isActive` against PostgreSQL on every request.
- **Firebase Google OAuth (`src/lib/firebase.ts`, `src/lib/firebase-admin.ts`):**
  - Verified server-side via `jose` remote JWKS against `securetoken.google.com/<projectId>` with issuer/audience validation (Edge-compatible; replaced `firebase-admin` Node package).
- **Supabase Auth (`src/lib/supabase.ts`, `src/lib/supabase-admin.ts`):**
  - Supports Supabase email/password or OAuth access tokens via `SUPABASE_JWKS_URL` + `jose` (`jwtVerify`) with automatic `admin.auth.getUser(token)` fallback for HS256 setups.
- **Bug Fixed — Parent & Staff Account Linking:**
  - Previously, `POST /api/auth/register-parent` created a duplicate `parents` row even if a student admission had already created an unlinked `parents` record (`userId IS NULL`) for that guardian email, leaving the newly registered parent unable to see their child. Same gap affected first-time Google/Supabase parent sign-ins (`rbac.ts`), admin-created `users` (`admin.ts`), and HR employees (`operations.ts`).
  - **Fix:** All four creation/linking paths now look up unlinked `parents` or `employees` rows by normalized email and atomically bind `userId` (`tests/api_integration.test.ts` Test #5 verifies end-to-end).

---

## 8. Security Vulnerabilities & RBAC Issues Identified and Fixed

### Fixed During Audit & Remediation Pass
1. **Refund Approval Did Not Reverse Fee Ledger or Prevent Over-Refunds (High):**
   - *Before:* Approving a refund in `accounting.ts` only marked `refunds.status = 'approved'` without updating `student_fee_assignments.paid_paise`, `payment_allocations`, `payments.status`, or `financial_ledger`, and `POST /refunds` only rejected if a single refund > `payment.amount_paise` (allowing multiple partial refunds to exceed 100%).
   - *Fix:* Added transactional `reviewRefundTx()` reversing allocations and `paidPaise`, recalculating assignment status (`paid`/`partially_paid`/`overdue`/`pending`), marking payments `'refunded'` / `'partially_refunded'`, posting `debit_refund` ledger entries, and enforcing cumulative `(requested + approved + newAmount) <= payment.amountPaise`. Updated `GET /accounting/dashboard` & `GET /admin/dashboard` to report collections net of approved refunds.
2. **Stale `overdue` Status After Fee Payment (Medium):**
   - *Before:* `approvePaymentSubmissionTx`, `recordOfflinePaymentTx`, and `clearPendingChequeTx` omitted `todayIso` when calling `computeAssignmentStatus()`, so partially paying an overdue fee flipped its DB `status` column to `'pending'` instead of `'partially_paid'` / `'overdue'`.
   - *Fix:* Passed `todayIso` into `computeAssignmentStatus()` across all three settlement paths.
3. **`school_admin` Could Deactivate `super_admin` Accounts (High):**
   - *Before:* `PATCH /api/admin/users/:id/status` permitted `school_admin` to deactivate any user including `super_admin`.
   - *Fix:* Added `404` check + `403` guard preventing non-`super_admin` users from altering `super_admin` account status.
4. **Unpublished Exam List Exposure & Teacher Submission Leakage (Medium):**
   - *Before:* `GET /api/academics/exams` returned draft exams to `parent`/`student` and exam lists to `accountant`/`employee`; `GET /api/academics/teacher/overview` returned all class homework submissions instead of only those belonging to `scopedHw`.
   - *Fix:* Denied `accountant`/`employee` on `GET /exams`, filtered unpublished draft exams/schedules out for `parent`/`student`, and filtered teacher `submissions` strictly to `scopedHw` IDs.
5. **Unauthenticated Delete Audit Gap (Low):**
   - *Before:* CMS gallery/event/announcement `DELETE` endpoints did not verify record existence (`404`) or write `audit_logs`.
   - *Fix:* Added `404` guards + `writeAuditLog()` entries on all three delete endpoints.
6. **Hardcoded `node_modules` `unzipper`/`exceljs` Advisories (High):**
   - *Before:* `bun audit` reported 3 High advisories inside `exceljs -> unzipper`.
   - *Fix:* Replaced `exceljs` with a zero-dependency pure-JS OOXML `.xlsx` generator (`src/server/domain/pdf.ts`) and removed `exceljs`/`pdfkit`/`firebase-admin` from `package.json`.

### Residual Security & Architectural Considerations
- **No Native Express on Cloudflare Edge:** Express `app` relies on `req/res` Node HTTP streams.
- **TOTP 2FA Not Enforced:** `mfaEnabled` is a user preference flag only; real TOTP secret generation & OTP challenge are deferred.
- **Local `scryptSync` Uses Node `node:crypto`:** Must be swapped to Web Crypto PBKDF2 / `@noble/hashes` if ported to Cloudflare Workers without Node compat.
- **Remote PostgreSQL SSL (`rejectUnauthorized: false`):** Used in `src/db/index.ts` when `DATABASE_URL` points to remote poolers (standard for Supabase pooler without custom CA pinning, though CA pinning is recommended for strict compliance).

---

## 9. Financial Calculation Audit

- **Precision:** 100% integer paise arithmetic across DB (`*_paise` integers), domain calculators (`computeNetFeePaise`, `calculateFeeSummary`), and API responses. Zero floating-point drift.
- **Duplicate Prevention:** Unique transaction check on `payment_submissions.upi_reference` (`409 Conflict`) + atomic `WHERE status = 'pending_verification'` check on approval preventing double credits.
- **Cheque Discipline:** Pending & bounced cheques never credit `paid_paise` or `financial_ledger` until `POST /payments/:id/cheque-status` sets `clearanceStatus: 'cleared'`.
- **Receipt Cancellation vs. Refunds (Intentional Design):** Cancelling a receipt marks `receipts.status = 'cancelled'` (for document re-issue/correction audit trail) while **not** reversing the underlying payment ledger; monetary reversals flow strictly through the approved Refund workflow (`reviewRefundTx`).
- **Late Fee / Overdue Calculation:** Late fees are currently applied explicitly via `POST /assignments/:id/late-fee` (accountant-controlled), rather than automatic nightly cron accrual.

---

## 10. RFID Integration Status

| Component | Status | Verification / Notes |
|---|---|---|
| Card Registry & Assignment (`rfidCards`, `rfidCardHistory`) | **Complete** | Register, activate/deactivate, replace, reassign, view card assignment history. |
| Device Auth (`X-Device-Code`, `X-Device-Key` SHA-256) | **Complete** | Verified in `tests/rfid_security.test.ts` & `api_integration.test.ts`; key rotation supported. |
| Tap & Duplicate Cooldown + Batch Sync | **Complete** | 120s duplicate-tap window (`duplicate_ignored`), batch `eventUuid` idempotency, rate limit (120 req/min/IP). |
| Timezone Support (`SCHOOL_TIMEZONE`) | **Complete** | Configurable IANA timezone for accurate local attendance date & late-arrival cutoffs on UTC cloud servers. |
| Dev Simulator (`/api/rfid/simulator/tap`) | **Complete** | Guarded by `demoMode === true` (returns `403` when Demo Mode is disabled). |
| ESP32 Firmware (`/api/rfid/esp32-firmware`) | **Template Ready** | Generates `.ino` sketch (`MFRC522` + `WiFiClientSecure` + `HTTPClient`); includes clear placeholder for production Root CA (`setCACert`). |
| Physical Hardware Devices (2 Units) | **Not Tested Live** | Physical ESP32 controllers, RFID cards, power/Wi-Fi campus pairing require on-site hardware delivery and flashing. |

---

## 11. Supabase Integration Audit

| Supabase Capability | Integration Status | File / Implementation |
|---|---|---|
| **PostgreSQL Database (`DATABASE_URL`)** | **Ready** | `src/db/index.ts` & `src/db/drizzle.config.ts` support Supabase Postgres/Transaction Pooler (`max: 5`, SSL, `PREFER_DATABASE_URL`). |
| **Database Schema & RLS Hardening** | **Ready (SQL Provided)** | All **63** tables in `src/db/schema.ts`. Added idempotent `/supabase/rls_hardening.sql` enabling RLS + revoking `anon`/`authenticated` PostgREST access across all 63 tables (defense-in-depth since ERP authorizes server-side). |
| **Supabase Authentication (`JWKS` + Secret Fallback)** | **Ready** | `src/lib/supabase.ts` (client memory-only session) + `src/lib/supabase-admin.ts` (`jose` JWKS verification + `getUser` fallback) + `/api/auth/providers` & `/api/auth/external`. |
| **Supabase Private Storage (`school-private-files`)** | **Ready** | `src/lib/storage.ts` automatically stores/reads/deletes payment proofs, student docs, and UPI QR images in private Supabase Storage when `SUPABASE_URL` + `SUPABASE_SECRET_KEY` are set, with seamless `private_uploads/` local dev fallback. |

---

## 12. Cloudflare Pages Free Hosting & Zero-VPS Compatibility Analysis

### What IS Ready for Cloudflare Pages Free Tier Today (`dist/`)
1. **Static Frontend Build:** `npm run build` outputs pure static assets to `dist/` with `public/_redirects` (`/* /index.html 200`) and `wrangler.toml` (`pages_build_output_dir = "dist"`).
2. **Cross-Origin API Support:** Frontend (`VITE_API_BASE_URL`) + Express CORS (`ALLOWED_ORIGINS`) allow hosting the UI for **$0 on Cloudflare Pages** immediately while pointing `/api/*` at an external Node/container backend.
3. **Edge-Clean Server Libraries Prepared:** Replaced `pdfkit` -> `pdf-lib`, `exceljs` -> pure-JS OOXML ZIP, `firebase-admin` -> `jose` JWKS, and local filesystem uploads -> `src/lib/storage.ts` (Supabase Storage REST API).

### Blockers Preventing the Backend from Running Inside Cloudflare Pages Functions Free Tier
The backend in `/server.ts` and `/src/server/routes/*.ts` currently **cannot** deploy directly to Cloudflare Pages Functions (`functions/`) because:
1. **Express 4 + Multer:** All 8 route files depend on Node HTTP (`express.Router`, `req`, `res`, `res.sendFile`, `multer` middleware) instead of Web Standard `Request`/`Response` (e.g., Hono `c.req.parseBody()` / `formData()`).
2. **`pg` Raw TCP Sockets:** `src/db/index.ts` uses `node-postgres` (`pg.Pool`) over TCP sockets. Cloudflare Workers **Free Plan** does **not** include Cloudflare Hyperdrive ($5/mo Workers Paid feature) or raw PostgreSQL TCP pooling.
3. **`node:crypto` `scryptSync`:** `src/server/security.ts` uses Node-specific `scryptSync` instead of Web Crypto (`crypto.subtle`) or pure-JS `@noble/hashes/scrypt`.
4. **`in-memory` Rate Limiter:** `src/server/security.ts` uses a process-local `Map` which resets per serverless isolate unless backed by Cloudflare KV/Upstash/Postgres.

### Honest Zero-VPS Deployment Paths
| Option | Frontend Host | Backend API Host | DB + Storage + Auth | Cost / Trade-off |
|---|---|---|---|---|
| **Option A (Works Immediately, Zero Code Rewrite)** | Cloudflare Pages (**Free**) | Node container host (Render Free Web Service / Koyeb Free / Cloud Run) | **Supabase Free Tier** (Postgres + Auth + Private Storage) | $0 possible, though free container hosts may cold-sleep after inactivity unless on Cloud Run/paid tier. |
| **Option B (100% Cloudflare Pages + Supabase Only, Zero External Host)** | Cloudflare Pages (**Free**) | Port the 8 Express routers (`src/server/routes/*.ts`) into **Cloudflare Pages Functions (`functions/api/[[route]].ts` with Hono)** OR **Supabase Edge Functions (Deno, 500K free req/mo)**; replace `pg` with **Supabase PostgREST HTTP client (`@supabase/supabase-js`)** or **Neon Serverless HTTP driver (`@neondatabase/serverless`)**, replace `scryptSync` with Web Crypto/Noble. | **Supabase Free Tier** | Zero VPS and zero external backend servers; requires refactoring the 8 route files + DB queries to HTTP/Web-Standard APIs. |

---

## 13. Recommended Prioritized Next Steps

1. **Supabase Cutover (Immediate):** Run `drizzle-kit push` against Supabase `DATABASE_URL` (`PREFER_DATABASE_URL=true`), execute `/supabase/rls_hardening.sql` in Supabase SQL Editor, create private Storage bucket `school-private-files`, and disable `Demo Mode` (`ENABLE_DEV_DEMO_SEED=false`) after verifying admin login.
2. **Backend Hosting Decision:** Either deploy the current Node Express server (`npm run start`) to a container host (Render/Cloud Run) paired with Cloudflare Pages frontend (`VITE_API_BASE_URL` + `ALLOWED_ORIGINS`), OR commission a focused refactor porting `src/server/routes/*.ts` to Hono + Supabase Edge Functions / Pages Functions (`@supabase/supabase-js`) for 100% serverless Cloudflare+Supabase hosting.
3. **Close Partial ERP Workflows:** Add Accountant UI/API for Installment Schedule creation, Academic Year promotion/carry-forward, Rooms/Periods editor, and optional TOTP 2FA verification.
4. **Hardware Validation:** Flash the generated ESP32 `.ino` firmware onto the 2 campus RFID readers with verified TLS Root CA certificates (`setCACert`) and campus Wi-Fi credentials.
