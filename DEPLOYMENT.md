# Deployment & Environment Configuration Guide

## Environment Variables
Refer to `.env.example` (never commit secrets):
- `APP_URL` — Public HTTPS origin URL.
- `SQL_HOST`, `SQL_DB_NAME`, `SQL_ADMIN_USER`, `SQL_ADMIN_PASSWORD` — Cloud SQL PostgreSQL connection credentials.
- `SESSION_SECRET` — Strong random secret for signing `ris.*` session tokens in production.
- `VITE_GOOGLE_MAPS_API_KEY` — Google Maps JavaScript API key (`@vis.gl/react-google-maps`).
- Optional Supabase Auth & Connection Support (configure via AI Studio Secrets):
  - `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY` (server-only), `SUPABASE_JWKS_URL`
  - `DATABASE_URL` (optional PostgreSQL connection string fallback when `SQL_HOST` is unset)
- Optional Integrations (gracefully show unconfigured status when omitted):
  - `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS` (Email notifications & password resets)
  - `SMS_PROVIDER_URL`, `SMS_PROVIDER_KEY` (SMS gateway)
  - `WHATSAPP_API_URL`, `WHATSAPP_ACCESS_TOKEN` (WhatsApp Business API)
  - `GPS_PROVIDER_API_URL`, `GPS_PROVIDER_API_KEY` (Fleet GPS tracking)
  - `ENABLE_DEV_DEMO_SEED` (`false` to disable demo accounts in production)

## Database & Build Commands
```bash
npm install
npm run lint    # TypeScript validation (tsc --noEmit)
npm test        # Automated unit + HTTP/DB integration tests (vitest run — 20 tests)
npm run build   # Builds frontend SPA to dist/
npm start       # Runs production Express server on port 3000
```

## Production Handover Checklist & Honest Readiness Notes
1. Disable `Demo Mode` inside **Website CMS & Settings** (and set `ENABLE_DEV_DEMO_SEED=false`) before live parent onboarding so `/api/rfid/simulator/tap`, `/api/auth/demo-accounts`, and demo password-reset preview tokens are strictly off.
2. Rotate default seeded passwords and ESP32 RFID device API keys (`POST /api/rfid/devices/:id/rotate-key`).
3. Flash the two physical ESP32 controllers with the firmware exported from **RFID & Attendance -> Download ESP32 Firmware** (`/api/rfid/esp32-firmware`) and validate live Wi-Fi/TLS handshakes on campus hardware before marking physical hardware production-ready.
4. Provide live provider credentials for SMTP, SMS, WhatsApp, and Fleet GPS before relying on external notification or live bus tracking dispatches.
5. Configure PostgreSQL automated backups and restrict Google Maps API key HTTP referrers in Google Cloud Console.
