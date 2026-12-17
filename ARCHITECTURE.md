# System Architecture

## Overview
Royal International School runs as a unified full-stack TypeScript application served by Express (`server.ts`) on port `3000`:
- In development (`NODE_ENV !== 'production'`), Express mounts Vite middleware (`vite.middlewares`) to serve the React SPA alongside `/api/*` endpoints.
- In production, Express serves the compiled `dist/` static bundle alongside `/api/*`.

## Directory Structure
- `server.ts` — Express server entry point, `/api/*` router mounting, and lazy idempotent database seeding (`ensureSeeded()`).
- `src/db/schema.ts` — Normalized PostgreSQL schema (62 tables) managed via Drizzle ORM.
- `src/db/index.ts` — `pg.Pool` connection pool configured from `SQL_*` environment variables.
- `src/db/seed.ts` — Transactional baseline seed for school settings, 8 roles, classes/sections/subjects, 8 role accounts, RFID devices, fee components, and sample records.
- `src/server/security.ts` — `scrypt` password hashing, HMAC-SHA256 session tokens, SHA-256 device API keys, sliding rate limiter, path-confined `PRIVATE_UPLOAD_ROOT`, and immutable audit logging.
- `src/server/rbac.ts` — Dual-token `requireAuth` (Firebase ID tokens + `ris.*` session tokens), `requireRoles`, and parent/student/teacher data scoping helpers.
- `src/server/domain/` — Pure & transactional business logic (`accounting.ts`, `timetable.ts`, `rfid.ts`, `pdf.ts`).
- `src/server/routes/` — Modular Express routers (`auth.ts`, `public.ts`, `admin.ts`, `accounting.ts`, `rfid.ts`, `academics.ts`, `operations.ts`).
- `src/components/` — Modular React frontend (`public/`, `erp/`, `ui/`).
- `private_uploads/` — Local private storage outside static web roots, served exclusively via authenticated RBAC-checked endpoints.

## Architectural Guarantees
1. **Single Source of Truth**: Admissions approval, fee ledger updates, RFID attendance, examination publishing, and notifications operate inside ACID PostgreSQL transactions.
2. **Integer Currency Precision**: All monetary amounts are stored and calculated in integer `paise` (1 INR = 100 paise).
3. **Zero Unverified Ledger Credits**: Parent UPI screenshot submissions stay in `pending_verification` until explicitly approved by an Accountant.
