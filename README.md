# CampusGate

**A digital gate-pass management system for SES Polytechnic College, Solapur.**

CampusGate is a role-based web application concept for digitising student gate-pass requests, sequential approvals, guardian confirmation and campus exit/return tracking.

> **Project status:** Under active development. The current frontend approval service still performs approval decisions directly through the Firestore client SDK. A callable Cloud Function named **processGatePassDecision** exists in the backend, but the current frontend service is not yet wired to it. HOD approval/rejection has an outstanding Firestore **permission-denied** issue. Do not use this version with real student data or treat it as production-ready until the approval flow, security rules and emulator tests have been verified.

---

## Contents

- [Project overview](#project-overview)
- [Features](#features)
- [Approval workflow](#approval-workflow)
- [User roles](#user-roles)
- [Technology stack](#technology-stack)
- [Architecture](#architecture)
- [Firestore data model](#firestore-data-model)
- [Getting started](#getting-started)
- [Firebase configuration](#firebase-configuration)
- [Run locally](#run-locally)
- [Build and tests](#build-and-tests)
- [Deployment](#deployment)
- [Security notes](#security-notes)
- [Known limitations](#known-limitations)
- [Project structure](#project-structure)
- [Contributing](#contributing)

## Project overview

Traditional paper-based gate-pass processes can make it difficult to track requests, approvals and student movement. CampusGate aims to provide one digital workflow for students, academic staff, guardians and campus security.

The application is scoped to the Computer Technology department (CO) at SES Polytechnic College, Solapur, with support for semesters 1–6 and divisions A and B.

## Features

The repository currently includes code for:

- Role-aware application workspaces for six user roles.
- Student gate-pass request submission.
- Sequential Class Teacher, HOD and Guardian approval stages.
- Approval and rejection remarks.
- Gate-pass status and timeline views.
- QR pass generation and token-related utilities.
- Security-guard scanning and gate movement workflows.
- Notifications and notification-delivery records.
- CSV-related validation utilities.
- Firebase Authentication and Cloud Firestore integration.
- Progressive Web App (PWA) configuration.
- Firestore security rules and composite indexes.
- Firebase Cloud Functions backend code.

Feature presence in the source code does not by itself mean that every workflow has passed integration testing. See [Known limitations](#known-limitations).

## Approval workflow

The intended sequential workflow is:

~~~text
Student submits request
        |
        v
Class Teacher review
   |             |
 Approve       Reject
   |
   v
HOD review
   |             |
 Approve       Reject
   |
   v
Guardian confirmation
   |             |
 Approve       Reject
   |
   v
QR pass becomes available
   |
   v
Security Guard verifies pass
   |
   v
Exit recorded -> Return recorded -> Pass completed
~~~

Typical status transitions represented in the application:

| Stage | On approval | On rejection |
|---|---|---|
| Student submission | **pending_teacher** | — |
| Class Teacher | **pending_hod** | **rejected** |
| HOD | **pending_guardian** | **rejected** |
| Guardian | **approved_qr_ready** | **rejected** |
| Gate movement | **exited** then **completed** | — |

The application also models stages such as **class_teacher**, **hod**, **guardian**, **qr_active**, **exited** and **closed**. The exact transition must be enforced by the backend and Firestore rules, not just by the UI.

## User roles

| Role | Intended responsibility |
|---|---|
| **super_admin** | Manage system-level configuration and user access |
| **hod** | Review and decide requests forwarded by the Class Teacher |
| **class_teacher** | Review requests for assigned students/classes |
| **student** | Submit and track personal gate-pass requests |
| **guardian** | Confirm or reject linked student requests |
| **security_guard** | Verify QR passes and record exit/return movement |

Access must be validated against the authenticated user's current Firestore user record and the relevant resource. Hiding a button in the frontend is not an authorization control.

## Technology stack

| Layer | Technologies |
|---|---|
| Frontend | React 19, TypeScript, Vite |
| Styling and UI | Tailwind CSS, Lucide React, Motion |
| Routing and forms | React Router, React Hook Form, Zod |
| Backend services | Firebase Cloud Functions (Node.js 20) |
| Authentication | Firebase Authentication |
| Database | Cloud Firestore |
| Notifications | Firebase Cloud Messaging |
| QR and scanning | qrcode, html5-qrcode, Web Crypto utilities |
| PWA | vite-plugin-pwa |
| Testing | Vitest |

## Architecture

### Frontend

The React application lives in **src/**. Firebase initialization is centralised in **src/lib/firebase.ts**. Service modules under **src/services/** handle operations such as gate-pass requests, audit records and notifications.

### Firebase backend

The **functions/** directory contains Firebase Cloud Functions v2 code. The backend includes callable functions for user-role administration, student invitations, gate-pass decisions and QR scan verification.

**Important current integration gap:** **src/services/gatePassService.ts** currently uses the Firestore client SDK's **runTransaction()** for **processSequentialDecision()**. The frontend does not currently invoke the backend callable **processGatePassDecision**. The callable function's presence must not be mistaken for an active frontend integration.

### Firestore

Firestore rules are defined in **firestore.rules**, and composite indexes are defined in **firestore.indexes.json**. The rules use a default-deny approach and role/status checks based on user documents.

## Firestore data model

The project uses the following collections:

- **institutions**
- **academicYears**
- **branches**
- **semesters**
- **divisions**
- **users**
- **invitations**
- **students**
- **guardians**
- **studentGuardians**
- **teacherAssignments**
- **gatePassRequests**
- **gatePassApprovals**
- **gatePassTokens**
- **gateMovements**
- **attendanceRecords**
- **notifications**
- **notificationDeliveries**
- **auditLogs**
- **systemSettings**

A gate-pass request includes workflow fields such as **status**, **currentStage**, **version**, **lastActionByUid**, timestamps and student/guardian references. Refer to the TypeScript types and Firestore rules for the current field definitions.

## Getting started

### Prerequisites

- Node.js compatible with the versions used by the project.
- npm (or Bun, if using the committed bun.lock).
- Firebase CLI.
- A Firebase project with Authentication, Cloud Firestore and the required Cloud Functions configuration enabled.

### Clone the repository

~~~bash
git clone https://github.com/prathameshsutar140/Campgate.git
cd Campgate
~~~

### Install dependencies

~~~bash
npm install
cd functions
npm install
cd ..
~~~

## Firebase configuration

The frontend imports Firebase settings from **firebase-applet-config.json**. The checked-in configuration currently identifies the Firebase project as **substantial-handbook-46lcq** and uses the named Firestore database configured in **firebase.json**.

Before deploying, verify that this is the Firebase project and database you intend to use. Do not assume that the Firebase project selected in your local CLI is the same one used by the frontend.

The repository's **.env.example** documents these variables:

| Variable | Purpose |
|---|---|
| **GEMINI_API_KEY** | Gemini API key if the optional AI integration is used |
| **APP_URL** | Hosted application URL |
| **VITE_FIREBASE_VAPID_KEY** | Optional Firebase Web Push VAPID public key |
| **VITE_FIREBASE_APP_CHECK_SITE_KEY** | Optional App Check reCAPTCHA site key |
| **VITE_USE_CLOUD_FUNCTIONS** | Present in the example environment file; it does not currently switch the gate-pass decision service to callable Functions |
| **QR_SIGNING_SECRET** | Server-side Cloud Functions secret; never expose it with a VITE_ prefix |

Create a local environment file from the example when needed:

~~~bash
cp .env.example .env
~~~

Do not commit real API keys, service-account files, private signing secrets or production credentials. The QR signing secret must be configured as a Firebase Functions secret and bound to every function that reads it. Confirm the current Functions implementation's secret configuration before deploying QR-related functions.

## Run locally

Start the Vite development server:

~~~bash
npm run dev
~~~

Vite is configured to serve on port **3000**. Open:

~~~text
http://localhost:3000
~~~

Some Firebase features require a correctly configured Firebase project and authorized authentication domain.

## Build and tests

Run the available project scripts:

~~~bash
# TypeScript type-check (the package script named "lint" runs tsc, not ESLint)
npm run lint

# Vitest test suite
npm test

# Production frontend build
npm run build

# Preview the production build locally
npm run preview
~~~

The repository also contains an ESLint configuration. The **lint** npm script currently does not invoke ESLint; it runs **tsc --noEmit**.

For security-sensitive changes, add and run Firebase Emulator Suite tests with **@firebase/rules-unit-testing**. Tests should cover role authorization, valid and invalid workflow transitions, version conflicts, approval-history writes, guardian linkage and QR replay protection.

## Deployment

### 1. Select the intended Firebase project

Install and authenticate the Firebase CLI, then select the project explicitly:

~~~bash
firebase login
firebase projects:list
firebase use --add
~~~

Choose the project that matches **firebase-applet-config.json**, or update the frontend Firebase configuration and deployment target together if migrating to another project.

### 2. Deploy Firestore rules and indexes

Review the rules and indexes first, then deploy:

~~~bash
firebase deploy --only firestore:rules,firestore:indexes
~~~

### 3. Build and deploy Cloud Functions

~~~bash
cd functions
npm install
npm run build
cd ..
firebase deploy --only functions
~~~

Configure required Functions secrets using Firebase's secret-management flow. Verify that each function that reads a secret explicitly declares/binds it in its runtime configuration.

### 4. Deploy the frontend

For Vercel:

1. Import **prathameshsutar140/Campgate**.
2. Select the Vite framework preset.
3. Set the build command to **npm run build**.
4. Set the output directory to **dist**.
5. Configure the required frontend environment variables.
6. Add the deployed domain to Firebase Authentication's authorized domains.

Do not enable a production rollout until the HOD, Class Teacher, Guardian and QR workflows pass end-to-end tests against the deployed Firebase project.

## Security notes

- Keep Firestore rules default-deny.
- Never grant broad client-side write access to gate-pass, approval, token or audit collections.
- Treat all client-provided role, UID, status and version values as untrusted input.
- Enforce authorization and valid state transitions on the trusted backend.
- Use server-side timestamps for security-sensitive records.
- Keep QR signing secrets on the server; never put them in frontend environment variables.
- Test both allowed and denied access paths with the Firebase Emulator Suite.
- Use fictional accounts and data during development and testing.

## Known limitations

1. **HOD approval/rejection:** The repository has an outstanding **Missing or insufficient permissions** issue for HOD updates to **gatePassRequests**. The exact failing deployed rule/transaction condition has not yet been conclusively reproduced with Firebase Emulator tests.
2. **Callable integration:** The backend callable **processGatePassDecision** exists, but the current frontend approval service still performs a direct Firestore transaction. These are not yet a single connected approval path.
3. **Deployment verification:** Source files in GitHub do not prove which Firestore rules or Functions version is currently deployed. Verify the active Firebase project and deployed configuration before testing.
4. **Production readiness:** No claim is made here that the complete application has passed production security, load, privacy or end-to-end testing.

## Project structure

~~~text
Campgate/
├── functions/
│   └── src/
│       └── index.ts          # Firebase Cloud Functions
├── public/                   # Static and PWA assets
├── src/
│   ├── components/            # React UI components
│   ├── services/              # Firebase and application services
│   ├── lib/                   # Firebase setup and shared utilities
│   ├── hooks/                 # React hooks
│   └── ...                    # App, contexts, types and tests
├── firestore.rules            # Firestore security rules
├── firestore.indexes.json     # Firestore composite indexes
├── firebase.json              # Firebase deployment configuration
├── firebase-applet-config.json
├── package.json
├── vite.config.ts
└── README.md
~~~

## Contributing

1. Create a feature branch.
2. Make a focused change and explain its purpose.
3. Run type-checking, tests and a production build.
4. For authorization or workflow changes, add Firebase Emulator tests.
5. Open a pull request describing the changed files, test evidence and deployment impact.

---

## Project information

**Repository:** [github.com/prathameshsutar140/Campgate](https://github.com/prathameshsutar140/Campgate)  
**Institution context:** SES Polytechnic College, Solapur, Maharashtra, India  
**Department scope:** Computer Technology (CO)

Built as a digital campus workflow project.
