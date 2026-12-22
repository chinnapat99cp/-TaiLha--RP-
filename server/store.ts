import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_QUESTIONS } from '../src/data/questions.ts';
import type {
  AdminRegistration,
  CandidateProfile,
  ExamAttempt,
  ExamQuestion,
  QuestionCategory,
  UserRole,
} from '../src/types.ts';
import { COOLDOWN_MS, EXAM_DURATION_SECONDS, OWNER_EMAIL } from '../src/types.ts';
import type { DiscordUserIdentity } from './oauthHelpers.ts';
import { hashPasscodeScrypt, verifyPasscodeScrypt } from './oauthHelpers.ts';

export interface StoredAdminSecurityConfig {
  codeHash: string;
  version: number;
  updatedBy: string;
  updatedAtMs: number;
}

export interface StoredAdminRole {
  uid: string;
  discordUsername: string;
  email: string;
  grantedBy: string;
  grantedAtMs: number;
}

interface AcademyStoreData {
  candidates: Record<string, CandidateProfile>;
  attempts: ExamAttempt[];
  admins: Record<string, StoredAdminRole>;
  adminRegistrations: Record<string, AdminRegistration>;
  adminSecurity: StoredAdminSecurityConfig | null;
  questions: ExamQuestion[];
  questionsCustomized: boolean;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.join(DATA_DIR, 'academy-store.json');

function clampString(val: unknown, max: number): string {
  return String(val ?? '').trim().slice(0, max);
}

function createInitialStore(): AcademyStoreData {
  return {
    candidates: {},
    attempts: [],
    admins: {},
    adminRegistrations: {},
    adminSecurity: null,
    questions: DEFAULT_QUESTIONS.map((q) => ({ ...q, choices: [...q.choices] })),
    questionsCustomized: false,
  };
}

let cachedStore: AcademyStoreData | null = null;

function loadStore(): AcademyStoreData {
  if (cachedStore) return cachedStore;
  try {
    if (fs.existsSync(STORE_PATH)) {
      const raw = fs.readFileSync(STORE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as Partial<AcademyStoreData>;
      cachedStore = {
        candidates: parsed.candidates && typeof parsed.candidates === 'object' ? parsed.candidates : {},
        attempts: Array.isArray(parsed.attempts) ? parsed.attempts : [],
        admins: parsed.admins && typeof parsed.admins === 'object' ? parsed.admins : {},
        adminRegistrations:
          parsed.adminRegistrations && typeof parsed.adminRegistrations === 'object'
            ? parsed.adminRegistrations
            : {},
        adminSecurity: parsed.adminSecurity ?? null,
        questions:
          Array.isArray(parsed.questions) && parsed.questions.length > 0
            ? parsed.questions
            : DEFAULT_QUESTIONS.map((q) => ({ ...q, choices: [...q.choices] })),
        questionsCustomized: Boolean(parsed.questionsCustomized),
      };
      return cachedStore;
    }
  } catch (err) {
    console.error('Failed to read academy store, initializing fresh store:', err);
  }
  cachedStore = createInitialStore();
  return cachedStore;
}

function persistStore(store: AcademyStoreData): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpPath = `${STORE_PATH}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), 'utf8');
  fs.renameSync(tmpPath, STORE_PATH);
}

export function isOwnerIdentity(user: DiscordUserIdentity): boolean {
  const configuredOwnerId = (process.env['OWNER_DISCORD_ID'] || '').trim();
  if (configuredOwnerId && user.id === configuredOwnerId) {
    return true;
  }
  return (
    user.emailVerified &&
    Boolean(user.email) &&
    user.email.toLowerCase() === OWNER_EMAIL.toLowerCase()
  );
}

export function resolveDiscordUserRole(user: DiscordUserIdentity): UserRole {
  if (isOwnerIdentity(user)) return 'owner';
  const store = loadStore();
  if (store.admins[user.id]) return 'admin';
  return 'candidate';
}

export function syncDiscordMemberOnLogin(user: DiscordUserIdentity): CandidateProfile | null {
  const store = loadStore();
  const existing = store.candidates[user.id];
  const now = Date.now();
  const displayName = clampString(user.globalName || user.username || 'สมาชิก Discord', 80);

  if (existing) {
    const updated: CandidateProfile = {
      ...existing,
      email: clampString(user.email, 254),
      discordId: user.id,
      discordUsername: clampString(user.username, 80),
      discordGlobalName: user.globalName ? clampString(user.globalName, 80) : null,
      discordAvatarUrl: user.avatarUrl ?? null,
      syncedAtMs: now,
      updatedAtMs: now,
    };
    store.candidates[user.id] = updated;
    persistStore(store);
    return updated;
  }

  // Do not auto-enroll the Owner into the candidate roster unless they register manually
  if (isOwnerIdentity(user)) {
    return null;
  }

  const created: CandidateProfile = {
    uid: user.id,
    email: clampString(user.email, 254),
    discordId: user.id,
    discordUsername: clampString(user.username, 80),
    discordGlobalName: user.globalName ? clampString(user.globalName, 80) : null,
    discordAvatarUrl: user.avatarUrl ?? null,
    characterName: displayName,
    rankTitle: 'สมาชิก',
    registeredAtMs: now,
    updatedAtMs: now,
    syncedAtMs: now,
    lastAttemptAtMs: null,
    retakeAllowedAtMs: null,
    cooldownOverrideBy: null,
    cooldownOverrideAtMs: null,
    totalAttempts: 0,
    bestScore: 0,
    hasPassed: false,
  };
  store.candidates[user.id] = created;
  persistStore(store);
  return created;
}

export function getCandidateByUid(uid: string): CandidateProfile | null {
  const store = loadStore();
  return store.candidates[uid] ?? null;
}

export function upsertCandidateProfile(
  user: DiscordUserIdentity,
  characterName: string,
  rankTitle: string
): CandidateProfile {
  const store = loadStore();
  const now = Date.now();
  const cleanName = clampString(characterName || user.globalName || user.username || 'สมาชิก', 80);
  const cleanRank = clampString(rankTitle || 'สมาชิก', 80);
  const existing = store.candidates[user.id];

  const saved: CandidateProfile = existing
    ? {
        ...existing,
        email: clampString(user.email, 254),
        discordId: user.id,
        discordUsername: clampString(user.username, 80),
        discordGlobalName: user.globalName ? clampString(user.globalName, 80) : null,
        discordAvatarUrl: user.avatarUrl ?? null,
        characterName: cleanName,
        rankTitle: cleanRank,
        updatedAtMs: now,
        syncedAtMs: now,
      }
    : {
        uid: user.id,
        email: clampString(user.email, 254),
        discordId: user.id,
        discordUsername: clampString(user.username, 80),
        discordGlobalName: user.globalName ? clampString(user.globalName, 80) : null,
        discordAvatarUrl: user.avatarUrl ?? null,
        characterName: cleanName,
        rankTitle: cleanRank,
        registeredAtMs: now,
        updatedAtMs: now,
        syncedAtMs: now,
        lastAttemptAtMs: null,
        retakeAllowedAtMs: null,
        cooldownOverrideBy: null,
        cooldownOverrideAtMs: null,
        totalAttempts: 0,
        bestScore: 0,
        hasPassed: false,
      };

  store.candidates[user.id] = saved;
  persistStore(store);
  return saved;
}

export function isCandidateEligibleNow(
  profile: CandidateProfile | null,
  nowMs = Date.now()
): boolean {
  if (!profile || profile.lastAttemptAtMs === null) return true;
  if (profile.retakeAllowedAtMs !== null) {
    return nowMs >= profile.retakeAllowedAtMs;
  }
  return nowMs >= profile.lastAttemptAtMs + COOLDOWN_MS;
}

export function getPublicQuestions(): { questions: ExamQuestion[]; customized: boolean } {
  const store = loadStore();
  return {
    questions: store.questions.map((q) => ({ ...q, choices: [...q.choices] })),
    customized: store.questionsCustomized,
  };
}

export function getPassThresholdForCount(total: number): number {
  if (total <= 0) return 1;
  return Math.ceil(total * (11 / 15));
}

export function submitExamAttemptServer(params: {
  user: DiscordUserIdentity;
  answers: (number | null)[];
  durationSeconds: number;
  timedOut: boolean;
}): { attempt: ExamAttempt; updatedProfile: CandidateProfile } {
  const { user, answers, durationSeconds, timedOut } = params;
  const store = loadStore();
  const now = Date.now();

  let profile = store.candidates[user.id];
  if (!profile) {
    profile = upsertCandidateProfile(
      user,
      user.globalName || user.username || 'สมาชิก',
      'สมาชิก'
    );
  }

  if (!isCandidateEligibleNow(profile, now)) {
    throw new Error('COOLDOWN_ACTIVE');
  }

  const questions = store.questions;
  const normalizedAnswers: (number | null)[] = questions.map((_, idx) => {
    const val = answers[idx];
    return typeof val === 'number' && Number.isInteger(val) && val >= 0 ? val : null;
  });

  const score = questions.reduce<number>(
    (acc, q, idx) => (normalizedAnswers[idx] === q.correctIndex ? acc + 1 : acc),
    0
  );
  const passThreshold = getPassThresholdForCount(questions.length);
  const passed = score >= passThreshold;
  const clampedDuration = Math.max(
    0,
    Math.min(EXAM_DURATION_SECONDS, Math.round(Number.isFinite(durationSeconds) ? durationSeconds : 0))
  );

  const attemptId = `att-${user.id.slice(-8)}-${now}`;
  const decreeSeq = String((profile.totalAttempts + 1) * 100 + (now % 97)).padStart(4, '0');
  const decreeNumber = `กจ-${decreeSeq}`;

  const attempt: ExamAttempt = {
    id: attemptId,
    uid: user.id,
    email: profile.email,
    discordUsername: profile.discordUsername,
    decreeNumber,
    candidateName: profile.characterName,
    answers: normalizedAnswers,
    correctIndices: questions.map((q) => q.correctIndex),
    questionIds: questions.map((q) => q.id),
    questionsSnapshot: questions.map((q) => ({ ...q, choices: [...q.choices] })),
    score,
    totalQuestions: questions.length,
    passed,
    durationSeconds: clampedDuration,
    timedOut: Boolean(timedOut),
    submittedAt: new Date(now).toISOString(),
    submittedAtMs: now,
  };

  const updatedProfile: CandidateProfile = {
    ...profile,
    lastAttemptAtMs: now,
    retakeAllowedAtMs: null,
    cooldownOverrideBy: null,
    cooldownOverrideAtMs: null,
    totalAttempts: profile.totalAttempts + 1,
    bestScore: Math.max(profile.bestScore, score),
    hasPassed: profile.hasPassed || passed,
    updatedAtMs: now,
  };

  store.candidates[user.id] = updatedProfile;
  store.attempts.unshift(attempt);
  persistStore(store);
  return { attempt, updatedProfile };
}

export function getAttemptsByUid(uid: string): ExamAttempt[] {
  const store = loadStore();
  return store.attempts
    .filter((a) => a.uid === uid)
    .sort((a, b) => b.submittedAtMs - a.submittedAtMs);
}

export function listAllCandidates(): CandidateProfile[] {
  const store = loadStore();
  return Object.values(store.candidates).sort((a, b) => b.registeredAtMs - a.registeredAtMs);
}

export function listAllAttempts(): ExamAttempt[] {
  const store = loadStore();
  return [...store.attempts].sort((a, b) => b.submittedAtMs - a.submittedAtMs);
}

export function overrideCandidateCooldownServer(params: {
  targetUid: string;
  actorLabel: string;
  mode: 'now' | 'custom' | 'reset';
  customDateMs?: number;
}): CandidateProfile {
  const { targetUid, actorLabel, mode, customDateMs } = params;
  const store = loadStore();
  const existing = store.candidates[targetUid];
  if (!existing) {
    throw new Error('CANDIDATE_NOT_FOUND');
  }

  const now = Date.now();
  const updated: CandidateProfile =
    mode === 'now'
      ? {
          ...existing,
          retakeAllowedAtMs: now,
          cooldownOverrideBy: clampString(actorLabel, 254),
          cooldownOverrideAtMs: now,
          updatedAtMs: now,
        }
      : mode === 'custom' && typeof customDateMs === 'number' && Number.isFinite(customDateMs)
        ? {
            ...existing,
            retakeAllowedAtMs: customDateMs,
            cooldownOverrideBy: clampString(actorLabel, 254),
            cooldownOverrideAtMs: now,
            updatedAtMs: now,
          }
        : {
            ...existing,
            retakeAllowedAtMs: null,
            cooldownOverrideBy: null,
            cooldownOverrideAtMs: null,
            updatedAtMs: now,
          };

  store.candidates[targetUid] = updated;
  persistStore(store);
  return updated;
}

export function deleteAttemptServer(attemptId: string): boolean {
  const store = loadStore();
  const before = store.attempts.length;
  store.attempts = store.attempts.filter((a) => a.id !== attemptId);
  if (store.attempts.length !== before) {
    persistStore(store);
    return true;
  }
  return false;
}

export function saveQuestionsServer(rawQuestions: ExamQuestion[], customized = true): ExamQuestion[] {
  const store = loadStore();
  const normalized: ExamQuestion[] = rawQuestions
    .slice(0, 100)
    .map((q, idx) => {
      const cat: QuestionCategory =
        q.category === 'banner' || q.category === 'ethics' ? q.category : 'structure';
      const choices = (Array.isArray(q.choices) ? q.choices : [])
        .map((c) => clampString(c, 250))
        .filter(Boolean)
        .slice(0, 5);
      const safeCorrect = Math.min(
        Math.max(0, Number.isInteger(q.correctIndex) ? q.correctIndex : 0),
        Math.max(0, choices.length - 1)
      );
      return {
        id: idx + 1,
        docId: `q_${idx + 1}`,
        prompt: clampString(q.prompt, 500),
        choices,
        correctIndex: safeCorrect,
        category: cat,
      };
    })
    .filter((q) => q.prompt.length > 0 && q.choices.length >= 2);

  if (normalized.length === 0) {
    throw new Error('INVALID_QUESTIONS');
  }

  store.questions = normalized;
  store.questionsCustomized = customized;
  persistStore(store);
  return normalized;
}

export function getMyAdminRegistrationServer(uid: string): AdminRegistration | null {
  const store = loadStore();
  return store.adminRegistrations[uid] ?? null;
}

export function submitAdminRegistrationServer(params: {
  user: DiscordUserIdentity;
  displayName: string;
  positionTitle: string;
  note: string;
}): AdminRegistration {
  const { user, displayName, positionTitle, note } = params;
  const store = loadStore();
  const now = Date.now();
  const existing = store.adminRegistrations[user.id];

  const cleanName = clampString(displayName || user.globalName || user.username || 'ผู้ขอสิทธิ์ผู้ดูแล', 80);
  const cleanPos = clampString(positionTitle || 'ผู้คุมสอบสำนักศึกษาหลวง', 80);
  const cleanNote = clampString(note, 300);

  if (existing && existing.status !== 'pending') {
    return existing;
  }

  const saved: AdminRegistration = existing
    ? {
        ...existing,
        displayName: cleanName,
        positionTitle: cleanPos,
        note: cleanNote,
        discordUsername: clampString(user.username, 80),
        updatedAtMs: now,
      }
    : {
        uid: user.id,
        email: clampString(user.email, 254),
        discordUsername: clampString(user.username, 80),
        displayName: cleanName,
        positionTitle: cleanPos,
        note: cleanNote,
        status: 'pending',
        registeredAtMs: now,
        updatedAtMs: now,
        reviewedBy: null,
        reviewedAtMs: null,
      };

  store.adminRegistrations[user.id] = saved;
  persistStore(store);
  return saved;
}

export function listAllAdminRegistrationsServer(): AdminRegistration[] {
  const store = loadStore();
  return Object.values(store.adminRegistrations).sort(
    (a, b) => b.registeredAtMs - a.registeredAtMs
  );
}

export function listApprovedAdminUidsServer(): string[] {
  const store = loadStore();
  return Object.keys(store.admins);
}

export function appointAdminServer(params: {
  targetUid: string;
  ownerLabel: string;
  positionTitle?: string;
}): void {
  const { targetUid, ownerLabel, positionTitle } = params;
  const store = loadStore();
  const now = Date.now();
  const cand = store.candidates[targetUid];
  const existingReg = store.adminRegistrations[targetUid];

  if (!cand && !existingReg) {
    throw new Error('MEMBER_NOT_FOUND');
  }

  const email = cand?.email ?? existingReg?.email ?? '';
  const discordUsername = cand?.discordUsername ?? existingReg?.discordUsername ?? '';
  const displayName =
    existingReg?.displayName || cand?.characterName || discordUsername || 'ผู้ดูแลระบบ';
  const cleanOwner = clampString(ownerLabel, 254);

  store.admins[targetUid] = {
    uid: targetUid,
    discordUsername,
    email,
    grantedBy: cleanOwner,
    grantedAtMs: now,
  };

  store.adminRegistrations[targetUid] = existingReg
    ? {
        ...existingReg,
        status: 'approved',
        positionTitle: clampString(
          positionTitle || existingReg.positionTitle || 'ผู้ดูแลระบบ (แต่งตั้งโดยเจ้าของ)',
          80
        ),
        reviewedBy: cleanOwner,
        reviewedAtMs: now,
        updatedAtMs: now,
      }
    : {
        uid: targetUid,
        email,
        discordUsername,
        displayName: clampString(displayName, 80),
        positionTitle: clampString(positionTitle || 'ผู้ดูแลระบบ (แต่งตั้งโดยเจ้าของ)', 80),
        note: 'ได้รับการแต่งตั้งจากเจ้าของระบบโดยตรง',
        status: 'approved',
        registeredAtMs: now,
        updatedAtMs: now,
        reviewedBy: cleanOwner,
        reviewedAtMs: now,
      };

  persistStore(store);
}

export function revokeAdminServer(targetUid: string, ownerLabel: string): void {
  const store = loadStore();
  const now = Date.now();
  const cleanOwner = clampString(ownerLabel, 254);

  delete store.admins[targetUid];
  const existingReg = store.adminRegistrations[targetUid];
  if (existingReg) {
    store.adminRegistrations[targetUid] = {
      ...existingReg,
      status: 'revoked',
      reviewedBy: cleanOwner,
      reviewedAtMs: now,
      updatedAtMs: now,
    };
  }
  persistStore(store);
}

export function getAdminSecurityMeta(): {
  configured: boolean;
  version: number | null;
  updatedBy: string | null;
  updatedAtMs: number | null;
} {
  const store = loadStore();
  if (!store.adminSecurity) {
    return { configured: false, version: null, updatedBy: null, updatedAtMs: null };
  }
  return {
    configured: true,
    version: store.adminSecurity.version,
    updatedBy: store.adminSecurity.updatedBy,
    updatedAtMs: store.adminSecurity.updatedAtMs,
  };
}

export function saveAdminPasscodeServer(
  rawCode: string,
  ownerLabel: string
): { configured: boolean; version: number; updatedBy: string; updatedAtMs: number } {
  const trimmed = rawCode.trim();
  if (trimmed.length < 4 || trimmed.length > 64) {
    throw new Error('INVALID_PASSCODE_LENGTH');
  }
  const store = loadStore();
  const now = Date.now();
  const nextVersion = (store.adminSecurity?.version ?? 0) + 1;
  const cleanOwner = clampString(ownerLabel, 254);

  store.adminSecurity = {
    codeHash: hashPasscodeScrypt(trimmed),
    version: nextVersion,
    updatedBy: cleanOwner,
    updatedAtMs: now,
  };
  persistStore(store);

  return {
    configured: true,
    version: nextVersion,
    updatedBy: cleanOwner,
    updatedAtMs: now,
  };
}

export function verifyAdminPasscodeServer(
  rawCode: string
): { ok: boolean; version: number | null; reason?: string } {
  const store = loadStore();
  if (!store.adminSecurity) {
    return { ok: false, version: null, reason: 'NOT_CONFIGURED' };
  }
  const valid = verifyPasscodeScrypt(rawCode, store.adminSecurity.codeHash);
  if (!valid) {
    return { ok: false, version: null, reason: 'MISMATCH' };
  }
  return { ok: true, version: store.adminSecurity.version };
}
