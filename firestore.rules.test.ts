/**
 * Dirty Dozen Security Rule Verification Cases
 * Run with Firebase Emulator Suite (`@firebase/rules-unit-testing`) when testing locally.
 */
export interface DirtyDozenCase {
  id: number;
  name: string;
  actor: 'unverifiedOwner' | 'admin' | 'candidateA';
  operation: 'get' | 'list' | 'create' | 'update';
  path: string;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_SECURITY_CASES: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Unverified owner email spoof listing admin_registrations',
    actor: 'unverifiedOwner',
    operation: 'list',
    path: 'admin_registrations',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Regular admin attempting to list admin_registrations',
    actor: 'admin',
    operation: 'list',
    path: 'admin_registrations',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Applicant self-approving admin_registration status=approved',
    actor: 'candidateA',
    operation: 'create',
    path: 'admin_registrations/candidateA',
    payload: { status: 'approved' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Candidate A reading Candidate B PII dossier',
    actor: 'candidateA',
    operation: 'get',
    path: 'candidates/candidateB',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Candidate self-unlocking 7-day cooldown via retakeAllowedAt',
    actor: 'candidateA',
    operation: 'update',
    path: 'candidates/candidateA',
    payload: { retakeAllowedAt: 'SERVER_TIMESTAMP' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Candidate submitting attempt while 7-day cooldown active',
    actor: 'candidateA',
    operation: 'create',
    path: 'attempts/att-early',
    payload: { uid: 'candidateA', score: 14, durationSeconds: 120 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Orphaned attempt created without atomic candidate.lastAttemptAt sync',
    actor: 'candidateA',
    operation: 'create',
    path: 'attempts/att-orphan',
    payload: { uid: 'candidateA', score: 12 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Shadow ghost field injection (isAdmin: true) on candidate creation',
    actor: 'candidateA',
    operation: 'create',
    path: 'candidates/candidateA',
    payload: { uid: 'candidateA', isAdmin: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Identity spoofing: Candidate A submitting attempt for Candidate B',
    actor: 'candidateA',
    operation: 'create',
    path: 'attempts/att-spoof',
    payload: { uid: 'candidateB', score: 15 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Tampering with submitted attempt score (attempts are immutable)',
    actor: 'candidateA',
    operation: 'update',
    path: 'attempts/att-existing',
    payload: { score: 15, passed: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Candidate listing all attempts without uid filter',
    actor: 'candidateA',
    operation: 'list',
    path: 'attempts',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Resource poisoning: oversized 5000-char characterName',
    actor: 'candidateA',
    operation: 'update',
    path: 'candidates/candidateA',
    payload: { characterName: 'A'.repeat(5000) },
    expected: 'PERMISSION_DENIED',
  },
];
