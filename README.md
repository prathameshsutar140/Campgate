# CampusGate — Digital Gate Pass Management System

**Institution:** SES Polytechnic College, Solapur, Maharashtra, India  
**Department:** Computer Technology (`CO`), Semesters 1–6, Divisions A & B  
**Stack:** React + TypeScript + Vite + Tailwind CSS + PWA + Firebase (Auth, Cloud Firestore, Cloud Functions, FCM, App Check)

---

## Architecture & Workflow

CampusGate enforces a strict sequential, non-conflicting approval workflow with **six roles** (`super_admin`, `hod`, `class_teacher`, `student`, `guardian`, `security_guard` — no Principal role exists):

1. **Student** submits a gate pass request (`status: pending_teacher`, `version: 1`).
2. **Assigned Class Teacher** approves (`pending_hod`) or rejects (`rejected`).
3. **HOD (Computer Technology)** approves (`pending_guardian`) or rejects (`rejected`).
4. **Registered Linked Parent / Guardian** confirms (`approved_qr_ready`) or rejects (`rejected`).
5. **Cryptographic QR Issuance**: Only after all three approvals are committed, a 32-byte random opaque token is generated, hashed with SHA-256 (`tokenHash`), and stored in `gatePassTokens` without plaintext secrets or student PII.
6. **Security Guard Live Scan**: Verifies the QR token online via atomic Firestore transaction (`verifyAndRecordGateScan`), records `exit` with server timestamps, alerts the Parent/Guardian, and later closes the pass on `return` (blocking duplicate scans, expired/revoked tokens, and return-before-exit).

---

## Firestore Collections (20)

`institutions`, `academicYears`, `branches`, `semesters`, `divisions`, `users`, `invitations`, `students`, `guardians`, `studentGuardians`, `teacherAssignments`, `gatePassRequests`, `gatePassApprovals`, `gatePassTokens`, `gateMovements`, `attendanceRecords`, `notifications`, `notificationDeliveries`, `auditLogs`, `systemSettings`.

---

## Deployment Instructions

### 1. Firebase Console & Providers
1. Open Firebase Console for your project (`substantial-handbook-46lcq` or your production Firebase project).
2. Enable **Google** and (optionally) **Email/Password** under **Authentication -> Sign-in method**.
3. Copy your Web Push **VAPID key** under **Project Settings -> Cloud Messaging** into `VITE_FIREBASE_VAPID_KEY`.
4. (Optional) Configure **App Check** with reCAPTCHA v3 and set `VITE_FIREBASE_APP_CHECK_SITE_KEY`.

### 2. Deploy Firestore Rules, Indexes & Cloud Functions
```bash
firebase deploy --only firestore:rules,firestore:indexes
cd functions && npm install && cd ..
firebase functions:secrets:set QR_SIGNING_SECRET
firebase deploy --only functions
```
Set `VITE_USE_CLOUD_FUNCTIONS="true"` after deploying Cloud Functions.

### 3. Deploy Frontend to Vercel
1. Push repository to GitHub.
2. Import repository in **Vercel** (`Framework Preset: Vite`, Build Command: `npm run build`, Output Directory: `dist`).
3. Add environment variables (`VITE_FIREBASE_VAPID_KEY`, `VITE_FIREBASE_APP_CHECK_SITE_KEY`, `VITE_USE_CLOUD_FUNCTIONS`) in Vercel Project Settings.
4. Add your Vercel domain to **Firebase Authentication -> Settings -> Authorized domains**.

---

## Testing & Verification

```bash
npm run lint          # TypeScript type-check
npx eslint firestore.rules
npm test              # Vitest suite (RBAC, QR crypto, CSV validation, rules invariants)
npm run build         # Production Vite + PWA bundle
```

### Troubleshooting
- **Camera unavailable on Guard Scanner**: Ensure the app is accessed over `https://` (or `localhost`) and grant Camera permission in Android Chrome.
- **Email/Password sign-in disabled**: Enable Email/Password in Firebase Console or sign in using Google with your invited email address.
- **SMS / Email notifications**: External SMS and Email delivery remain marked `unconfigured` until server-side provider credentials are configured inside Firebase Cloud Functions secrets.

---

## Pre-Rollout Checklist (Before Using Real Student Data)
- Obtain written authorization from SES Polytechnic College, Solapur administration.
- Confirm Computer Technology HOD and Class Teacher semester/division assignments.
- Verify Parent/Guardian email and phone numbers through official college admission records.
- Configure Firestore data retention and train campus security staff on Android PWA scanning.
- Complete a controlled pilot using fictional test accounts before official rollout.
