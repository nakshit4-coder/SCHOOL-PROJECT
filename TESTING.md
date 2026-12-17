# Testing Documentation

## Automated Test Suite (Vitest — 4 Files, 20 Tests)
Tests live in `/tests/` and verify both domain logic and live Express HTTP API + Cloud SQL PostgreSQL workflows:
- `tests/accounting.test.ts` (5 tests) — Integer-paise net/outstanding math, multi-component summaries, overdue status evaluation, bank CSV normalization, PDF receipt buffer signature (`%PDF`), and ExcelJS export generation.
- `tests/timetable.test.ts` (3 tests) — Conflict detection (teacher, class-section, room overlaps), backtracking constraint solver respecting break slots and teacher availability, and impossible-schedule diagnostics.
- `tests/rfid_security.test.ts` (4 tests) — 120-second duplicate-tap cooldown window, late-arrival cutoff logic, `scrypt` password hashing, HMAC-SHA256 token tampering rejection, prefixed RFID API key generation, and `../` path traversal blocking.
- `tests/api_integration.test.ts` (8 tests) — Live Express server + Cloud SQL PostgreSQL integration suite covering:
  - Unauthenticated rejection (`401`), deactivated login blocking (`403`), legacy `/api/users` unmount (`404`), parent registration permissions.
  - Security PoCs: path traversal blocking on `/api/admin/private-file`, `javascript:` URL rejection on UPI/gallery settings, unpublished & cross-role exam marks/report card `403`, cross-class teacher `403`, unauthorized HR task & certificate PDF `403`.
  - End-to-end accounting transaction flow: fee structure template creation & assignment, late-fee/concession adjustment, multipart UPI screenshot submission, duplicate UTR `409`, accountant approval, double-approval `400`, receipt PDF (`%PDF`), receipt cancellation (`status === 'cancelled'`), pending/cleared cheque clearance, and refund approval.
  - End-to-end RFID hardware auth (`401`/`200`), 120s duplicate-tap cooldown (`duplicate_tap`), batch `eventUuid` idempotency (`duplicate_uuid`), production simulator block (`403`), exam scheduling, marks entry, transport vehicle registration, and notifications.
  - Synthetic test records (`TESTINT_*`) and temporary upload artifacts are automatically cleaned up in `afterAll`.

## Running Tests & Static Checks
```bash
npm test      # Executes vitest run (all 4 files / 20 tests)
npm run lint  # Executes tsc --noEmit
npm run build # Verifies production Vite bundle
```

## Untested Hardware & External Services
- Live physical ESP32 + RFID reader/writer hardware is not connected to this cloud container; hardware paths were verified via HTTP device-key integration tests and the downloadable Arduino firmware template (`/api/rfid/esp32-firmware`).
- External SMTP, SMS, WhatsApp Business API, and fleet GPS telemetry dispatch are not exercised without customer credentials.
