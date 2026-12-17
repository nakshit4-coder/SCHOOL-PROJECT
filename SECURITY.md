# Security & Access Control Architecture

## 1. Authentication & Credential Hygiene
- **Password Hashing**: `crypto.scryptSync` with 16-byte random per-user salts and constant-time comparison (`crypto.timingSafeEqual`).
- **Session Tokens**: Server-signed HMAC-SHA256 `ris.*` tokens held strictly in JS memory (`inMemorySessionToken` in `src/lib/firebase.ts`)—never stored in `localStorage`.
- **Firebase Auth Integration**: Google Sign-In tokens are verified server-side via `firebase-admin` (`src/lib/firebase-admin.ts`).
- **Account Deactivation**: Deactivated accounts (`isActive = false`) are immediately rejected on both login and token verification middleware.
- **Route Hygiene**: Legacy duplicate `/api` admin mount removed in `server.ts`; notifications are served cleanly under `/api/notifications`.

## 2. 8-Role RBAC & Resource Ownership Scoping
- Every protected API enforces `requireAuth` + `requireRoles(...)` server-side.
- **Parents**: Strictly scoped via `getAuthorizedStudentIdsForParent(userId)` to linked children only (ledger, receipts, attendance, homework, published results, certificates, private attachments). Parent self-registration returns explicit `parent` role permissions.
- **Students**: Strictly scoped via `getStudentForUser(userId)` to their own records, own uploaded `studentDocuments`, and **published** exams/report cards only.
- **Teachers**: Strictly scoped via `getTeacherAssignments(userId)` to assigned classes and subjects across marks entry/reads, report cards, study materials, submission feedback, attendance logs, and manual attendance corrections.
- **Staff & Accountants**: `employee` and `accountant` roles are blocked from exam marks and report card PDFs; HR task status updates are restricted to managers (`super_admin`, `school_admin`, `principal`) or the assigned employee; certificate PDFs are restricted to managers or the linked student/parent.

## 3. Private File, Upload & URL Protection
- All student documents, admission uploads, UPI screenshots, and QR images are written to `private_uploads/` outside static web directories.
- `resolvePrivateFilePath` enforces `path.resolve` prefix containment to prevent `../` path traversal.
- Downloads are served exclusively through `GET /api/admin/private-file` after verifying user role and ownership.
- **Safe URL Validation**: `isSafeLinkOrAsset` validates `upiPaymentLink` (`upi:`, `https:`, `http:`) on `/api/admin/settings` and gallery `imageUrl` (`https:`, `http:`, or `/src/assets/...`) on `/api/admin/cms/gallery`, paired with frontend protocol checks in `PublicWebsite.tsx` and `AcademicsPortalsModule.tsx` to prevent `javascript:` URL execution.

## 4. Hardware & Financial Integrity
- ESP32 devices authenticate via `X-Device-Code` + `X-Device-Key` matched against SHA-256 hashes (`rfid_devices.api_key_hash`); raw keys are revealed once at registration/rotation.
- Duplicate UPI reference numbers (`upi_reference`) are blocked at both submission and approval stages inside database transactions.
- Sliding-window rate limiting (`rateLimit`) protects login, registration, password reset, and public admission forms.
