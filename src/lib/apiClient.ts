import type {
  AdminRegistration,
  AdminSecurityConfig,
  CandidateProfile,
  CooldownStatus,
  ExamAttempt,
  ExamQuestion,
  SessionState,
} from '../types';
import { COOLDOWN_MS } from '../types';

export interface AuthStatusResponse {
  connected: boolean;
  discordConfigured: boolean;
  redirectUri: string;
  questionCount: number;
  questionsCustomized: boolean;
  session: SessionState | null;
  candidateProfile: CandidateProfile | null;
  myAdminReg: AdminRegistration | null;
  myAttempts: ExamAttempt[];
  isAdminPasscodeVerified: boolean;
  adminSecurity: AdminSecurityConfig | null;
}

export interface AdminOverviewResponse {
  candidates: CandidateProfile[];
  attempts: ExamAttempt[];
  questions: ExamQuestion[];
  questionsCustomized: boolean;
  adminRegistrations: AdminRegistration[];
  approvedAdminUids: string[];
  adminSecurity: AdminSecurityConfig;
}

// In-memory only session token fallback for browsers blocking 3P cookies inside cross-origin iframes.
// Never persisted to localStorage or sessionStorage.
let inMemorySessionToken: string | null = null;

function buildAuthHeaders(extra?: HeadersInit): HeadersInit {
  const base: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (inMemorySessionToken) {
    base['Authorization'] = `Bearer ${inMemorySessionToken}`;
  }
  return {
    ...base,
    ...(extra ?? {}),
  };
}

async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const resp = await fetch(url, {
    ...init,
    credentials: 'include',
    headers: buildAuthHeaders(init?.headers),
  });

  if (resp.status === 401) {
    inMemorySessionToken = null;
  }

  const data = (await resp.json().catch(() => ({}))) as T & { error?: string };
  if (!resp.ok) {
    throw new Error(data.error || `เกิดข้อผิดพลาดในการเชื่อมต่อ (${resp.status})`);
  }
  return data;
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

export async function fetchDiscordAuthUrl(): Promise<{
  url: string;
  state: string;
  bindingNonce: string;
}> {
  return apiJson<{ url: string; state: string; bindingNonce: string }>('/api/auth/url');
}

export async function completeDiscordOAuthApi(params: {
  claimId: string;
  state: string;
  bindingNonce: string;
}): Promise<void> {
  const data = await apiJson<{ ok: boolean; sessionToken?: string }>('/api/auth/complete', {
    method: 'POST',
    body: JSON.stringify(params),
  });
  if (data.sessionToken) {
    inMemorySessionToken = data.sessionToken;
  }
}

export async function fetchAuthStatus(): Promise<AuthStatusResponse> {
  return apiJson<AuthStatusResponse>('/api/auth/status');
}

export async function syncDiscordProfileApi(): Promise<{
  ok: boolean;
  session: SessionState;
  candidateProfile: CandidateProfile | null;
}> {
  return apiJson('/api/auth/sync', { method: 'POST' });
}

export async function logoutDiscordApi(): Promise<void> {
  try {
    await apiJson('/api/auth/logout', { method: 'POST' });
  } finally {
    inMemorySessionToken = null;
  }
}

export async function fetchQuestionsApi(): Promise<{
  questions: ExamQuestion[];
  customized: boolean;
}> {
  return apiJson('/api/questions');
}

export async function saveCandidateProfileApi(
  characterName: string,
  rankTitle: string
): Promise<CandidateProfile> {
  const data = await apiJson<{ profile: CandidateProfile }>('/api/profile', {
    method: 'POST',
    body: JSON.stringify({ characterName, rankTitle }),
  });
  return data.profile;
}

export async function submitExamAttemptApi(params: {
  answers: (number | null)[];
  durationSeconds: number;
  timedOut: boolean;
}): Promise<{ attempt: ExamAttempt; updatedProfile: CandidateProfile }> {
  return apiJson('/api/exam/submit', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function submitAdminRegistrationApi(params: {
  displayName: string;
  positionTitle: string;
  note: string;
}): Promise<AdminRegistration> {
  const data = await apiJson<{ registration: AdminRegistration }>('/api/admin-registration', {
    method: 'POST',
    body: JSON.stringify(params),
  });
  return data.registration;
}

export async function verifyAdminPasscodeApi(
  code: string
): Promise<{ ok: boolean; version?: number; error?: string }> {
  const resp = await fetch('/api/admin/verify-passcode', {
    method: 'POST',
    credentials: 'include',
    headers: buildAuthHeaders(),
    body: JSON.stringify({ code }),
  });
  const data = (await resp.json().catch(() => ({}))) as {
    ok?: boolean;
    version?: number;
    error?: string;
  };
  return {
    ok: Boolean(resp.ok && data.ok),
    version: data.version,
    error: data.error,
  };
}

export async function fetchAdminOverviewApi(): Promise<AdminOverviewResponse> {
  return apiJson<AdminOverviewResponse>('/api/admin/overview');
}

export async function overrideCandidateCooldownApi(params: {
  targetUid: string;
  mode: 'now' | 'custom' | 'reset';
  customDate?: Date;
}): Promise<CandidateProfile> {
  const data = await apiJson<{ profile: CandidateProfile }>(
    `/api/admin/candidates/${encodeURIComponent(params.targetUid)}/cooldown`,
    {
      method: 'POST',
      body: JSON.stringify({
        mode: params.mode,
        customDateMs: params.customDate ? params.customDate.getTime() : undefined,
      }),
    }
  );
  return data.profile;
}

export async function deleteAttemptApi(attemptId: string): Promise<void> {
  await apiJson(`/api/admin/attempts/${encodeURIComponent(attemptId)}`, {
    method: 'DELETE',
  });
}

export async function saveQuestionsApi(
  questions: ExamQuestion[]
): Promise<{ questions: ExamQuestion[]; customized: boolean }> {
  return apiJson('/api/admin/questions', {
    method: 'PUT',
    body: JSON.stringify({ questions }),
  });
}

export async function resetQuestionsApi(): Promise<{
  questions: ExamQuestion[];
  customized: boolean;
}> {
  return apiJson('/api/admin/questions/reset', {
    method: 'POST',
  });
}

export async function saveOwnerAdminCodeApi(code: string): Promise<AdminSecurityConfig> {
  const data = await apiJson<{ adminSecurity: AdminSecurityConfig }>('/api/owner/admin-code', {
    method: 'POST',
    body: JSON.stringify({ code }),
  });
  return data.adminSecurity;
}

export async function appointMemberAdminApi(
  targetUid: string,
  positionTitle?: string
): Promise<void> {
  await apiJson(`/api/owner/admins/${encodeURIComponent(targetUid)}/appoint`, {
    method: 'POST',
    body: JSON.stringify({ positionTitle }),
  });
}

export async function revokeMemberAdminApi(targetUid: string): Promise<void> {
  await apiJson(`/api/owner/admins/${encodeURIComponent(targetUid)}/revoke`, {
    method: 'POST',
  });
}
