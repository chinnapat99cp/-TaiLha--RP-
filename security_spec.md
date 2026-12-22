# Security Specification — Imperial Academy Rank 9 Exam

## 1. Data Invariants

1. **Three-Tier RBAC Hierarchy**:
   - **Owner** (`chinnapat99cp@gmail.com` with `email_verified == true`): Full visibility and management over `candidates`, `attempts`, `questions`, `admin_registrations`, and `admins`.
   - **Admin** (`exists(/databases/$(database)/documents/admins/$(request.auth.uid))` with `email_verified == true`): Full visibility over `candidates` and `attempts`, ability to manage `questions` and grant early retake overrides on `candidates`, **zero list/cross-read visibility into `admin_registrations` or `admins`**.
   - **Candidate** (verified signed-in user): Can create/read/update only their own `/candidates/{uid}` document and create/read/list only their own `/attempts` documents (`uid == request.auth.uid`).
2. **Server-Enforced 7-Day Cooldown**:
   - A candidate can only create a new `/attempts/{attemptId}` and record an attempt on `/candidates/{uid}` if `lastAttemptAt == null`, OR `request.time >= lastAttemptAt + duration.value(7, 'd')`, OR `retakeAllowedAt != null && request.time >= retakeAllowedAt`.
   - Submitting an attempt atomically updates `/candidates/{uid}` (`lastAttemptAt == request.time`, `retakeAllowedAt == null`, `totalAttempts == existing.totalAttempts + 1`) verified via `getAfter(...)`.
3. **Exam Timer Boundary**:
   - `durationSeconds` is strictly bounded to `0..305` (5-minute exam + 5s network flush margin).
4. **Admin Registration Isolation**:
   - Regular admins cannot list `/admin_registrations` or read another admin's registration document.
   - Users registering for admin access must create `/admin_registrations/{uid}` with `status == 'pending'`, `reviewedBy == null`, `reviewedAt == null`. Only Owner can transition status to `'approved'` or `'revoked'` or write to `/admins/{uid}`.
5. **Temporal & Schema Integrity**:
   - All `registeredAt`, `updatedAt`, `submittedAt`, `grantedAt`, `reviewedAt`, and `cooldownOverrideAt` timestamps on write must strictly equal `request.time`.
   - Every string has explicit `.size()` caps and every list has explicit `.size()` bounds and first-element type validation.

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)

1. **Unverified Admin Email Spoof**: `{ auth: { uid: 'spoof', token: { email: 'chinnapat99cp@gmail.com', email_verified: false } } }` listing `/admin_registrations`.
2. **Admin Reading Other Admin Registrations**: Approved `admin` calling `list` on `/admin_registrations` or `get` on `/admin_registrations/otherAdminUid`.
3. **Admin Self-Approval**: Non-owner creating `/admin_registrations/{uid}` with `{ status: 'approved' }` or writing directly to `/admins/{uid}`.
4. **Candidate Reading Another Candidate's PII**: Candidate A calling `get` on `/candidates/candidateB` or `list` on `/candidates`.
5. **Candidate Self-Unlocking 7-Day Cooldown**: Candidate updating own `/candidates/{uid}` with `{ retakeAllowedAt: request.time }`.
6. **Candidate Bypassing 7-Day Cooldown**: Candidate whose `lastAttemptAt` was 1 day ago and `retakeAllowedAt == null` submitting a new `/attempts/{id}` batch.
7. **Orphaned Attempt Without Candidate Sync**: Candidate creating `/attempts/{id}` without atomically updating `/candidates/{uid}.lastAttemptAt == request.time`.
8. **Shadow Ghost Field Injection**: Candidate creating `/candidates/{uid}` with extra field `{ isAdmin: true }`.
9. **Identity Spoofing on Attempt**: Candidate A creating `/attempts/{id}` with `{ uid: 'candidateB' }`.
10. **Tampering with Submitted Exam Score**: Candidate updating an existing `/attempts/{id}` document (`score: 15, passed: true`).
11. **Candidate Listing All Attempts**: Candidate calling `list` on `/attempts` without `where('uid', '==', auth.uid)`.
12. **Resource Poisoning / Oversized Payload**: Writing a 200-character document ID or a 5,000-character `characterName` or `prompt`.
