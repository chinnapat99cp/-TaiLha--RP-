import 'dotenv/config';
import crypto from 'node:crypto';
import path from 'node:path';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import cookieParser from 'cookie-parser';
import { createServer as createViteServer } from 'vite';
import { DEFAULT_QUESTIONS } from './src/data/questions.ts';
import type { ExamQuestion, UserRole } from './src/types.ts';
import {
  SESSION_COOKIE_NAME,
  STATE_COOKIE_NAME,
  buildDiscordAvatarUrl,
  consumeOAuthState,
  consumePendingClaim,
  createOAuthState,
  createPendingClaim,
  deleteSession,
  getRedirectUri,
  getSession,
  hasValidPendingState,
  isAllowedRequestOrigin,
  renderOAuthCallbackHtml,
  renderOAuthClaimHtml,
  saveSession,
  setSessionVerifiedPasscodeVersion,
  updateSessionUser,
} from './server/oauthHelpers.ts';
import type { DiscordUserIdentity, SessionEntry } from './server/oauthHelpers.ts';
import {
  appointAdminServer,
  deleteAttemptServer,
  getAdminSecurityMeta,
  getAttemptsByUid,
  getCandidateByUid,
  getMyAdminRegistrationServer,
  getPublicQuestions,
  listAllAdminRegistrationsServer,
  listAllAttempts,
  listAllCandidates,
  listApprovedAdminUidsServer,
  overrideCandidateCooldownServer,
  resolveDiscordUserRole,
  revokeAdminServer,
  saveAdminPasscodeServer,
  saveQuestionsServer,
  submitAdminRegistrationServer,
  submitExamAttemptServer,
  syncDiscordMemberOnLogin,
  upsertCandidateProfile,
  verifyAdminPasscodeServer,
} from './server/store.ts';

const DISCORD_AUTHORIZE_URL = 'https://discord.com/oauth2/authorize';
const DISCORD_TOKEN_URL = 'https://discord.com/api/oauth2/token';
const DISCORD_ME_URL = 'https://discord.com/api/v10/users/@me';
const DISCORD_SCOPE = 'identify email';

const app = express();

// CRITICAL: Nginx terminates TLS and forwards X-Forwarded-Proto: https.
// Without trust proxy, Express silently drops Secure cookies.
app.set('trust proxy', 1);
app.use(express.json({ limit: '512kb' }));
app.use(cookieParser());

const BASE_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/',
};

const STATE_COOKIE_BASE = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/auth/callback',
};

interface DiscordMeApiResponse {
  id?: string;
  username?: string;
  global_name?: string | null;
  avatar?: string | null;
  email?: string | null;
  verified?: boolean;
}

interface AuthedRequest extends Request {
  sessionId?: string;
  sessionEntry?: SessionEntry;
  userRole?: UserRole;
}

function isDiscordConfigured(): boolean {
  return Boolean(
    process.env['DISCORD_CLIENT_ID']?.trim() && process.env['DISCORD_CLIENT_SECRET']?.trim()
  );
}

async function fetchDiscordProfile(accessToken: string): Promise<DiscordUserIdentity> {
  const resp = await fetch(DISCORD_ME_URL, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
    },
  });
  if (!resp.ok) {
    throw new Error(`Discord profile fetch failed (${resp.status})`);
  }
  const data = (await resp.json()) as DiscordMeApiResponse;
  if (!data.id || !data.username) {
    throw new Error('Invalid Discord user profile payload');
  }
  return {
    id: String(data.id),
    username: String(data.username),
    globalName: data.global_name ? String(data.global_name) : null,
    avatarUrl: buildDiscordAvatarUrl(String(data.id), data.avatar),
    email: data.email ? String(data.email) : '',
    emailVerified: Boolean(data.verified),
  };
}

function isSessionPasscodeVerified(entry: SessionEntry, role: UserRole): boolean {
  if (role === 'owner') return true;
  if (role !== 'admin') return false;
  const meta = getAdminSecurityMeta();
  return (
    meta.configured &&
    meta.version !== null &&
    entry.verifiedPasscodeVersion !== null &&
    entry.verifiedPasscodeVersion === meta.version
  );
}

function extractSessionId(req: Request): string | undefined {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (/^[a-f0-9]{64}$/.test(token)) {
      return token;
    }
  }
  const cookieSid = req.cookies?.[SESSION_COOKIE_NAME];
  return typeof cookieSid === 'string' ? cookieSid : undefined;
}

