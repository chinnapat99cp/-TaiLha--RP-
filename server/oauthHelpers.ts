import crypto from 'node:crypto';

const STATE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_PENDING_STATES = 1000;
const CLAIM_TTL_MS = 2 * 60 * 1000; // 2 minutes
const MAX_PENDING_CLAIMS = 1000;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const MAX_SESSIONS = 5000;

export interface DiscordUserIdentity {
  id: string;
  username: string;
  globalName: string | null;
  avatarUrl: string | null;
  email: string;
  emailVerified: boolean;
}

interface PendingStateEntry {
  nonceHash: string;
  expiresAt: number;
}

interface PendingClaimEntry {
  state: string;
  code: string;
  expiresAt: number;
}

export interface SessionEntry {
  accessToken: string;
  user: DiscordUserIdentity;
  verifiedPasscodeVersion: number | null;
  expiresAt: number;
}

const globalStore = globalThis as typeof globalThis & {
  __oauthPendingStates?: Map<string, PendingStateEntry>;
  __oauthPendingClaims?: Map<string, PendingClaimEntry>;
  __oauthSessions?: Map<string, SessionEntry>;
};

const pendingStates = (globalStore.__oauthPendingStates ??= new Map());
const pendingClaims = (globalStore.__oauthPendingClaims ??= new Map());
const sessions = (globalStore.__oauthSessions ??= new Map());

export const STATE_COOKIE_NAME = 'oauth_state_nonce';
export const SESSION_COOKIE_NAME = 'oauth_session';

export function getAppUrl(): string {
  const raw = process.env['APP_URL'] || 'http://localhost:3000';
  return raw.replace(/\/+$/, '');
}

export function getExpectedOrigin(): string {
  return new URL(getAppUrl()).origin;
}

export function isAllowedRequestOrigin(originHeader: string | undefined): boolean {
  if (!originHeader) return false;
  if (originHeader === getExpectedOrigin()) return true;
  // Also allow local development origin when APP_URL is unset
  if (!process.env['APP_URL'] && originHeader === 'http://localhost:3000') return true;
  return false;
}

export function getRedirectUri(callbackPath = '/auth/callback'): string {
  return `${getAppUrl()}${callbackPath}`;
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function createOAuthState(): { state: string; nonce: string } {
  const now = Date.now();
  for (const [key, entry] of pendingStates.entries()) {
    if (entry.expiresAt <= now) pendingStates.delete(key);
  }
  while (pendingStates.size >= MAX_PENDING_STATES) {
    const oldestKey = pendingStates.keys().next().value;
    if (!oldestKey) break;
    pendingStates.delete(oldestKey);
  }
  const state = crypto.randomBytes(32).toString('hex');
  const nonce = crypto.randomBytes(32).toString('hex');
  pendingStates.set(state, {
    nonceHash: sha256Hex(nonce),
    expiresAt: now + STATE_TTL_MS,
  });
  return { state, nonce };
}

export function hasValidPendingState(incomingState: string | undefined): boolean {
  if (!incomingState) return false;
  const entry = pendingStates.get(incomingState);
  if (!entry) return false;
  if (entry.expiresAt <= Date.now()) {
    pendingStates.delete(incomingState);
    return false;
  }
  return true;
}

export function createPendingClaim(state: string, code: string): string {
  const now = Date.now();
  for (const [key, entry] of pendingClaims.entries()) {
    if (entry.expiresAt <= now) pendingClaims.delete(key);
  }
  while (pendingClaims.size >= MAX_PENDING_CLAIMS) {
    const oldestKey = pendingClaims.keys().next().value;
    if (!oldestKey) break;
    pendingClaims.delete(oldestKey);
  }
  const claimId = crypto.randomBytes(32).toString('hex');
  pendingClaims.set(claimId, {
    state,
    code,
    expiresAt: now + CLAIM_TTL_MS,
  });
  return claimId;
}

export function consumePendingClaim(
  claimId: string | undefined,
  expectedState: string | undefined
): string | null {
  if (!claimId || !expectedState) return null;
  const entry = pendingClaims.get(claimId);
  if (!entry) return null;
  pendingClaims.delete(claimId); // Single-use
  if (entry.expiresAt <= Date.now()) return null;
  if (entry.state !== expectedState) return null;
  return entry.code;
}

export function consumeOAuthState(
  incomingState: string | undefined,
  cookieNonce: string | undefined
): boolean {
  if (!incomingState || !cookieNonce) return false;
  const entry = pendingStates.get(incomingState);
  if (!entry) return false;
  pendingStates.delete(incomingState); // Single-use
  if (entry.expiresAt <= Date.now()) return false;

  const expectedBuf = Buffer.from(entry.nonceHash, 'utf8');
  const actualBuf = Buffer.from(sha256Hex(cookieNonce), 'utf8');
  return (
    expectedBuf.length === actualBuf.length &&
    crypto.timingSafeEqual(expectedBuf, actualBuf)
  );
}

export function saveSession(
  sessionId: string,
  accessToken: string,
  user: DiscordUserIdentity
): void {
  const now = Date.now();
  for (const [key, entry] of sessions.entries()) {
    if (entry.expiresAt <= now) sessions.delete(key);
  }
  while (sessions.size >= MAX_SESSIONS) {
    const oldestKey = sessions.keys().next().value;
    if (!oldestKey) break;
    sessions.delete(oldestKey);
  }
  sessions.set(sessionId, {
    accessToken,
    user,
    verifiedPasscodeVersion: null,
    expiresAt: now + SESSION_TTL_MS,
  });
}

export function getSession(sessionId: string | undefined): SessionEntry | null {
  if (!sessionId) return null;
  const entry = sessions.get(sessionId);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    sessions.delete(sessionId);
    return null;
  }
  return entry;
}

