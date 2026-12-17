# Royal International School — Complete Digital Infrastructure, School ERP & RFID Attendance System

A unified full-stack web platform integrating the public school website, CMS, 8 role-based School ERP portals, integer-paise accounting and UPI verification ledger, ESP32 RFID smart gate attendance infrastructure, examinations, constraint-based timetable solver, HR, transport, and PDF/Excel document generation.

## Core Modules
- **Public School Website & CMS**: Home, About, Vision & Mission, Principal's Message, Academic Programmes, Facilities/Labs/Library/Sports, Events, Announcements, Downloads, Admissions Enquiry, Online Application + Status Tracker, and interactive Google Maps campus integration (`@vis.gl/react-google-maps`).
- **8 Role-Based Portals**: Super Administrator, School Administrator, Principal, Accountant, Teacher, Parent (mobile-first multi-child switcher), Student, and Employee / HR.
- **Accounting & Fee Management**: Configurable fee components/structures, UPI QR/link proof submissions with mandatory Accountant verification, duplicate UTR prevention, offline Cash/UPI/Cheque (cleared/pending/bounced), PDF receipts (`pdfkit`), refunds, bank CSV reconciliation, and ExcelJS exports.
- **RFID Attendance Infrastructure**: 2+ ESP32 reader/writer devices with per-device SHA-256 API keys, heartbeat monitoring, single-tap & offline batch sync, 120s duplicate-tap cooldown, late arrival detection, audited manual corrections, development simulator, and downloadable `.ino` firmware.
- **Academics, HR & Operations**: Examinations & unpublished-result gating, PDF report cards, automated constraint-based timetable solver, employee leave/task management, transport fleet/route allocation, and numbered PDF certificates (Bonafide, TC, Character).

## Tech Stack
- **Frontend**: React 19, TypeScript, Vite 8, Tailwind CSS v4, Recharts, Lucide Icons, `@vis.gl/react-google-maps`
- **Backend**: Node.js, Express 4 (`server.ts`), Zod validation, Multer private uploads, `pdfkit`, `exceljs`
- **Database**: Cloud SQL PostgreSQL + Drizzle ORM (`src/db/schema.ts`)
- **Authentication**: Firebase Auth (Google Sign-In) + Server-signed HMAC-SHA256 `ris.*` sessions with `scrypt` password hashing

## Quick Start
```bash
npm install
npm run dev      # Starts Express + Vite on port 3000
npm run lint     # TypeScript check
npm run build    # Production Vite build
npm test         # Vitest suite
```

See `DEPLOYMENT.md`, `TESTING.md`, and `PROJECT_PROGRESS.md` for full setup and verification records.