async function exchangeDiscordCodeForSession(code: string): Promise<string> {
  const tokenResp = await fetch(DISCORD_TOKEN_URL, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: process.env['DISCORD_CLIENT_ID']?.trim() || '',
      client_secret: process.env['DISCORD_CLIENT_SECRET']?.trim() || '',
      code,
      redirect_uri: getRedirectUri('/auth/callback'),
    }),
  });

  const tokenData = (await tokenResp.json()) as {
    access_token?: string;
    error?: string;
    error_description?: string;
  };

  if (!tokenResp.ok || !tokenData.access_token) {
    throw new Error(
      tokenData.error_description || tokenData.error || 'Discord token exchange failed'
    );
  }

  const discordUser = await fetchDiscordProfile(tokenData.access_token);
  // Automatically register/sync every logged-in Discord account so Owner can select them
  syncDiscordMemberOnLogin(discordUser);

  const sessionId = crypto.randomBytes(32).toString('hex');
  saveSession(sessionId, tokenData.access_token, discordUser);
  return sessionId;
}

function requireAllowedOrigin(req: Request, res: Response, next: NextFunction): void {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }
  next();
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const sid = extractSessionId(req);
  const entry = getSession(sid);
  if (!sid || !entry) {
    res.status(401).json({ error: 'กรุณาเข้าสู่ระบบด้วยบัญชี Discord ก่อนใช้งาน' });
    return;
  }
  req.sessionId = sid;
  req.sessionEntry = entry;
  req.userRole = resolveDiscordUserRole(entry.user);
  next();
}

function requireVerifiedStaff(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.sessionEntry || !req.userRole) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }
  if (req.userRole !== 'owner' && req.userRole !== 'admin') {
    res.status(403).json({ error: 'เฉพาะเจ้าของระบบหรือผู้ดูแลระบบเท่านั้น' });
    return;
  }
  if (!isSessionPasscodeVerified(req.sessionEntry, req.userRole)) {
    res.status(403).json({ error: 'PASSCODE_REQUIRED' });
    return;
  }
  next();
}

function requireOwner(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.sessionEntry || req.userRole !== 'owner') {
    res.status(403).json({ error: 'สงวนสิทธิ์เฉพาะเจ้าของระบบเท่านั้น' });
    return;
  }
  next();
}

function actorLabelFromUser(user: DiscordUserIdentity): string {
  return user.email || `@${user.username}`;
}

function isValidSafeUid(uid: string): boolean {
  return /^[a-zA-Z0-9_-]{1,64}$/.test(uid);
}

// =========================================================================
// DISCORD OAUTH 2.0 ROUTES
// =========================================================================

app.get('/api/auth/url', (_req, res) => {
  const clientId = process.env['DISCORD_CLIENT_ID']?.trim();
  const clientSecret = process.env['DISCORD_CLIENT_SECRET']?.trim();
  if (!clientId || !clientSecret) {
    res.status(500).json({
      error:
        'ยังไม่ได้ตั้งค่า DISCORD_CLIENT_ID และ DISCORD_CLIENT_SECRET ใน AI Studio (Settings > Secrets)',
    });
    return;
  }

  const { state, nonce } = createOAuthState();
  res.cookie(STATE_COOKIE_NAME, nonce, {
    ...STATE_COOKIE_BASE,
    maxAge: 10 * 60 * 1000,
  });

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: getRedirectUri('/auth/callback'),
    response_type: 'code',
    scope: DISCORD_SCOPE,
    state,
    prompt: 'consent',
  });

  res.json({
    url: `${DISCORD_AUTHORIZE_URL}?${params.toString()}`,
    state,
    bindingNonce: nonce,
  });
});