export function updateSessionUser(sessionId: string, user: DiscordUserIdentity): void {
  const entry = sessions.get(sessionId);
  if (!entry) return;
  entry.user = user;
}

export function setSessionVerifiedPasscodeVersion(sessionId: string, version: number | null): void {
  const entry = sessions.get(sessionId);
  if (!entry) return;
  entry.verifiedPasscodeVersion = version;
}

export function deleteSession(sessionId: string | undefined): void {
  if (sessionId) sessions.delete(sessionId);
}

export function hashPasscodeScrypt(rawCode: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(rawCode.trim(), salt, 32).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPasscodeScrypt(rawCode: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const derivedHex = crypto.scryptSync(rawCode.trim(), salt, 32).toString('hex');
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  const actualBuf = Buffer.from(derivedHex, 'hex');
  return (
    expectedBuf.length === actualBuf.length &&
    crypto.timingSafeEqual(expectedBuf, actualBuf)
  );
}

export function buildDiscordAvatarUrl(
  userId: string,
  avatarHash: string | null | undefined
): string | null {
  if (!avatarHash) return null;
  const ext = avatarHash.startsWith('a_') ? 'gif' : 'png';
  return `https://cdn.discordapp.com/avatars/${encodeURIComponent(userId)}/${encodeURIComponent(avatarHash)}.${ext}?size=128`;
}

export function renderOAuthClaimHtml(claimId: string, state: string): string {
  const payload = { type: 'OAUTH_AUTH_CLAIM', claimId, state };
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');

  return `<!doctype html>
<html lang="th">
  <head><meta charset="utf-8" /><title>Discord OAuth — สำนักศึกษาหลวง</title></head>
  <body style="font-family:sans-serif;padding:24px;background:#FAF9F6;color:#162A20;">
    <script>
      (function () {
        var msg = ${safeJson};
        if (window.opener) {
          window.opener.postMessage(msg, window.location.origin);
          window.close();
        } else {
          document.getElementById('status').textContent =
            'กรุณากดเข้าสู่ระบบจากหน้าหลักของสำนักศึกษาหลวง (เบราว์เซอร์บล็อกคุกกี้ข้ามเว็บไซต์)';
        }
      })();
    </script>
    <p id="status">กำลังยืนยันการเชื่อมต่อบัญชี Discord... หน้าต่างนี้จะปิดโดยอัตโนมัติ</p>
  </body>
</html>`;
}

export function renderOAuthCallbackHtml(
  success: boolean,
  errorMessage?: string
): string {
  const payload = success
    ? { type: 'OAUTH_AUTH_SUCCESS' }
    : { type: 'OAUTH_AUTH_ERROR', error: errorMessage || 'ไม่สามารถยืนยันตัวตนกับ Discord ได้' };
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const statusText = success
    ? 'เชื่อมต่อบัญชี Discord สำเร็จ หน้าต่างนี้จะปิดโดยอัตโนมัติ'
    : 'ไม่สามารถเชื่อมต่อบัญชี Discord ได้ กรุณาปิดหน้าต่างนี้แล้วลองใหม่อีกครั้ง';

  return `<!doctype html>
<html lang="th">
  <head><meta charset="utf-8" /><title>Discord OAuth — สำนักศึกษาหลวง</title></head>
  <body style="font-family:sans-serif;padding:24px;background:#FAF9F6;color:#162A20;">
    <script>
      (function () {
        var msg = ${safeJson};
        if (window.opener) {
          window.opener.postMessage(msg, window.location.origin);
          window.close();
        } else {
          window.location.href = '/';
        }
      })();
    </script>
    <p>${statusText}</p>
  </body>
</html>`;
}
