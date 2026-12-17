# Royal International School — Project Progress Tracker

Status Legend: `Not started` | `In progress` | `Implemented` | `Tested` | `Blocked`

| Phase / Deliverable | Module / Area | Status | Notes |
| :--- | :--- | :--- | :--- |
| Infrastructure | Cloud SQL PostgreSQL | Tested | Schema pushed, lazily seeded, verified by `npm test` (20/20 passing) |
| Infrastructure | Authentication & 8-Role RBAC | Tested | Verified login, `ris.*` tokens, parent registration perms, `403` isolation |
| Infrastructure | Google Maps Platform Campus Map | Implemented | `@vis.gl/react-google-maps` + fallback + quota banner |
| Phase 1 | Public School Website & CMS | Tested | Section editor, Faculty, Gallery CRUD + safe-URL validation |
| Phase 1 | Central Admin & Principal Portals | Tested | Live `/api/admin/dashboard`, enquiry triage, role permission matrix |
| Phase 2 | Student & Admission Management | Tested | CRUD, unique Adm No, decision modal, private docs, auto-enrolment |
| Phase 2 | Teacher, Parent & Student Portals | Tested | Multi-child scoping, installment tracker, exam schedules, report cards |
| Phase 3 | Accounting, UPI Verification & Receipts | Tested | Fee structures, late fees/concessions, UTR dedup, receipt PDF & cancel |
| Phase 3 | Offline/Cheques, Refunds & Reconciliation | Tested | Pending/cleared/bounced cheques, refund approval, CSV bank matcher |
| Phase 4 | RFID Hardware API & Portal (2 Devices) | Tested | Hardware device auth, 120s cooldown, batch idempotency, card toggles |
| Phase 5 | Exams, Report Cards & Timetable Solver | Tested | Exam scheduling, marks RBAC isolation, report card PDF, solver specs |
| Phase 5 | HR/Leave/Tasks, Transport & Certificates | Tested | Self/manager task RBAC, vehicle & route forms, certificate PDF |
| Phase 6 | Automated Vitest Suite & Docs | Tested | 20/20 Vitest unit & HTTP/DB integration tests + updated docs |
| Phase 6 | Final Build, Lint & Live Smoke Check | Tested | `tsc --noEmit`, `vite build`, & live port 3000 checks |

## Untested External Hardware & Third-Party Caveats
- **Physical ESP32 Hardware**: Device endpoints (`/api/rfid/devices/heartbeat`, `/api/rfid/attendance`, `/api/rfid/attendance/batch`) and Arduino/ESP32 firmware template are tested via HTTP integration tests and simulated payloads; physical ESP32 boards and MFRC522/PN532 readers are not physically wired in this cloud environment.
- **External Gateways**: SMTP email, SMS gateway, WhatsApp Business API, and fleet GPS tracking expose live configuration checks and status indicators (`/api/operations/channels`, `/api/operations/transport/overview`) and require customer-supplied environment credentials before production dispatch.