app.get(['/auth/callback', '/auth/callback/'], async (req, res) => {
  const error = typeof req.query['error'] === 'string' ? req.query['error'] : undefined;
  const code = typeof req.query['code'] === 'string' ? req.query['code'] : undefined;
  const state = typeof req.query['state'] === 'string' ? req.query['state'] : undefined;
  const stateNonce = req.cookies?.[STATE_COOKIE_NAME] as string | undefined;

  res.clearCookie(STATE_COOKIE_NAME, STATE_COOKIE_BASE);

  if (error === 'access_denied') {
    res
      .status(400)
      .type('html')
      .send(renderOAuthCallbackHtml(false, 'ท่านได้ยกเลิกการอนุญาตเชื่อมต่อกับ Discord'));
    return;
  }

  if (error || !code || !state || !hasValidPendingState(state)) {
    res
      .status(400)
      .type('html')
      .send(renderOAuthCallbackHtml(false, error || 'การยืนยันตัวตนไม่ถูกต้องหรือหมดอายุแล้ว'));
    return;
  }

  // If third-party cookies were blocked/partitioned inside the preview iframe,
  // hand a single-use claim ticket back to the exact same-origin opener so it can
  // prove browser ownership with its in-memory bindingNonce on POST /api/auth/complete.
  if (!stateNonce) {
    const claimId = createPendingClaim(state, code);
    res.type('html').send(renderOAuthClaimHtml(claimId, state));
    return;
  }

  if (!consumeOAuthState(state, stateNonce)) {
    res
      .status(400)
      .type('html')
      .send(renderOAuthCallbackHtml(false, 'การยืนยันตัวตนไม่ถูกต้องหรือหมดอายุแล้ว'));
    return;
  }

  try {
    const sessionId = await exchangeDiscordCodeForSession(code);
    res.cookie(SESSION_COOKIE_NAME, sessionId, {
      ...BASE_COOKIE_OPTIONS,
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });
    res.type('html').send(renderOAuthCallbackHtml(true));
  } catch (err) {
    console.error('Discord OAuth callback error:', err);
    // Avoid 502/503/504: AI Studio's Nginx proxy intercepts them with warmup.html
    res
      .status(500)
      .type('html')
      .send(renderOAuthCallbackHtml(false, 'ไม่สามารถแลกเปลี่ยนสิทธิ์กับ Discord ได้ กรุณาลองใหม่'));
  }
});

// Completes Discord OAuth securely when browser blocks third-party cookies inside cross-origin iframe
app.post('/api/auth/complete', requireAllowedOrigin, async (req, res) => {
  const body = (req.body ?? {}) as {
    claimId?: unknown;
    state?: unknown;
    bindingNonce?: unknown;
  };
  const claimId = typeof body.claimId === 'string' ? body.claimId : undefined;
  const state = typeof body.state === 'string' ? body.state : undefined;
  const bindingNonce = typeof body.bindingNonce === 'string' ? body.bindingNonce : undefined;

  const code = consumePendingClaim(claimId, state);
  if (!code || !consumeOAuthState(state, bindingNonce)) {
    res.status(400).json({ error: 'การยืนยันตัวตนไม่ถูกต้องหรือหมดอายุแล้ว กรุณาลองเข้าสู่ระบบใหม่อีกครั้ง' });
    return;
  }

  try {
    const sessionId = await exchangeDiscordCodeForSession(code);
    res.cookie(SESSION_COOKIE_NAME, sessionId, {
      ...BASE_COOKIE_OPTIONS,
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });
    // Return opaque server session ID (never Discord's access_token) for in-memory Bearer auth
    res.json({ ok: true, sessionToken: sessionId });
  } catch (err) {
    console.error('Discord OAuth completion error:', err);
    res
      .status(500)
      .json({ error: 'ไม่สามารถแลกเปลี่ยนสิทธิ์กับ Discord ได้ กรุณาตรวจสอบ Redirect URL และ Secret ใน Discord Developer Portal' });
  }
});

app.get('/api/auth/status', (req, res) => {
  const sid = extractSessionId(req);
  const entry = getSession(sid);
  const { questions, customized } = getPublicQuestions();

  if (!entry) {
    res.json({
      connected: false,
      discordConfigured: isDiscordConfigured(),
      redirectUri: getRedirectUri('/auth/callback'),
      questionCount: questions.length,
      questionsCustomized: customized,
      session: null,
      candidateProfile: null,
      myAdminReg: null,
      myAttempts: [],
      isAdminPasscodeVerified: false,
      adminSecurity: null,
    });
    return;
  }

  const role = resolveDiscordUserRole(entry.user);
  const profile = getCandidateByUid(entry.user.id);
  const myAdminReg = getMyAdminRegistrationServer(entry.user.id);
  const myAttempts = getAttemptsByUid(entry.user.id);
  const passcodeVerified = isSessionPasscodeVerified(entry, role);

  res.json({
    connected: true,
    discordConfigured: isDiscordConfigured(),
    redirectUri: getRedirectUri('/auth/callback'),
    questionCount: questions.length,
    questionsCustomized: customized,
    session: {
      uid: entry.user.id,
      email: entry.user.email,
      emailVerified: entry.user.emailVerified,
      discordId: entry.user.id,
      discordUsername: entry.user.username,
      discordGlobalName: entry.user.globalName,
      discordAvatarUrl: entry.user.avatarUrl,
      role,
      name:
        profile?.characterName ||
        entry.user.globalName ||
        entry.user.username ||
        entry.user.email,
    },
    candidateProfile: profile,
    myAdminReg,
    myAttempts,
    isAdminPasscodeVerified: passcodeVerified,
    // Only Owners & Appointed Admins can see whether the admin verification code is configured
    adminSecurity: role === 'owner' || role === 'admin' ? getAdminSecurityMeta() : null,
  });
});

