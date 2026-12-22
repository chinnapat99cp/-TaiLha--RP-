export type ViewMode = 'login' | 'welcome' | 'exam' | 'result' | 'admin';

export type UserRole = 'owner' | 'admin' | 'candidate';

export type QuestionCategory = 'structure' | 'banner' | 'ethics';

export interface ExamQuestion {
  id: number;
  docId?: string;
  prompt: string;
  choices: string[];
  correctIndex: number;
  category: QuestionCategory;
}

export interface CategorySummary {
  key: QuestionCategory;
  label: string;
  rangeLabel: string;
  correct: number;
  total: number;
}

export interface CandidateProfile {
  uid: string;
  email: string;
  discordId?: string;
  discordUsername?: string;
  discordGlobalName?: string | null;
  discordAvatarUrl?: string | null;
  characterName: string;
  rankTitle: string;
  registeredAtMs: number;
  updatedAtMs: number;
  syncedAtMs?: number;
  lastAttemptAtMs: number | null;
  retakeAllowedAtMs: number | null;
  cooldownOverrideBy: string | null;
  cooldownOverrideAtMs: number | null;
  totalAttempts: number;
  bestScore: number;
  hasPassed: boolean;
}

export interface AdminRegistration {
  uid: string;
  email: string;
  discordUsername?: string;
  displayName: string;
  positionTitle: string;
  note: string;
  status: 'pending' | 'approved' | 'revoked';
  registeredAtMs: number;
  updatedAtMs: number;
  reviewedBy: string | null;
  reviewedAtMs: number | null;
}

export interface AdminSecurityConfig {
  configured: boolean;
  version: number | null;
  updatedBy: string | null;
  updatedAtMs: number | null;
}

export interface ExamAttempt {
  id: string;
  uid: string;
  email: string;
  discordUsername?: string;
  decreeNumber: string;
  candidateName: string;
  answers: (number | null)[];
  correctIndices?: number[];
  questionIds?: number[];
  questionsSnapshot: ExamQuestion[];
  score: number;
  totalQuestions: number;
  passed: boolean;
  durationSeconds: number;
  timedOut: boolean;
  submittedAt: string;
  submittedAtMs: number;
}

export interface CooldownStatus {
  canTakeExam: boolean;
  isOverridden: boolean;
  eligibleAtMs: number | null;
  remainingMs: number;
  overrideBy: string | null;
}

export interface SessionState {
  uid: string;
  email: string;
  emailVerified: boolean;
  discordId: string;
  discordUsername: string;
  discordGlobalName: string | null;
  discordAvatarUrl: string | null;
  role: UserRole;
  name: string;
}

export const OWNER_EMAIL = 'chinnapat99cp@gmail.com';
export const PASS_THRESHOLD = 11;
export const EXAM_DURATION_SECONDS = 5 * 60; // 5 minutes
export const COOLDOWN_DAYS = 7;
export const COOLDOWN_MS = COOLDOWN_DAYS * 24 * 60 * 60 * 1000;

export const THAI_CHOICE_LABELS = ['ก', 'ข', 'ค', 'ง', 'จ'] as const;

export const CATEGORY_LABELS: Record<QuestionCategory, { label: string; short: string }> = {
  structure: {
    label: 'โครงสร้างสำนักหลวง',
    short: 'โครงสร้างสำนักหลวง',
  },
  banner: {
    label: 'ระบบกองธงและวุฒิ',
    short: 'ระบบกองธงและวุฒิ',
  },
  ethics: {
    label: 'จรรยาบรรณขุนนาง',
    short: 'จรรยาบรรณขุนนาง',
  },
};

export const SEAL_IMAGE_SRC = '/src/assets/images/imperial_academy_seal_1797935137445.jpg';
export const EMBLEM_IMAGE_SRC = '/src/assets/images/imperial_academy_emblem_1797935136803.jpg';
