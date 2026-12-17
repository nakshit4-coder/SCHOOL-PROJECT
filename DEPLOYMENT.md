# Deployment & Environment Configuration Guide

## 1. Environment Variables
Refer to `.env.example` (never commit secrets into git):
- `APP_URL` — Public HTTPS origin URL of the app/backend.
- `ALLOWED_ORIGINS` — Comma-separated allowed frontend origins for CORS when hosting the UI separately on Cloudflare Pages (e.g. `https://royal-school-erp.pages.dev`).
- `VITE_API_BASE_URL` — Frontend build-time API origin when deployed separately from the backend (leave empty for same-origin unified Express hosting).
- **Database (PostgreSQL — Supabase or Cloud SQL):**
  - `DATABASE_URL` — Standard PostgreSQL connection URI (recommended for Supabase Session/Transaction Pooler on port `6543` or `5432`).
  - `PREFER_DATABASE_URL` — Set `true` to prioritize `DATABASE_URL` even when `SQL_HOST` variables exist.
  - OR `SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME` for Cloud SQL PostgreSQL.
- **Auth & Security:**
  - `SESSION_SECRET` — Strong random secret (32+ bytes) for signing `ris.*` session tokens in production.
  - `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY` (server-only), `SUPABASE_JWKS_URL`, `SUPABASE_STORAGE_BUCKET` (default `school-private-files`).
  - `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` (optional frontend build-time Supabase Auth overrides).
- **Campus Settings & Integrations:**
  - `SCHOOL_TIMEZONE` — IANA timezone for attendance dates and RFID late-arrival checks (e.g. `Asia/Kolkata`, defaults to server local timezone).
  - `VITE_GOOGLE_MAPS_API_KEY` — Google Maps JavaScript API key (`@vis.gl/react-google-maps`).
  - `ENABLE_DEV_DEMO_SEED` — Set `false` in production to prevent demo account login credentials from being seeded.
  - Optional external providers (gracefully report unconfigured status when omitted): `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS`, `SMS_PROVIDER_URL`, `SMS_PROVIDER_KEY`, `WHATSAPP_API_URL`, `WHATSAPP_ACCESS_TOKEN`, `GPS_PROVIDER_API_URL`, `GPS_PROVIDER_API_KEY`.

---

## 2. Database & Build Commands
```bash
npm install
npx drizzle-kit push --config=src/db/drizzle.config.ts   # Push all 63 PostgreSQL tables
npm run lint                                             # TypeScript validation (tsc --noEmit)
npm test                                                 # 4 test files / 22 passing tests
npm run build                                            # Builds frontend SPA to dist/
npm start                                                # Starts production Express API + static SPA on port 3000
```

---

## 3. Supabase Setup Checklist (Database, Auth & Private Storage)
1. **Push Schema:** Set `DATABASE_URL` (Supabase PostgreSQL connection string) and `PREFER_DATABASE_URL=true`, then run `npx drizzle-kit push --config=src/db/drizzle.config.ts`.
2. **Enable RLS Defense-in-Depth:** Execute the entire contents of `supabase/rls_hardening.sql` in the Supabase SQL Editor. This enables Row Level Security and revokes `anon`/`authenticated` PostgREST table grants across all 63 ERP tables so database access flows exclusively through verified backend routes.
3. **Create Private Storage Bucket:** In Supabase Storage, create a **private** bucket named `school-private-files` (or matching `SUPABASE_STORAGE_BUCKET`). The backend (`src/lib/storage.ts`) streams UPI screenshots, student certificates/documents, and school QR images through authorized backend routes only (`private_uploads/` is used automatically as local dev fallback when Supabase credentials are unset).
4. **Configure Auth (Optional OAuth/Magic Link):** Ensure `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, and `SUPABASE_JWKS_URL` are set in server secrets (`ALLOWED_ORIGINS` / Redirect URLs configured in Supabase Auth).

---

## 4. Cloudflare Pages Free Hosting Notes
- **Frontend Deployment (`dist/`):** Ready out of the box via `wrangler.toml` (`pages_build_output_dir = "dist"`) and `public/_redirects` (`/* /index.html 200`).
  - Build command: `npm run build`
  - Build output directory: `dist`
  - Set `VITE_API_BASE_URL` to your HTTPS backend API origin (and `ALLOWED_ORIGINS` on the backend to your `https://<project>.pages.dev` URL).
- **Important Architecture Note:** The backend in `server.ts` / `src/server/routes/*.ts` currently uses Express 4, Multer, and `node-postgres` (`pg` TCP connections), which require a Node.js runtime (e.g., Render, Railway, Cloud Run, or Koyeb). To run the backend natively on **Cloudflare Pages Functions** with zero separate API server, port the 8 Express route files to Hono + Supabase HTTP/Edge APIs (`@supabase/supabase-js`). See `AUDIT_REPORT.md` Section 12 for full details.

---

## 5. Production Handover Checklist
1. Disable **Demo Mode** inside **Website CMS & Settings** and set `ENABLE_DEV_DEMO_SEED=false`.
2. Change all default administrator, principal, accountant, and staff passwords; rotate ESP32 RFID device API keys (`POST /api/rfid/devices/:id/rotate-key`).
3. Provision the ESP32 firmware exported from **RFID & Attendance -> Download ESP32 Firmware** (`/api/rfid/esp32-firmware`), replace `setInsecure()` with your production HTTPS Root CA via `setCACert(...)`, and validate campus reader handshakes.
4. Set `SCHOOL_TIMEZONE` (e.g. `Asia/Kolkata`) on the backend host so server UTC clocks do not shift attendance dates or late-arrival cutoffs.
5. Configure live provider credentials for SMTP, SMS, WhatsApp, and Fleet GPS before enabling automated external dispatches.