app.post('/api/auth/sync', requireAllowedOrigin, requireAuth, async (req: AuthedRequest, res) => {
  try {
    const entry = req.sessionEntry!;
    const freshDiscordUser = await fetchDiscordProfile(entry.accessToken);
    updateSessionUser(req.sessionId!, freshDiscordUser);
    const updatedProfile = syncDiscordMemberOnLogin(freshDiscordUser);
    const role = resolveDiscordUserRole(freshDiscordUser);

    res.json({
      ok: true,
      session: {
        uid: freshDiscordUser.id,
        email: freshDiscordUser.email,
        emailVerified: freshDiscordUser.emailVerified,
        discordId: freshDiscordUser.id,
        discordUsername: freshDiscordUser.username,
        discordGlobalName: freshDiscordUser.globalName,
        discordAvatarUrl: freshDiscordUser.avatarUrl,
        role,
        name:
          updatedProfile?.characterName ||
          freshDiscordUser.globalName ||
          freshDiscordUser.username,
      },
      candidateProfile: updatedProfile,
    });
  } catch (err) {
    console.error('Discord sync error:', err);
    res.status(400).json({
      error: 'ไม่สามารถซิงค์ข้อมูลจาก Discord ได้ในขณะนี้ กรุณาเชื่อมต่อบัญชี Discord ใหม่อีกครั้ง',
    });
  }
});

app.post('/api/auth/logout', requireAllowedOrigin, (req, res) => {
  const sid = extractSessionId(req);
  deleteSession(sid);
  res.clearCookie(SESSION_COOKIE_NAME, BASE_COOKIE_OPTIONS);
  res.json({ ok: true });
});

// =========================================================================
// CANDIDATE & EXAM ROUTES
// =========================================================================

app.get('/api/questions', (req, res) => {
  const sid = extractSessionId(req);
  const entry = getSession(sid);
  const role = entry ? resolveDiscordUserRole(entry.user) : 'candidate';
  const includeAnswers = entry ? isSessionPasscodeVerified(entry, role) : false;

  const { questions, customized } = getPublicQuestions();
  const payload = includeAnswers
    ? questions
    : questions.map((q) => ({
        ...q,
        // Never leak answer keys to candidates before submission
        correctIndex: 0,
      }));

  res.json({ questions: payload, customized });
});

app.post('/api/profile', requireAllowedOrigin, requireAuth, (req: AuthedRequest, res) => {
  const body = (req.body ?? {}) as { characterName?: unknown; rankTitle?: unknown };
  const characterName = typeof body.characterName === 'string' ? body.characterName.trim() : '';
  const rankTitle = typeof body.rankTitle === 'string' ? body.rankTitle.trim() : 'สมาชิก';

  if (!characterName || characterName.length > 80) {
    res.status(400).json({ error: 'กรุณาระบุชื่อตัวละคร (1–80 ตัวอักษร)' });
    return;
  }

  const profile = upsertCandidateProfile(req.sessionEntry!.user, characterName, rankTitle || 'สมาชิก');
  res.json({ profile });
});

app.post('/api/exam/submit', requireAllowedOrigin, requireAuth, (req: AuthedRequest, res) => {
  const body = (req.body ?? {}) as {
    answers?: unknown;
    durationSeconds?: unknown;
    timedOut?: unknown;
  };

  if (!Array.isArray(body.answers)) {
    res.status(400).json({ error: 'รูปแบบกระดาษคำตอบไม่ถูกต้อง' });
    return;
  }

  const answers: (number | null)[] = body.answers.map((val) =>
    typeof val === 'number' && Number.isInteger(val) && val >= 0 ? val : null
  );
  const durationSeconds = typeof body.durationSeconds === 'number' ? body.durationSeconds : 0;
  const timedOut = Boolean(body.timedOut);

  try {
    const result = submitExamAttemptServer({
      user: req.sessionEntry!.user,
      answers,
      durationSeconds,
      timedOut,
    });
    res.json(result);
  } catch (err) {
    if (err instanceof Error && err.message === 'COOLDOWN_ACTIVE') {
      res.status(403).json({
        error: 'ไม่สามารถส่งกระดาษคำตอบได้ เนื่องจากบัญชีนี้อยู่ในช่วงเว้นระยะ 7 วัน',
      });
      return;
    }
    res.status(500).json({ error: 'ไม่สามารถบันทึกผลสอบได้ กรุณาลองใหม่อีกครั้ง' });
  }
});

