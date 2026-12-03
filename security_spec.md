# CampusGate Security Specification (Phase 0 TDD)

## 1. Core Data Invariants
1. **Six-Role Closed Set**: Only `super_admin`, `hod`, `class_teacher`, `student`, `guardian`, and `security_guard` exist. No `principal` role exists or can be created.
2. **No Self-Assigned Privilege**: A user creating `users/{uid}` can only claim a role derived from an active verified `invitations` record matching `request.auth.token.email` (`email_verified == true`), or the bootstrapped Super Admin email (`sutardeepa470@gmail.com`). Users can never mutate their own `role` or `status`.
3. **Strict Sequential Workflow**:
   - `pending_teacher` -> (`pending_hod` | `rejected`) by assigned Class Teacher only.
   - `pending_hod` -> (`pending_guardian` | `rejected`) by HOD only.
   - `pending_guardian` -> (`approved_qr_ready` | `rejected`) by verified linked Guardian only.
   - `approved_qr_ready` -> `exited` by Security Guard only (with `gatePassTokens.exitUsed` atomic transition).
   - `exited` -> `completed` by Security Guard only (with `gatePassTokens.returnUsed` atomic transition).
   - Terminal states (`rejected`, `revoked`, `completed`, `expired`) cannot transition further (except Super Admin administrative override).
4. **Optimistic Version Locking**: Every approval/movement transition increments `version` by exactly `+1` (`incoming().version == existing().version + 1`).
5. **QR Token Secrecy & Anti-Replay**: `gatePassTokens` stores only a 64-character lowercase hex SHA-256 `tokenHash` and never stores plaintext tokens or student PII. Only Security Guards can transition `exitUsed` (`false -> true`) and `returnUsed` (`false -> true`, strictly requiring `exitUsed == true` first).
6. **Temporal Integrity**: Creation and update timestamps (`createdAt`, `updatedAt`, `decidedAt`) are validated against `request.time`.
7. **PII Isolation**: Students read only their own `students`, `gatePassRequests`, and `notifications`; Guardians read only linked students and requests; Guards read active/exited pass verification metadata without full student directory scraping.
8. **Immutable Audit Trail**: `auditLogs` and `gatePassApprovals` and `gateMovements` are append-only (`allow update, delete: if false;`).

## 2. "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Self-Privilege Escalation on Signup**: Uninvited user writes `users/{uid}` with `{ role: 'super_admin' }`.
2. **Principal Role Injection**: Any actor writes `users/{uid}` or `invitations/{id}` with `{ role: 'principal' }`.
3. **Self-Role Mutation**: Student updates `users/{uid}` changing `role` from `'student'` to `'hod'`.
4. **Shadow Field Injection**: Student creates `gatePassRequests/{id}` with extra ghost field `{ isApprovedOverride: true }`.
5. **Stage Shortcutting**: Student creates `gatePassRequests/{id}` with initial `status: 'approved_qr_ready'` instead of `'pending_teacher'`.
6. **Student Self-Approval**: Student updates `gatePassRequests/{id}` from `'pending_teacher'` to `'pending_hod'`.
7. **HOD Bypassing Class Teacher**: HOD approves a request still in `'pending_teacher'` directly to `'pending_guardian'`.
8. **Return-Before-Exit Fraud**: Security Guard updates `gatePassTokens/{id}` setting `returnUsed: true` while `exitUsed == false`.
9. **Duplicate Exit Replay**: Security Guard updates `gatePassTokens/{id}` when `exitUsed == true` and `status == 'exited'`.
10. **Terminal State Tampering**: Teacher or Student updates a `'rejected'` gate pass back to `'pending_hod'`.
11. **Timestamp Spoofing**: Client submits `gatePassRequests/{id}` with backdated `createdAt` not matching `request.time`.
12. **Audit Log Erasure**: Any user (even Super Admin) attempts `delete` or `update` on `auditLogs/{id}` or `gateMovements/{id}`.
