import { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { DEFAULT_QUESTIONS } from '../data/questions';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  AdminRegistration,
  AdminSecurityConfig,
  CandidateProfile,
  COOLDOWN_MS,
  CooldownStatus,
  EXAM_DURATION_SECONDS,
  ExamAttempt,
  ExamQuestion,
  OWNER_EMAIL,
  QuestionCategory,
  UserRole,
} from '../types';

function toMillis(val: unknown): number | null {
  if (!val) return null;
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'object' && val !== null && 'toMillis' in val) {
    const fn = (val as { toMillis?: () => number }).toMillis;
    if (typeof fn === 'function') return fn.call(val);
  }
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string') {
    const parsed = Date.parse(val);
    return Number.isNaN(parsed) ? null : parsed;
  }
  return null;
}

function clampString(val: string, max: number): string {
  return val.trim().slice(0, max);
}

function mapCandidateDoc(uid: string, data: Record<string, unknown>): CandidateProfile {
  return {
    uid,
    email: String(data.email ?? ''),
    characterName: String(data.characterName ?? ''),
    rankTitle: String(data.rankTitle ?? ''),
    registeredAtMs: toMillis(data.registeredAt) ?? Date.now(),
    updatedAtMs: toMillis(data.updatedAt) ?? Date.now(),
    lastAttemptAtMs: toMillis(data.lastAttemptAt),
    retakeAllowedAtMs: toMillis(data.retakeAllowedAt),
    cooldownOverrideBy: data.cooldownOverrideBy ? String(data.cooldownOverrideBy) : null,
    cooldownOverrideAtMs: toMillis(data.cooldownOverrideAt),
    totalAttempts: typeof data.totalAttempts === 'number' ? data.totalAttempts : 0,
    bestScore: typeof data.bestScore === 'number' ? data.bestScore : 0,
    hasPassed: Boolean(data.hasPassed),
  };
}

function mapAdminRegistrationDoc(uid: string, data: Record<string, unknown>): AdminRegistration {
  const rawStatus = String(data.status ?? 'pending');
  const status: AdminRegistration['status'] =
    rawStatus === 'approved' || rawStatus === 'revoked' ? rawStatus : 'pending';

  return {
    uid,
    email: String(data.email ?? ''),
    displayName: String(data.displayName ?? ''),
    positionTitle: String(data.positionTitle ?? ''),
    note: String(data.note ?? ''),
    status,
    registeredAtMs: toMillis(data.registeredAt) ?? Date.now(),
    updatedAtMs: toMillis(data.updatedAt) ?? Date.now(),
    reviewedBy: data.reviewedBy ? String(data.reviewedBy) : null,
    reviewedAtMs: toMillis(data.reviewedAt),
  };
}

function mapAttemptDoc(
  id: string,
  data: Record<string, unknown>,
  questionBank: ExamQuestion[]
): ExamAttempt {
  const answersRaw = Array.isArray(data.answers) ? data.answers : [];
  const answers: (number | null)[] = answersRaw.map((a) =>
    typeof a === 'number' && a >= 0 ? a : null
  );
  const correctIndices = Array.isArray(data.correctIndices)
    ? data.correctIndices.map((v) => (typeof v === 'number' ? v : 0))
    : [];
  const questionIds = Array.isArray(data.questionIds)
    ? data.questionIds.map((v) => (typeof v === 'number' ? v : 0))
    : [];

  const bankById = new Map(questionBank.map((q) => [q.id, q]));
  const questionsSnapshot: ExamQuestion[] = questionIds.map((qid, idx) => {
    const matched = bankById.get(qid) ?? DEFAULT_QUESTIONS[idx];
    if (matched) {
      return {
        ...matched,
        correctIndex: correctIndices[idx] ?? matched.correctIndex,
      };
    }
    return {
      id: qid || idx + 1,
      prompt: `คำถามข้อที่ ${idx + 1}`,
      choices: ['ตัวเลือก ก', 'ตัวเลือก ข', 'ตัวเลือก ค', 'ตัวเลือก ง'],
      correctIndex: correctIndices[idx] ?? 0,
      category: 'structure',
    };
  });

  const submittedAtMs = toMillis(data.submittedAt) ?? Date.now();
  return {
    id,
    uid: String(data.uid ?? ''),
    email: String(data.email ?? ''),
    decreeNumber: String(data.decreeNumber ?? 'กจ-0000'),
    candidateName: String(data.candidateName ?? 'ผู้เข้าสอบ'),
    answers,
    correctIndices,
    questionIds,
    questionsSnapshot,
    score: typeof data.score === 'number' ? data.score : 0,
    totalQuestions: typeof data.totalQuestions === 'number' ? data.totalQuestions : answers.length,
    passed: Boolean(data.passed),
    durationSeconds: typeof data.durationSeconds === 'number' ? data.durationSeconds : 0,
    timedOut: Boolean(data.timedOut),
    submittedAt: new Date(submittedAtMs).toISOString(),
    submittedAtMs,
  };
}