app.post('/api/admin-registration', requireAllowedOrigin, requireAuth, (req: AuthedRequest, res) => {
  const body = (req.body ?? {}) as {
    displayName?: unknown;
    positionTitle?: unknown;
    note?: unknown;
  };
  const displayName = typeof body.displayName === 'string' ? body.displayName.trim() : '';
  const positionTitle = typeof body.positionTitle === 'string' ? body.positionTitle.trim() : '';
  const note = typeof body.note === 'string' ? body.note.trim() : '';

  if (!displayName || !positionTitle) {
    res.status(400).json({ error: 'กรุณาระบุชื่อและตำแหน่งของผู้ดูแลให้ครบถ้วน' });
    return;
  }

  const registration = submitAdminRegistrationServer({
    user: req.sessionEntry!.user,
    displayName,
    positionTitle,
    note,
  });
  res.json({ registration });
});

// =========================================================================
// ADMIN PASSCODE VERIFICATION & STAFF ROUTES
// =========================================================================

app.post('/api/admin/verify-passcode', requireAllowedOrigin, requireAuth, (req: AuthedRequest, res) => {
  if (req.userRole !== 'admin' && req.userRole !== 'owner') {
    res.status(403).json({ ok: false, error: 'บัญชีนี้ไม่มีสิทธิ์ผู้ดูแลระบบ' });
    return;
  }

  const body = (req.body ?? {}) as { code?: unknown };
  const rawCode = typeof body.code === 'string' ? body.code : '';
  const result = verifyAdminPasscodeServer(rawCode);

  if (!result.ok || result.version === null) {
    const errorMsg =
      result.reason === 'NOT_CONFIGURED'
        ? 'เจ้าของระบบยังไม่ได้ตั้งค่ารหัสยืนยันผู้ดูแล'
        : 'รหัสยืนยันผู้ดูแลไม่ถูกต้อง กรุณาตรวจสอบกับเจ้าของระบบ';
    res.status(403).json({ ok: false, error: errorMsg });
    return;
  }

  setSessionVerifiedPasscodeVersion(req.sessionId!, result.version);
  res.json({ ok: true, version: result.version });
});

app.get('/api/admin/overview', requireAuth, requireVerifiedStaff, (req: AuthedRequest, res) => {
  const { questions, customized } = getPublicQuestions();
  const isOwner = req.userRole === 'owner';

  res.json({
    candidates: listAllCandidates(),
    attempts: listAllAttempts(),
    questions,
    questionsCustomized: customized,
    adminRegistrations: isOwner ? listAllAdminRegistrationsServer() : [],
    approvedAdminUids: isOwner ? listApprovedAdminUidsServer() : [],
    adminSecurity: getAdminSecurityMeta(),
  });
});

app.post(
  '/api/admin/candidates/:uid/cooldown',
  requireAllowedOrigin,
  requireAuth,
  requireVerifiedStaff,
  (req: AuthedRequest, res) => {
    const uid = String(req.params['uid'] || '');
    if (!isValidSafeUid(uid)) {
      res.status(400).json({ error: 'รหัสสมาชิกไม่ถูกต้อง' });
      return;
    }

    const body = (req.body ?? {}) as { mode?: unknown; customDateMs?: unknown };
    const mode =
      body.mode === 'now' || body.mode === 'custom' || body.mode === 'reset' ? body.mode : null;
    if (!mode) {
      res.status(400).json({ error: 'โหมดปรับสิทธิ์ไม่ถูกต้อง' });
      return;
    }

    try {
      const updated = overrideCandidateCooldownServer({
        targetUid: uid,
        actorLabel: actorLabelFromUser(req.sessionEntry!.user),
        mode,
        customDateMs: typeof body.customDateMs === 'number' ? body.customDateMs : undefined,
      });
      res.json({ profile: updated });
    } catch (err) {
      if (err instanceof Error && err.message === 'CANDIDATE_NOT_FOUND') {
        res.status(404).json({ error: 'ไม่พบข้อมูลผู้เข้าสอบรายนี้' });
        return;
      }
      res.status(500).json({ error: 'ไม่สามารถปรับสิทธิ์การสอบได้' });
    }
  }
);