export function getCooldownStatus(
  profile: CandidateProfile | null,
  nowMs: number = Date.now()
): CooldownStatus {
  if (!profile || profile.lastAttemptAtMs === null) {
    return {
      canTakeExam: true,
      isOverridden: false,
      eligibleAtMs: null,
      remainingMs: 0,
      overrideBy: null,
    };
  }

  const standardEligibleAt = profile.lastAttemptAtMs + COOLDOWN_MS;

  if (profile.retakeAllowedAtMs !== null) {
    const canNow = nowMs >= profile.retakeAllowedAtMs;
    return {
      canTakeExam: canNow,
      isOverridden: true,
      eligibleAtMs: profile.retakeAllowedAtMs,
      remainingMs: Math.max(0, profile.retakeAllowedAtMs - nowMs),
      overrideBy: profile.cooldownOverrideBy,
    };
  }

  const canNow = nowMs >= standardEligibleAt;
  return {
    canTakeExam: canNow,
    isOverridden: false,
    eligibleAtMs: standardEligibleAt,
    remainingMs: Math.max(0, standardEligibleAt - nowMs),
    overrideBy: null,
  };
}

export function formatRemainingCooldown(ms: number): string {
  if (ms <= 0) return 'พร้อมสอบแล้ว';
  const totalMinutes = Math.ceil(ms / 60000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;

  const parts: string[] = [];
  if (days > 0) parts.push(`${days} วัน`);
  if (hours > 0) parts.push(`${hours} ชั่วโมง`);
  if (days === 0 && minutes > 0) parts.push(`${minutes} นาที`);
  return parts.join(' ') || 'น้อยกว่า 1 นาที';
}

export async function resolveUserRole(user: User): Promise<UserRole> {
  if (!user.emailVerified) return 'candidate';
  if (user.email?.toLowerCase() === OWNER_EMAIL.toLowerCase()) {
    return 'owner';
  }
  const path = `admins/${user.uid}`;
  try {
    const snap = await getDoc(doc(db, 'admins', user.uid));
    return snap.exists() ? 'admin' : 'candidate';
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function getCandidateProfile(uid: string): Promise<CandidateProfile | null> {
  const path = `candidates/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'candidates', uid));
    if (!snap.exists()) return null;
    return mapCandidateDoc(snap.id, snap.data() as Record<string, unknown>);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function upsertCandidateRegistration(
  user: User,
  characterName: string,
  rankTitle = 'เจ้าหน้าที่ฝึกหัด'
): Promise<CandidateProfile> {
  const path = `candidates/${user.uid}`;
  const cleanName = clampString(characterName || user.displayName || 'เจ้าหน้าที่ผู้เข้าสอบ', 80);
  const cleanRank = clampString(rankTitle, 80);
  const email = clampString(user.email ?? '', 254);

  try {
    const ref = doc(db, 'candidates', user.uid);
    const existing = await getDoc(ref);

    if (!existing.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        email,
        characterName: cleanName,
        rankTitle: cleanRank,
        registeredAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        lastAttemptAt: null,
        retakeAllowedAt: null,
        cooldownOverrideBy: null,
        cooldownOverrideAt: null,
        totalAttempts: 0,
        bestScore: 0,
        hasPassed: false,
      });
    } else {
      await updateDoc(ref, {
        characterName: cleanName,
        rankTitle: cleanRank,
        updatedAt: serverTimestamp(),
      });
    }

    const refreshed = await getDoc(ref);
    return mapCandidateDoc(refreshed.id, refreshed.data() as Record<string, unknown>);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function ensureMemberRecordOnLogin(user: User): Promise<CandidateProfile | null> {
  if (!user.emailVerified) return null;
  const email = clampString(user.email ?? '', 254);
  const existing = await getCandidateProfile(user.uid);
  if (existing) return existing;

  // Do not auto-enroll the Owner account into the member exam roster unless they register explicitly
  if (email.toLowerCase() === OWNER_EMAIL.toLowerCase()) {
    return null;
  }

  const fallbackName =
    clampString(user.displayName ?? '', 80) ||
    clampString(email.split('@')[0] || 'สมาชิกสำนักศึกษาหลวง', 80);

  return upsertCandidateRegistration(user, fallbackName, 'สมาชิก');
}

export async function submitExamAttemptAtomic(params: {
  user: User;
  profile: CandidateProfile;
  questions: ExamQuestion[];
  answers: (number | null)[];
  score: number;
  passed: boolean;
  durationSeconds: number;
  timedOut: boolean;
}): Promise<{ attempt: ExamAttempt; updatedProfile: CandidateProfile }> {
  const { user, profile, questions, answers, score, passed, durationSeconds, timedOut } = params;
  const attemptId = `att-${user.uid.slice(0, 8)}-${Date.now()}`;
  const decreeSeq = String((profile.totalAttempts + 1) * 100 + (Date.now() % 97)).padStart(4, '0');
  const decreeNumber = `กจ-${decreeSeq}`;

  const sanitizedAnswers = answers.map((a) => (typeof a === 'number' && a >= 0 ? a : -1));
  const correctIndices = questions.map((q) => q.correctIndex);
  const questionIds = questions.map((q) => q.id);
  const clampedDuration = Math.max(0, Math.min(EXAM_DURATION_SECONDS, Math.round(durationSeconds)));
  const cleanName = clampString(profile.characterName || user.displayName || 'ผู้เข้าสอบ', 80);
  const email = clampString(user.email ?? '', 254);

  const attemptRef = doc(db, 'attempts', attemptId);
  const candidateRef = doc(db, 'candidates', user.uid);

  const nextTotalAttempts = profile.totalAttempts + 1;
  const nextBestScore = Math.max(profile.bestScore, score);
  const nextHasPassed = profile.hasPassed || passed;

  try {
    const batch = writeBatch(db);
    batch.set(attemptRef, {
      uid: user.uid,
      email,
      candidateName: cleanName,
      decreeNumber,
      answers: sanitizedAnswers,
      correctIndices,
      questionIds,
      score,
      totalQuestions: questions.length,
      passed,
      durationSeconds: clampedDuration,
      timedOut,
      submittedAt: serverTimestamp(),
    });

    batch.update(candidateRef, {
      lastAttemptAt: serverTimestamp(),
      retakeAllowedAt: null,
      cooldownOverrideBy: null,
      cooldownOverrideAt: null,
      totalAttempts: nextTotalAttempts,
      bestScore: nextBestScore,
      hasPassed: nextHasPassed,
      updatedAt: serverTimestamp(),
    });

    await batch.commit();

    const [attemptSnap, candSnap] = await Promise.all([getDoc(attemptRef), getDoc(candidateRef)]);
    const savedAttempt = mapAttemptDoc(
      attemptSnap.id,
      attemptSnap.data() as Record<string, unknown>,
      questions
    );
    const updatedProfile = mapCandidateDoc(
      candSnap.id,
      candSnap.data() as Record<string, unknown>
    );

    return { attempt: savedAttempt, updatedProfile };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `attempts/${attemptId}`);
  }
}

export async function fetchMyAttempts(
  uid: string,
  questionBank: ExamQuestion[]
): Promise<ExamAttempt[]> {
  const path = 'attempts';
  try {
    const q = query(collection(db, path), where('uid', '==', uid), limit(50));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => mapAttemptDoc(d.id, d.data() as Record<string, unknown>, questionBank))
      .sort((a, b) => b.submittedAtMs - a.submittedAtMs);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchAllCandidates(): Promise<CandidateProfile[]> {
  const path = 'candidates';
  try {
    const q = query(collection(db, path), limit(200));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => mapCandidateDoc(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => b.registeredAtMs - a.registeredAtMs);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchAllAttempts(questionBank: ExamQuestion[]): Promise<ExamAttempt[]> {
  const path = 'attempts';
  try {
    const q = query(collection(db, path), limit(300));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => mapAttemptDoc(d.id, d.data() as Record<string, unknown>, questionBank))
      .sort((a, b) => b.submittedAtMs - a.submittedAtMs);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function overrideCandidateCooldown(params: {
  targetUid: string;
  adminEmail: string;
  mode: 'now' | 'custom' | 'reset';
  customDate?: Date;
}): Promise<CandidateProfile> {
  const { targetUid, adminEmail, mode, customDate } = params;
  const path = `candidates/${targetUid}`;
  const ref = doc(db, 'candidates', targetUid);

  try {
    if (mode === 'now') {
      await updateDoc(ref, {
        retakeAllowedAt: serverTimestamp(),
        cooldownOverrideBy: clampString(adminEmail, 254),
        cooldownOverrideAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else if (mode === 'custom' && customDate) {
      await updateDoc(ref, {
        retakeAllowedAt: Timestamp.fromDate(customDate),
        cooldownOverrideBy: clampString(adminEmail, 254),
        cooldownOverrideAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        retakeAllowedAt: null,
        cooldownOverrideBy: null,
        cooldownOverrideAt: null,
        updatedAt: serverTimestamp(),
      });
    }

    const snap = await getDoc(ref);
    return mapCandidateDoc(snap.id, snap.data() as Record<string, unknown>);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteAttemptRecord(attemptId: string): Promise<void> {
  const path = `attempts/${attemptId}`;
  try {
    await deleteDoc(doc(db, 'attempts', attemptId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function getMyAdminRegistration(uid: string): Promise<AdminRegistration | null> {
  const path = `admin_registrations/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'admin_registrations', uid));
    if (!snap.exists()) return null;
    return mapAdminRegistrationDoc(snap.id, snap.data() as Record<string, unknown>);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function submitAdminRegistration(params: {
  user: User;
  displayName: string;
  positionTitle: string;
  note: string;
}): Promise<AdminRegistration> {
  const { user, displayName, positionTitle, note } = params;
  const path = `admin_registrations/${user.uid}`;
  const ref = doc(db, 'admin_registrations', user.uid);
  const cleanName = clampString(displayName || user.displayName || 'อาจารย์ผู้คุมสอบ', 80);
  const cleanPosition = clampString(positionTitle || 'ผู้คุมสอบสำนักศึกษาหลวง', 80);
  const cleanNote = clampString(note, 300);
  const email = clampString(user.email ?? '', 254);

  try {
    const existing = await getDoc(ref);
    if (!existing.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        email,
        displayName: cleanName,
        positionTitle: cleanPosition,
        note: cleanNote,
        status: 'pending',
        registeredAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        reviewedBy: null,
        reviewedAt: null,
      });
    } else if (existing.data()?.status === 'pending') {
      await updateDoc(ref, {
        displayName: cleanName,
        positionTitle: cleanPosition,
        note: cleanNote,
        updatedAt: serverTimestamp(),
      });
    }

    const refreshed = await getDoc(ref);
    return mapAdminRegistrationDoc(refreshed.id, refreshed.data() as Record<string, unknown>);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchAllAdminRegistrations(): Promise<AdminRegistration[]> {
  const path = 'admin_registrations';
  try {
    const q = query(collection(db, path), limit(100));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => mapAdminRegistrationDoc(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => b.registeredAtMs - a.registeredAtMs);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function approveAdminRegistration(
  reg: AdminRegistration,
  ownerEmail: string
): Promise<void> {
  const path = `admin_registrations/${reg.uid}`;
  const cleanOwner = clampString(ownerEmail, 254);
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'admins', reg.uid), {
      uid: reg.uid,
      email: clampString(reg.email, 254),
      grantedBy: cleanOwner,
      grantedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'admin_registrations', reg.uid), {
      status: 'approved',
      reviewedBy: cleanOwner,
      reviewedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function revokeAdminRegistration(
  reg: AdminRegistration,
  ownerEmail: string
): Promise<void> {
  const path = `admin_registrations/${reg.uid}`;
  const cleanOwner = clampString(ownerEmail, 254);
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'admins', reg.uid));
    batch.update(doc(db, 'admin_registrations', reg.uid), {
      status: 'revoked',
      reviewedBy: cleanOwner,
      reviewedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

const ADMIN_CODE_SALT = 'imperial-academy-admin-code-v1::';

export async function hashAdminVerificationCode(rawCode: string): Promise<string> {
  const normalized = `${ADMIN_CODE_SALT}${rawCode.trim()}`;
  const data = new TextEncoder().encode(normalized);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function fetchAdminSecurityConfig(): Promise<AdminSecurityConfig | null> {
  const path = 'admin_security/config';
  try {
    const snap = await getDoc(doc(db, 'admin_security', 'config'));
    if (!snap.exists()) return null;
    const data = snap.data() as Record<string, unknown>;
    return {
      codeHash: String(data.codeHash ?? ''),
      version: typeof data.version === 'number' ? data.version : 1,
      updatedBy: String(data.updatedBy ?? ''),
      updatedAtMs: toMillis(data.updatedAt) ?? Date.now(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveAdminVerificationCode(
  rawCode: string,
  ownerEmail: string
): Promise<AdminSecurityConfig> {
  const trimmed = rawCode.trim();
  if (trimmed.length < 4) {
    throw new Error('รหัสยืนยันผู้ดูแลต้องมีความยาวอย่างน้อย 4 ตัวอักษร');
  }
  if (trimmed.length > 64) {
    throw new Error('รหัสยืนยันผู้ดูแลต้องไม่เกิน 64 ตัวอักษร');
  }

  const path = 'admin_security/config';
  const ref = doc(db, 'admin_security', 'config');
  const codeHash = await hashAdminVerificationCode(trimmed);
  const cleanOwner = clampString(ownerEmail, 254);

  try {
    const existing = await getDoc(ref);
    if (!existing.exists()) {
      await setDoc(ref, {
        codeHash,
        version: 1,
        updatedBy: cleanOwner,
        updatedAt: serverTimestamp(),
      });
    } else {
      const currentVersion =
        typeof existing.data()?.version === 'number' ? (existing.data().version as number) : 1;
      await updateDoc(ref, {
        codeHash,
        version: currentVersion + 1,
        updatedBy: cleanOwner,
        updatedAt: serverTimestamp(),
      });
    }

    const refreshed = await getDoc(ref);
    const data = refreshed.data() as Record<string, unknown>;
    return {
      codeHash: String(data.codeHash ?? codeHash),
      version: typeof data.version === 'number' ? data.version : 1,
      updatedBy: String(data.updatedBy ?? cleanOwner),
      updatedAtMs: toMillis(data.updatedAt) ?? Date.now(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchApprovedAdminUids(): Promise<string[]> {
  const path = 'admins';
  try {
    const q = query(collection(db, path), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.id);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function appointMemberAsAdmin(
  candidate: CandidateProfile,
  ownerEmail: string,
  positionTitle = 'ผู้ดูแลระบบ (แต่งตั้งโดยเจ้าของ)'
): Promise<void> {
  const path = `admins/${candidate.uid}`;
  const cleanOwner = clampString(ownerEmail, 254);
  const cleanName = clampString(candidate.characterName || candidate.email.split('@')[0] || 'ผู้ดูแลระบบ', 80);
  const cleanPos = clampString(positionTitle, 80);
  const cleanEmail = clampString(candidate.email, 254);

  try {
    const regRef = doc(db, 'admin_registrations', candidate.uid);
    const existingReg = await getDoc(regRef);

    const batch = writeBatch(db);
    batch.set(doc(db, 'admins', candidate.uid), {
      uid: candidate.uid,
      email: cleanEmail,
      grantedBy: cleanOwner,
      grantedAt: serverTimestamp(),
    });

    if (!existingReg.exists()) {
      batch.set(regRef, {
        uid: candidate.uid,
        email: cleanEmail,
        displayName: cleanName,
        positionTitle: cleanPos,
        note: 'ได้รับการแต่งตั้งจากเจ้าของระบบโดยตรง',
        status: 'approved',
        registeredAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        reviewedBy: cleanOwner,
        reviewedAt: serverTimestamp(),
      });
    } else {
      batch.update(regRef, {
        status: 'approved',
        positionTitle: cleanPos,
        note: 'ได้รับการแต่งตั้งจากเจ้าของระบบโดยตรง',
        reviewedBy: cleanOwner,
        reviewedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function revokeMemberAdmin(uid: string, ownerEmail: string): Promise<void> {
  const path = `admins/${uid}`;
  const cleanOwner = clampString(ownerEmail, 254);
  try {
    const regRef = doc(db, 'admin_registrations', uid);
    const existingReg = await getDoc(regRef);

    const batch = writeBatch(db);
    batch.delete(doc(db, 'admins', uid));
    if (existingReg.exists()) {
      batch.update(regRef, {
        status: 'revoked',
        reviewedBy: cleanOwner,
        reviewedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchQuestionsFromFirestore(): Promise<{
  questions: ExamQuestion[];
  fromFirestore: boolean;
}> {
  const path = 'questions';
  try {
    const q = query(collection(db, path), where('active', '==', true), limit(100));
    const snap = await getDocs(q);
    if (snap.empty) {
      return { questions: DEFAULT_QUESTIONS, fromFirestore: false };
    }
    const loaded: ExamQuestion[] = snap.docs
      .map((d, idx) => {
        const data = d.data() as Record<string, unknown>;
        const cat = String(data.category ?? 'structure');
        const category: QuestionCategory =
          cat === 'banner' || cat === 'ethics' ? cat : 'structure';
        const choices = Array.isArray(data.choices)
          ? data.choices.map((c) => String(c))
          : [];
        return {
          id: typeof data.order === 'number' ? data.order : idx + 1,
          docId: d.id,
          prompt: String(data.prompt ?? ''),
          choices,
          correctIndex: typeof data.correctIndex === 'number' ? data.correctIndex : 0,
          category,
        };
      })
      .filter((item) => item.prompt && item.choices.length >= 2)
      .sort((a, b) => a.id - b.id);

    if (loaded.length === 0) {
      return { questions: DEFAULT_QUESTIONS, fromFirestore: false };
    }
    return { questions: loaded, fromFirestore: true };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveAllQuestionsToFirestore(
  questions: ExamQuestion[],
  adminEmail: string
): Promise<ExamQuestion[]> {
  const path = 'questions';
  const cleanEmail = clampString(adminEmail, 254);

  try {
    const existingSnap = await getDocs(query(collection(db, path), limit(200)));
    const batch = writeBatch(db);

    const nextIds = new Set<string>();
    const normalized = questions.slice(0, 100).map((q, idx) => {
      const order = idx + 1;
      const docId = `q_${order}`;
      nextIds.add(docId);
      const cleanChoices = q.choices.map((c) => clampString(c, 250)).filter(Boolean).slice(0, 5);
      const safeCorrect = Math.min(Math.max(0, q.correctIndex), Math.max(0, cleanChoices.length - 1));

      batch.set(doc(db, path, docId), {
        order,
        prompt: clampString(q.prompt, 500),
        choices: cleanChoices,
        correctIndex: safeCorrect,
        category: q.category,
        active: true,
        updatedBy: cleanEmail,
        updatedAt: serverTimestamp(),
      });

      return {
        ...q,
        id: order,
        docId,
        choices: cleanChoices,
        correctIndex: safeCorrect,
      };
    });

    existingSnap.docs.forEach((docSnap) => {
      if (!nextIds.has(docSnap.id)) {
        batch.delete(docSnap.ref);
      }
    });

    await batch.commit();
    return normalized;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