app.delete(
  '/api/admin/attempts/:id',
  requireAllowedOrigin,
  requireAuth,
  requireVerifiedStaff,
  (req: AuthedRequest, res) => {
    const attemptId = String(req.params['id'] || '');
    if (!isValidSafeUid(attemptId)) {
      res.status(400).json({ error: 'รหัสประวัติการสอบไม่ถูกต้อง' });
      return;
    }
    deleteAttemptServer(attemptId);
    res.json({ ok: true });
  }
);

app.put(
  '/api/admin/questions',
  requireAllowedOrigin,
  requireAuth,
  requireVerifiedStaff,
  (req: AuthedRequest, res) => {
    const body = (req.body ?? {}) as { questions?: unknown };
    if (!Array.isArray(body.questions) || body.questions.length === 0) {
      res.status(400).json({ error: 'ต้องมีข้อสอบอย่างน้อย 1 ข้อ' });
      return;
    }
    try {
      const saved = saveQuestionsServer(body.questions as ExamQuestion[], true);
      res.json({ questions: saved, customized: true });
    } catch {
      res.status(400).json({ error: 'รูปแบบคลังข้อสอบไม่ถูกต้อง' });
    }
  }
);

app.post(
  '/api/admin/questions/reset',
  requireAllowedOrigin,
  requireAuth,
  requireVerifiedStaff,
  (_req, res) => {
    const saved = saveQuestionsServer(DEFAULT_QUESTIONS, false);
    res.json({ questions: saved, customized: false });
  }
);

// =========================================================================
// OWNER-ONLY ROUTES (ADMIN APPOINTMENT & SECRET PASSCODE)
// =========================================================================

app.post(
  '/api/owner/admin-code',
  requireAllowedOrigin,
  requireAuth,
  requireOwner,
  (req: AuthedRequest, res) => {
    const body = (req.body ?? {}) as { code?: unknown };
    const rawCode = typeof body.code === 'string' ? body.code : '';
    try {
      const meta = saveAdminPasscodeServer(rawCode, actorLabelFromUser(req.sessionEntry!.user));
      res.json({ adminSecurity: meta });
    } catch {
      res.status(400).json({ error: 'รหัสยืนยันผู้ดูแลต้องมีความยาว 4–64 ตัวอักษร' });
    }
  }
);

app.post(
  '/api/owner/admins/:uid/appoint',
  requireAllowedOrigin,
  requireAuth,
  requireOwner,
  (req: AuthedRequest, res) => {
    const uid = String(req.params['uid'] || '');
    if (!isValidSafeUid(uid)) {
      res.status(400).json({ error: 'รหัสสมาชิกไม่ถูกต้อง' });
      return;
    }
    const body = (req.body ?? {}) as { positionTitle?: unknown };
    const positionTitle =
      typeof body.positionTitle === 'string' ? body.positionTitle.trim() : undefined;

    try {
      appointAdminServer({
        targetUid: uid,
        ownerLabel: actorLabelFromUser(req.sessionEntry!.user),
        positionTitle,
      });
      res.json({ ok: true });
    } catch {
      res.status(404).json({ error: 'ไม่พบบัญชีสมาชิกที่ต้องการแต่งตั้ง' });
    }
  }
);

app.post(
  '/api/owner/admins/:uid/revoke',
  requireAllowedOrigin,
  requireAuth,
  requireOwner,
  (req: AuthedRequest, res) => {
    const uid = String(req.params['uid'] || '');
    if (!isValidSafeUid(uid)) {
      res.status(400).json({ error: 'รหัสสมาชิกไม่ถูกต้อง' });
      return;
    }
    revokeAdminServer(uid, actorLabelFromUser(req.sessionEntry!.user));
    res.json({ ok: true });
  }
);

// =========================================================================
// VITE DEV MIDDLEWARE / PRODUCTION STATIC DIST
// =========================================================================

async function startServer() {
  const port = Number(process.env['PORT'] || 3000);
  if (process.env['NODE_ENV'] !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve('dist');
    app.use(express.static(distPath));
    app.get(/.*/, (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Imperial Academy server listening on http://0.0.0.0:${port}`);
  });
}

void startServer();
