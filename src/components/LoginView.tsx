import React, { useEffect, useRef, useState } from 'react';
import {
  Award,
  ClipboardList,
  Crown,
  Eye,
  EyeOff,
  FilePenLine,
  Info,
  KeyRound,
  Lock,
  LogIn,
  RefreshCw,
  Shield,
  ShieldCheck,
  User,
} from 'lucide-react';
import {
  completeDiscordOAuthApi,
  fetchAuthStatus,
  fetchDiscordAuthUrl,
  formatRemainingCooldown,
  getCooldownStatus,
} from '../lib/apiClient';
import { isTrustedOAuthOrigin } from '../lib/oauthOrigin';
import {
  AdminRegistration,
  AdminSecurityConfig,
  CandidateProfile,
  OWNER_EMAIL,
  SessionState,
} from '../types';
import { AcademyEmblem } from './AcademyArtwork';

interface LoginViewProps {
  totalQuestions: number;
  passThreshold: number;
  discordConfigured: boolean;
  session: SessionState | null;
  candidateProfile: CandidateProfile | null;
  myAdminReg: AdminRegistration | null;
  myAttemptCount: number;
  adminSecurityConfig: AdminSecurityConfig | null;
  isAdminPasscodeVerified: boolean;
  onAuthCompleted: () => Promise<void>;
  onSyncDiscord: () => Promise<void>;
  onVerifyAdminPasscode: (code: string) => Promise<{ ok: boolean; error?: string }>;
  onSaveCandidateProfile: (characterName: string, rankTitle: string) => Promise<void>;
  onSubmitAdminReg: (displayName: string, positionTitle: string, note: string) => Promise<void>;
  onGoToWelcome: () => void;
  onGoToExam: () => void;
  onGoToAdmin: () => void;
  onViewSamplePass: () => void;
  onViewLatestResult: () => void;
}

const DiscordMark: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="currentColor"
    aria-hidden="true"
    className={className}
  >
    <path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994.021-.041.001-.09-.041-.106a13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.028zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z" />
  </svg>
);

export const LoginView: React.FC<LoginViewProps> = ({
  totalQuestions,
  passThreshold,
  discordConfigured,
  session,
  candidateProfile,
  myAdminReg,
  myAttemptCount,
  adminSecurityConfig,
  isAdminPasscodeVerified,
  onAuthCompleted,
  onSyncDiscord,
  onVerifyAdminPasscode,
  onSaveCandidateProfile,
  onSubmitAdminReg,
  onGoToWelcome,
  onGoToExam,
  onGoToAdmin,
  onViewSamplePass,
  onViewLatestResult,
}) => {
  const [roleTab, setRoleTab] = useState<'candidate' | 'admin'>(
    session?.role === 'admin' || session?.role === 'owner' ? 'admin' : 'candidate'
  );
  const [authError, setAuthError] = useState('');
  const [isConnecting, setIsConnecting] = useState(false);
  const [isSyncingProfile, setIsSyncingProfile] = useState(false);
  const [syncMessage, setSyncMessage] = useState('');

  const popupRef = useRef<Window | null>(null);
  const pollTimerRef = useRef<number | null>(null);
  const pendingOAuthRef = useRef<{ state: string; bindingNonce: string } | null>(null);

  // Candidate registration fields
  const [charName, setCharName] = useState(candidateProfile?.characterName ?? '');
  const [rankTitle, setRankTitle] = useState(candidateProfile?.rankTitle ?? 'สมาชิก');
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileMessage, setProfileMessage] = useState('');

  // Admin passcode verification fields (for appointed admins)
  const [passcodeInput, setPasscodeInput] = useState('');
  const [showPasscode, setShowPasscode] = useState(false);
  const [passcodeError, setPasscodeError] = useState('');
  const [isVerifyingPasscode, setIsVerifyingPasscode] = useState(false);

  // Admin registration fields
  const [adminDisplayName, setAdminDisplayName] = useState(myAdminReg?.displayName ?? '');
  const [adminPosition, setAdminPosition] = useState(
    myAdminReg?.positionTitle ?? 'อาจารย์ผู้คุมสอบ'
  );
  const [adminNote, setAdminNote] = useState(myAdminReg?.note ?? '');
  const [adminSaving, setAdminSaving] = useState(false);
  const [adminMessage, setAdminMessage] = useState('');

  const stopPolling = () => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  };

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (!isTrustedOAuthOrigin(event.origin)) return;
      if (!popupRef.current || event.source !== popupRef.current) return;
      const data = event.data as {
        type?: string;
        error?: string;
        claimId?: string;
        state?: string;
      } | null;

      if (data?.type === 'OAUTH_AUTH_CLAIM' && data.claimId && data.state) {
        stopPolling();
        popupRef.current = null;
        const pending = pendingOAuthRef.current;
        pendingOAuthRef.current = null;

        if (!pending || pending.state !== data.state) {
          setIsConnecting(false);
          setAuthError('การยืนยันตัวตนไม่ตรงกับเซสชันปัจจุบัน กรุณาลองใหม่อีกครั้ง');
          return;
        }

        void (async () => {
          try {
            await completeDiscordOAuthApi({
              claimId: data.claimId!,
              state: data.state!,
              bindingNonce: pending.bindingNonce,
            });
            setAuthError('');
            await onAuthCompleted();
          } catch (err) {
            setAuthError(
              err instanceof Error ? err.message : 'ไม่สามารถเชื่อมต่อบัญชี Discord ได้'
            );
          } finally {
            setIsConnecting(false);
          }
        })();
      } else if (data?.type === 'OAUTH_AUTH_SUCCESS') {
        stopPolling();
        popupRef.current = null;
        pendingOAuthRef.current = null;
        setIsConnecting(false);
        setAuthError('');
        void onAuthCompleted();
      } else if (data?.type === 'OAUTH_AUTH_ERROR') {
        stopPolling();
        popupRef.current = null;
        pendingOAuthRef.current = null;
        setIsConnecting(false);
        setAuthError(data.error || 'ไม่สามารถเชื่อมต่อบัญชี Discord ได้');
      }
    };

    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
      stopPolling();
    };
  }, [onAuthCompleted]);

  useEffect(() => {
    if (candidateProfile) {
      setCharName(candidateProfile.characterName);
      setRankTitle(candidateProfile.rankTitle || 'สมาชิก');
    } else if (session && !charName) {
      setCharName(session.discordGlobalName || session.discordUsername);
    }
  }, [candidateProfile, session]);

  useEffect(() => {
    if (myAdminReg) {
      setAdminDisplayName(myAdminReg.displayName);
      setAdminPosition(myAdminReg.positionTitle);
      setAdminNote(myAdminReg.note);
    } else if (session && !adminDisplayName) {
      setAdminDisplayName(session.discordGlobalName || session.discordUsername);
    }
  }, [myAdminReg, session]);

  const handleDiscordConnect = async () => {
    setAuthError('');
    setIsConnecting(true);
    try {
      const { url, state, bindingNonce } = await fetchDiscordAuthUrl();
      pendingOAuthRef.current = { state, bindingNonce };
      // Open Discord's authorization URL directly in a popup (never a container route)
      const popup = window.open(url, 'discord_oauth_popup', 'width=560,height=720');
      if (!popup) {
        pendingOAuthRef.current = null;
        setIsConnecting(false);
        setAuthError('เบราว์เซอร์บล็อกหน้าต่างป๊อปอัป กรุณาอนุญาตป๊อปอัปสำหรับเว็บนี้แล้วลองใหม่อีกครั้ง');
        return;
      }

      popupRef.current = popup;
      stopPolling();
      pollTimerRef.current = window.setInterval(async () => {
        if (!popup.closed) return;
        stopPolling();
        popupRef.current = null;
        setIsConnecting(false);
        try {
          const status = await fetchAuthStatus();
          if (status.connected) {
            await onAuthCompleted();
          }
        } catch {
          // Ignore transient status check errors on manual close
        }
      }, 500);
    } catch (err) {
      setIsConnecting(false);
      setAuthError(err instanceof Error ? err.message : 'ไม่สามารถเริ่มการเชื่อมต่อ Discord ได้');
    }
  };

  const handleSyncClick = async () => {
    setIsSyncingProfile(true);
    setSyncMessage('');
    try {
      await onSyncDiscord();
      setSyncMessage('ซิงค์ชื่อ รูปโปรไฟล์ และอีเมลจากบัญชี Discord ล่าสุดแล้ว');
    } catch (err) {
      setSyncMessage(err instanceof Error ? err.message : 'ไม่สามารถซิงค์ข้อมูลจาก Discord ได้');
    } finally {
      setIsSyncingProfile(false);
    }
  };

  const handleCandidateRegistration = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!charName.trim()) {
      setProfileMessage('กรุณาระบุชื่อตัวละครในเกมก่อนบันทึกข้อมูล');
      return;
    }
    setProfileSaving(true);
    setProfileMessage('');
    try {
      await onSaveCandidateProfile(charName.trim(), rankTitle.trim() || 'สมาชิก');
      setProfileMessage('บันทึกข้อมูลลงทะเบียนผู้เข้าสอบเรียบร้อยแล้ว');
    } catch (err) {
      setProfileMessage(err instanceof Error ? err.message : 'ไม่สามารถบันทึกข้อมูลได้');
    } finally {
      setProfileSaving(false);
    }
  };

  const handleAdminRegistration = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminDisplayName.trim() || !adminPosition.trim()) {
      setAdminMessage('กรุณาระบุชื่อและตำแหน่งของผู้ดูแลให้ครบถ้วน');
      return;
    }
    setAdminSaving(true);
    setAdminMessage('');
    try {
      await onSubmitAdminReg(adminDisplayName.trim(), adminPosition.trim(), adminNote.trim());
      setAdminMessage('ส่งคำขอลงทะเบียนผู้ดูแลเรียบร้อยแล้ว (ข้อมูลนี้มีเฉพาะเจ้าของระบบเท่านั้นที่มองเห็น)');
    } catch (err) {
      setAdminMessage(err instanceof Error ? err.message : 'ไม่สามารถส่งคำขอลงทะเบียนได้');
    } finally {
      setAdminSaving(false);
    }
  };

  const handleVerifyPasscodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passcodeInput.trim()) {
      setPasscodeError('กรุณากรอกรหัสยืนยันผู้ดูแลที่เจ้าของระบบกำหนด');
      return;
    }
    setIsVerifyingPasscode(true);
    setPasscodeError('');
    try {
      const res = await onVerifyAdminPasscode(passcodeInput);
      if (res.ok) {
        setPasscodeInput('');
        onGoToAdmin();
      } else {
        setPasscodeError(res.error || 'รหัสยืนยันผู้ดูแลไม่ถูกต้อง');
      }
    } finally {
      setIsVerifyingPasscode(false);
    }
  };

  const cooldown = getCooldownStatus(candidateProfile);
  const isOwner = session?.role === 'owner';
  const isAppointedAdmin = session?.role === 'admin';
  const callbackPreviewUrl = `${window.location.origin}/auth/callback`;

  return (
    <div className="grid grid-cols-1 md:grid-cols-12 gap-gutter-xl items-start">
      {/* Left Column: Imperial Academy Emblem & Policy Summary */}
      <aside className="md:col-span-5 flex flex-col items-center text-center gap-gutter-md p-gutter-lg rounded bg-jade-field border border-bronze-gold text-light-on-primary-container">
        <AcademyEmblem className="w-40 md:w-48" />
        <div className="flex flex-col gap-gutter-xs">
          <h1 className="font-headline text-headline-lg text-light-on-primary-container text-balance">
            หอสอบสำนักศึกษาหลวง
          </h1>
          <p className="font-body text-body-md text-light-secondary-container text-pretty tabular-nums">
            {totalQuestions} ข้อ · เวลา 5 นาที · เว้นระยะสอบใหม่ 7 วัน · เกณฑ์ผ่าน {passThreshold}+ คะแนน
          </p>
        </div>
        <div className="w-full pt-gutter-sm border-t border-bronze-gold flex flex-col gap-1.5 text-left">
          <div className="flex items-center gap-gutter-xs text-light-secondary-container">
            <DiscordMark className="w-4 h-4 shrink-0" />
            <span className="font-label text-label-sm">ลงทะเบียนและซิงค์โปรไฟล์ด้วยบัญชี Discord</span>
          </div>
          <div className="flex items-center gap-gutter-xs text-light-secondary-container">
            <Shield className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="font-label text-label-sm">แยกสิทธิ์สมาชิก ผู้ดูแล และเจ้าของระบบ</span>
          </div>
        </div>
      </aside>

      {/* Right Column: Discord OAuth & Role Panels */}
      <section className="md:col-span-7 flex flex-col gap-gutter-lg">
        {!session ? (
          <div className="flex flex-col gap-gutter-md">
            <div className="flex flex-col gap-gutter-xs">
              <h2 className="font-headline text-headline-md text-light-on-surface">
                เข้าสู่ระบบและซิงค์ด้วยบัญชี Discord
              </h2>
              <p className="font-body text-body-md text-light-on-surface-variant">
                เชื่อมต่อบัญชี Discord เพื่อลงทะเบียนเป็นสมาชิก ซิงค์ชื่อผู้ใช้ รูปโปรไฟล์ ประวัติการสอบ และสิทธิ์การเข้าสอบรอบถัดไปของท่านโดยอัตโนมัติ
              </p>
            </div>

            <button
              type="button"
              disabled={isConnecting}
              onClick={() => void handleDiscordConnect()}
              className="inline-flex items-center justify-center gap-gutter-sm px-gutter-xl py-gutter-md rounded bg-light-primary text-light-on-primary border border-bronze-gold font-label text-label-lg hover:bg-light-primary-container focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bronze-gold disabled:opacity-60 cursor-pointer"
            >
              <DiscordMark className="w-5 h-5 shrink-0" />
              <span>
                {isConnecting
                  ? 'กำลังเปิดหน้าต่างยืนยันตัวตน Discord...'
                  : 'เข้าสู่ระบบด้วยบัญชี Discord'}
              </span>
            </button>

            {authError && (
              <div
                role="alert"
                className="p-gutter-sm rounded bg-light-error-container text-light-on-error-container border border-light-error flex items-start gap-gutter-sm"
              >
                <Info className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span className="font-body text-body-md">{authError}</span>
              </div>
            )}

            {!discordConfigured && (
              <div className="p-gutter-md rounded bg-light-secondary-container border border-bronze-gold text-light-on-secondary-container flex flex-col gap-1.5">
                <span className="font-title text-title-md">
                  รอตั้งค่า Discord OAuth Credentials
                </span>
                <p className="font-body text-body-md">
                  เจ้าของแอปกรุณาเพิ่ม <code className="font-mono">DISCORD_CLIENT_ID</code> และ{' '}
                  <code className="font-mono">DISCORD_CLIENT_SECRET</code> ในเมนู{' '}
                  <strong>Settings &gt; Secrets</strong> และเพิ่ม Redirect URL นี้ใน Discord Developer Portal:
                </p>
                <code className="p-2 rounded bg-light-surface border border-light-outline-variant font-mono text-label-sm break-all text-light-on-surface">
                  {callbackPreviewUrl}
                </code>
              </div>
            )}

            <div className="p-gutter-md rounded bg-light-surface-container-low border border-light-outline-variant flex flex-col gap-1">
              <span className="font-label text-label-sm font-semibold text-light-on-surface">
                หมายเหตุเรื่องสิทธิ์การใช้งาน
              </span>
              <p className="font-body text-body-md text-light-on-surface-variant">
                บัญชี Discord ที่เชื่อมต่อเข้ามาใหม่ทุกบัญชีจะได้รับสถานะเป็น <strong>สมาชิก</strong> โดยอัตโนมัติ มีเพียงบัญชีเจ้าของระบบเท่านั้นที่สามารถเลือกแต่งตั้งสมาชิกเป็นผู้ดูแลและกำหนดรหัสยืนยันผู้ดูแลได้
              </p>
            </div>
          </div>
        ) : (
          /* Signed-in with Discord: Profile Sync Card + Role Tabs */
          <>
            <div className="p-gutter-md rounded bg-light-surface-container-low border border-light-outline-variant flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-md">
              <div className="flex items-center gap-gutter-sm">
                {session.discordAvatarUrl ? (
                  <img
                    src={session.discordAvatarUrl}
                    alt={`รูปโปรไฟล์ Discord ของ ${session.discordUsername}`}
                    className="w-11 h-11 rounded-full border border-bronze-gold object-cover shrink-0"
                  />
                ) : (
                  <div className="w-11 h-11 rounded-full bg-jade-field border border-bronze-gold flex items-center justify-center text-light-secondary-container shrink-0">
                    <DiscordMark className="w-5 h-5" />
                  </div>
                )}
                <div className="flex flex-col">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-title text-title-md text-light-on-surface">
                      {session.discordGlobalName || session.discordUsername}
                    </span>
                    <span className="font-mono text-label-sm text-light-on-surface-variant">
                      @{session.discordUsername}
                    </span>
                  </div>
                  <span className="font-label text-label-sm text-light-on-surface-variant">
                    {session.email || `Discord ID: ${session.discordId}`}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-gutter-sm">
                <span className="inline-flex items-center gap-1.5 font-label text-label-sm font-semibold text-light-secondary">
                  {session.role === 'owner' ? (
                    <Crown className="w-4 h-4 shrink-0" aria-hidden="true" />
                  ) : (
                    <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                  )}
                  {session.role === 'owner'
                    ? 'ยศเจ้าของระบบ'
                    : session.role === 'admin'
                      ? 'ผู้ดูแลระบบ (ได้รับเลือกจากเจ้าของ)'
                      : 'สมาชิก'}
                </span>

                <button
                  type="button"
                  disabled={isSyncingProfile}
                  onClick={() => void handleSyncClick()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-light-outline bg-light-surface text-light-on-surface font-label text-label-sm hover:border-bronze-gold disabled:opacity-60 cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 shrink-0 ${isSyncingProfile ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  <span>ซิงค์กับ Discord</span>
                </button>
              </div>
            </div>

            {syncMessage && (
              <p className="font-label text-label-sm text-success -mt-2">{syncMessage}</p>
            )}

            {/* Role Switcher Tabs */}
            <div
              role="tablist"
              aria-label="เลือกบทบาทการใช้งาน"
              className="grid grid-cols-2 gap-gutter-xs p-gutter-xs rounded bg-light-surface-container border border-light-outline-variant"
            >
              <button
                type="button"
                role="tab"
                aria-selected={roleTab === 'candidate'}
                onClick={() => setRoleTab('candidate')}
                className={`flex items-center justify-center gap-gutter-xs px-gutter-md py-gutter-sm rounded border font-label text-label-lg whitespace-nowrap cursor-pointer ${
                  roleTab === 'candidate'
                    ? 'bg-light-primary text-light-on-primary border-bronze-gold'
                    : 'bg-transparent text-light-on-surface-variant border-transparent hover:bg-light-surface-container-high'
                }`}
              >
                <User className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>ข้อมูลผู้เข้าสอบ</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={roleTab === 'admin'}
                onClick={() => setRoleTab('admin')}
                className={`flex items-center justify-center gap-gutter-xs px-gutter-md py-gutter-sm rounded border font-label text-label-lg whitespace-nowrap cursor-pointer ${
                  roleTab === 'admin'
                    ? 'bg-light-primary text-light-on-primary border-bronze-gold'
                    : 'bg-transparent text-light-on-surface-variant border-transparent hover:bg-light-surface-container-high'
                }`}
              >
                <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>ระบบผู้ดูแล / เจ้าของ</span>
              </button>
            </div>

            {/* PANEL 1: CANDIDATE PROFILE & REGISTRATION */}
            {roleTab === 'candidate' && (
              <form
                onSubmit={handleCandidateRegistration}
                className="flex flex-col gap-gutter-md"
                noValidate
              >
                <div className="flex flex-col gap-gutter-xs">
                  <h2 className="font-headline text-headline-md text-light-on-surface">
                    ลงทะเบียนข้อมูลผู้เข้าสอบขุนนางขั้น 9
                  </h2>
                  <p className="font-body text-body-md text-light-on-surface-variant">
                    ข้อมูลการลงทะเบียน ชื่อตัวละคร และประวัติการสอบทั้งหมดจะถูกผูกและซิงค์ไว้กับบัญชี Discord ของท่านเพื่อให้ผู้ดูแลตรวจสอบได้
                  </p>
                </div>

                <label className="flex flex-col gap-gutter-xs">
                  <span className="font-label text-label-lg text-light-on-surface">
                    ชื่อตัวละครในเกม (Roblox / ชื่อที่ใช้สอบ)
                  </span>
                  <input
                    type="text"
                    maxLength={80}
                    value={charName}
                    onChange={(e) => setCharName(e.target.value)}
                    placeholder="กรอกชื่อตัวละครในเกมของท่าน"
                    className="w-full px-gutter-md py-gutter-sm rounded bg-light-surface-bright text-light-on-surface border border-light-outline font-body text-body-md focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary"
                  />
                </label>

                <label className="flex flex-col gap-gutter-xs">
                  <span className="font-label text-label-lg text-light-on-surface">
                    ตำแหน่งหรือสังกัดปัจจุบัน
                  </span>
                  <input
                    type="text"
                    maxLength={80}
                    value={rankTitle}
                    onChange={(e) => setRankTitle(e.target.value)}
                    placeholder="เช่น สมาชิก / เจ้าหน้าที่ฝึกหัด / สังกัดกองธง"
                    className="w-full px-gutter-md py-gutter-sm rounded bg-light-surface-bright text-light-on-surface border border-light-outline font-body text-body-md focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary"
                  />
                </label>

                {profileMessage && (
                  <p className="font-label text-label-sm text-success">{profileMessage}</p>
                )}

                <button
                  type="submit"
                  disabled={profileSaving}
                  className="inline-flex items-center justify-center gap-gutter-sm px-gutter-xl py-gutter-md rounded bg-light-primary text-light-on-primary border border-bronze-gold font-label text-label-lg hover:bg-light-primary-container disabled:opacity-60 cursor-pointer"
                >
                  <LogIn className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>
                    {profileSaving
                      ? 'กำลังบันทึก...'
                      : candidateProfile
                        ? 'อัปเดตข้อมูลผู้เข้าสอบ'
                        : 'บันทึกข้อมูลลงทะเบียนผู้เข้าสอบ'}
                  </span>
                </button>

                {candidateProfile && (
                  <div className="p-gutter-md rounded bg-light-secondary-container border border-bronze-gold flex flex-col gap-gutter-sm">
                    <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
                      <span className="font-headline text-title-md text-light-on-secondary-container">
                        {candidateProfile.characterName}
                      </span>
                      <span
                        className={`font-label text-label-sm font-semibold ${
                          cooldown.canTakeExam ? 'text-success' : 'text-light-tertiary'
                        }`}
                      >
                        {cooldown.canTakeExam
                          ? 'พร้อมเข้าสอบ'
                          : `เว้นระยะอีก ${formatRemainingCooldown(cooldown.remainingMs)}`}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-gutter-sm">
                      <button
                        type="button"
                        disabled={!cooldown.canTakeExam}
                        onClick={onGoToExam}
                        className="inline-flex items-center justify-center gap-gutter-xs px-gutter-lg py-gutter-sm rounded bg-light-primary text-light-on-primary border border-bronze-gold font-label text-label-lg hover:bg-light-primary-container disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
                      >
                        {cooldown.canTakeExam ? (
                          <FilePenLine className="w-4 h-4 shrink-0" aria-hidden="true" />
                        ) : (
                          <Lock className="w-4 h-4 shrink-0" aria-hidden="true" />
                        )}
                        <span>
                          {cooldown.canTakeExam
                            ? `เข้าสู่ห้องสอบ (${totalQuestions} ข้อ · 5 นาที)`
                            : 'รอครบ 7 วัน'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={onGoToWelcome}
                        className="px-gutter-md py-gutter-sm rounded bg-light-surface text-light-on-surface border border-bronze-gold font-label text-label-sm hover:bg-light-surface-container cursor-pointer whitespace-nowrap"
                      >
                        หน้าคำชี้แจง
                      </button>

                      {myAttemptCount > 0 && (
                        <button
                          type="button"
                          onClick={onViewLatestResult}
                          className="inline-flex items-center gap-1.5 px-gutter-md py-gutter-sm rounded bg-light-surface text-light-on-surface border border-light-outline font-label text-label-sm hover:bg-light-surface-container cursor-pointer whitespace-nowrap"
                        >
                          <Award className="w-4 h-4 shrink-0" aria-hidden="true" />
                          <span>ผลสอบล่าสุด ({myAttemptCount})</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </form>
            )}

            {/* PANEL 2: ADMIN / OWNER ACCESS & REGISTRATION */}
            {roleTab === 'admin' && (
              <div className="flex flex-col gap-gutter-md">
                {isOwner ? (
                  <div className="p-gutter-lg rounded bg-light-secondary-container border border-bronze-gold flex flex-col gap-gutter-sm">
                    <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
                      <span className="font-headline text-title-md text-light-on-secondary-container">
                        ยืนยันสิทธิ์ยศเจ้าของระบบ
                      </span>
                      <span className="font-label text-label-sm text-success font-semibold">
                        สิทธิ์สูงสุด ({OWNER_EMAIL})
                      </span>
                    </div>
                    <p className="font-body text-body-md text-light-on-secondary-container">
                      เฉพาะบัญชีเจ้าของระบบเท่านั้นที่สามารถเลือกสมาชิก Discord ที่ล็อกอินแล้วมาแต่งตั้งเป็นผู้ดูแลระบบ กำหนดรหัสยืนยันผู้ดูแล ตรวจสอบทะเบียนผู้ดูแล และจัดการทุกส่วนของสำนักศึกษาหลวงได้
                    </p>
                    <div className="flex flex-wrap items-center gap-gutter-sm pt-gutter-xs">
                      <button
                        type="button"
                        onClick={onGoToAdmin}
                        className="inline-flex items-center gap-1.5 px-gutter-md py-gutter-sm rounded bg-light-primary text-light-on-primary border border-bronze-gold font-label text-label-sm hover:bg-light-primary-container cursor-pointer whitespace-nowrap"
                      >
                        <ClipboardList className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span>เปิดแผงเจ้าของระบบ</span>
                      </button>
                      <button
                        type="button"
                        onClick={onViewSamplePass}
                        className="px-gutter-md py-gutter-sm rounded bg-light-surface text-light-on-surface border border-light-outline font-label text-label-sm hover:bg-light-surface-container cursor-pointer whitespace-nowrap"
                      >
                        ดูตัวอย่างใบประกาศสอบผ่าน
                      </button>
                    </div>
                  </div>
                ) : isAppointedAdmin ? (
                  isAdminPasscodeVerified ? (
                    <div className="p-gutter-lg rounded bg-light-secondary-container border border-bronze-gold flex flex-col gap-gutter-sm">
                      <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
                        <span className="font-headline text-title-md text-light-on-secondary-container">
                          ยืนยันสิทธิ์ผู้ดูแลระบบสำเร็จ
                        </span>
                        <span className="font-label text-label-sm text-success font-semibold">
                          ปลดล็อกแล้ว
                        </span>
                      </div>
                      <p className="font-body text-body-md text-light-on-secondary-container">
                        ผู้ดูแลระบบสามารถดูข้อมูลลงทะเบียนผู้เข้าสอบ ประวัติการสอบรายบุคคล ปรับสิทธิ์สอบก่อนครบ 7 วัน และจัดการคลังข้อสอบได้ (ทะเบียนผู้ดูแลและการตั้งรหัสยืนยันสงวนไว้เฉพาะยศเจ้าของ)
                      </p>
                      <div className="flex flex-wrap items-center gap-gutter-sm pt-gutter-xs">
                        <button
                          type="button"
                          onClick={onGoToAdmin}
                          className="inline-flex items-center gap-1.5 px-gutter-md py-gutter-sm rounded bg-light-primary text-light-on-primary border border-bronze-gold font-label text-label-sm hover:bg-light-primary-container cursor-pointer whitespace-nowrap"
                        >
                          <ClipboardList className="w-4 h-4 shrink-0" aria-hidden="true" />
                          <span>เปิดแผงผู้ดูแลระบบ</span>
                        </button>
                        <button
                          type="button"
                          onClick={onViewSamplePass}
                          className="px-gutter-md py-gutter-sm rounded bg-light-surface text-light-on-surface border border-light-outline font-label text-label-sm hover:bg-light-surface-container cursor-pointer whitespace-nowrap"
                        >
                          ดูตัวอย่างใบประกาศสอบผ่าน
                        </button>
                      </div>
                    </div>
                  ) : (
                    <form
                      onSubmit={handleVerifyPasscodeSubmit}
                      className="p-gutter-lg rounded bg-light-secondary-container border border-bronze-gold flex flex-col gap-gutter-md"
                      noValidate
                    >
                      <div className="flex flex-col gap-1">
                        <div className="flex items-center gap-gutter-xs text-light-on-secondary-container">
                          <KeyRound className="w-5 h-5 shrink-0" aria-hidden="true" />
                          <h2 className="font-headline text-title-md">
                            กรอกรหัสยืนยันผู้ดูแลระบบ
                          </h2>
                        </div>
                        <p className="font-body text-body-md text-light-on-secondary-container">
                          บัญชี Discord ของท่านได้รับเลือกจากเจ้าของระบบให้เป็นผู้ดูแลแล้ว กรุณากรอกรหัสยืนยันที่เจ้าของระบบกำหนดเพื่อเข้าใช้งานแผงผู้ดูแล
                        </p>
                      </div>

                      {!adminSecurityConfig?.configured ? (
                        <div className="p-gutter-sm rounded bg-light-surface border border-light-outline text-light-on-surface font-body text-body-md">
                          เจ้าของระบบยังไม่ได้กำหนดรหัสยืนยันผู้ดูแล กรุณาติดต่อเจ้าของระบบเพื่อตั้งรหัสยืนยันก่อนเข้าใช้งาน
                        </div>
                      ) : (
                        <>
                          <label className="flex flex-col gap-1">
                            <span className="font-label text-label-sm text-light-on-secondary-container">
                              รหัสยืนยันผู้ดูแล (รู้เฉพาะเจ้าของและผู้ดูแล)
                            </span>
                            <div className="relative flex items-center">
                              <input
                                type={showPasscode ? 'text' : 'password'}
                                value={passcodeInput}
                                onChange={(e) => {
                                  setPasscodeInput(e.target.value);
                                  setPasscodeError('');
                                }}
                                placeholder="กรอกรหัสยืนยันที่ได้รับจากเจ้าของระบบ"
                                autoComplete="off"
                                className="w-full pr-11 px-gutter-md py-gutter-sm rounded bg-light-surface-bright text-light-on-surface border border-light-outline font-body text-body-md focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary"
                              />
                              <button
                                type="button"
                                onClick={() => setShowPasscode((prev) => !prev)}
                                aria-label={showPasscode ? 'ซ่อนรหัสยืนยัน' : 'แสดงรหัสยืนยัน'}
                                className="absolute right-2 p-gutter-xs text-light-on-surface-variant hover:text-light-on-surface cursor-pointer"
                              >
                                {showPasscode ? (
                                  <EyeOff className="w-4 h-4" aria-hidden="true" />
                                ) : (
                                  <Eye className="w-4 h-4" aria-hidden="true" />
                                )}
                              </button>
                            </div>
                          </label>

                          {passcodeError && (
                            <p className="font-label text-label-sm text-light-error">
                              {passcodeError}
                            </p>
                          )}

                          <button
                            type="submit"
                            disabled={isVerifyingPasscode}
                            className="inline-flex items-center justify-center gap-gutter-sm px-gutter-xl py-gutter-sm rounded bg-light-primary text-light-on-primary border border-bronze-gold font-label text-label-lg hover:bg-light-primary-container disabled:opacity-60 cursor-pointer"
                          >
                            <KeyRound className="w-4 h-4 shrink-0" aria-hidden="true" />
                            <span>
                              {isVerifyingPasscode
                                ? 'กำลังตรวจสอบรหัส...'
                                : 'ยืนยันรหัสและเปิดแผงผู้ดูแล'}
                            </span>
                          </button>
                        </>
                      )}
                    </form>
                  )
                ) : (
                  <form
                    onSubmit={handleAdminRegistration}
                    className="flex flex-col gap-gutter-md"
                    noValidate
                  >
                    <div className="p-gutter-md rounded bg-light-surface-container-low border border-light-outline-variant flex items-start gap-gutter-sm">
                      <Lock className="w-4 h-4 shrink-0 mt-1 text-light-secondary" aria-hidden="true" />
                      <div className="flex flex-col gap-0.5">
                        <span className="font-title text-title-md text-light-on-surface">
                          บัญชีของท่านอยู่ในสถานะสมาชิกทั่วไป
                        </span>
                        <p className="font-body text-body-md text-light-on-surface-variant">
                          บัญชี Discord ที่เชื่อมต่อเข้ามาทุกบัญชีจะเป็นเพียงสมาชิกเท่านั้น ไม่มีสิทธิ์เป็นผู้ดูแลระบบโดยอัตโนมัติ ต้องรอให้เจ้าของระบบเลือกแต่งตั้งและมอบรหัสยืนยันผู้ดูแลให้ก่อนจึงจะเข้าแผงผู้ดูแลได้
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-col gap-gutter-xs">
                      <h2 className="font-headline text-headline-md text-light-on-surface">
                        ฝากข้อมูลขอรับการพิจารณาเป็นผู้ดูแล (ไม่บังคับ)
                      </h2>
                      <p className="font-body text-body-md text-light-on-surface-variant">
                        เจ้าของระบบสามารถเลือกบัญชี Discord ของท่านจากรายชื่อสมาชิกที่ล็อกอินแล้วได้ทันที หรือท่านสามารถส่งตำแหน่งและหมายเหตุเพิ่มเติมไปยัง <strong>ยศเจ้าของระบบเท่านั้น</strong> ด้านล่างนี้
                      </p>
                    </div>

                    {myAdminReg && (
                      <div
                        className={`p-gutter-md rounded border flex flex-col gap-1 ${
                          myAdminReg.status === 'revoked'
                            ? 'bg-light-error-container border-light-error text-light-on-error-container'
                            : 'bg-light-secondary-container border-bronze-gold text-light-on-secondary-container'
                        }`}
                      >
                        <span className="font-title text-title-md">
                          สถานะคำขอของท่าน:{' '}
                          {myAdminReg.status === 'pending'
                            ? 'รอเจ้าของระบบอนุมัติ'
                            : myAdminReg.status === 'approved'
                              ? 'อนุมัติแล้ว'
                              : 'ถูกเพิกถอนสิทธิ์'}
                        </span>
                        <span className="font-body text-body-md">
                          {myAdminReg.displayName} · {myAdminReg.positionTitle}
                        </span>
                      </div>
                    )}

                    {(!myAdminReg || myAdminReg.status === 'pending') && (
                      <>
                        <label className="flex flex-col gap-1">
                          <span className="font-label text-label-lg text-light-on-surface">
                            ชื่อผู้ดูแล / นามในเกม
                          </span>
                          <input
                            type="text"
                            maxLength={80}
                            value={adminDisplayName}
                            onChange={(e) => setAdminDisplayName(e.target.value)}
                            placeholder="ระบุชื่อของท่าน"
                            className="w-full px-gutter-md py-gutter-sm rounded bg-light-surface-bright text-light-on-surface border border-light-outline font-body text-body-md focus:outline-none focus:border-light-primary"
                          />
                        </label>

                        <label className="flex flex-col gap-1">
                          <span className="font-label text-label-lg text-light-on-surface">
                            ตำแหน่ง / หน้าที่
                          </span>
                          <input
                            type="text"
                            maxLength={80}
                            value={adminPosition}
                            onChange={(e) => setAdminPosition(e.target.value)}
                            placeholder="เช่น อาจารย์ผู้คุมสอบ / กรรมการสำนักศึกษาหลวง"
                            className="w-full px-gutter-md py-gutter-sm rounded bg-light-surface-bright text-light-on-surface border border-light-outline font-body text-body-md focus:outline-none focus:border-light-primary"
                          />
                        </label>

                        <label className="flex flex-col gap-1">
                          <span className="font-label text-label-lg text-light-on-surface">
                            หมายเหตุเพิ่มเติม (ไม่บังคับ)
                          </span>
                          <textarea
                            rows={2}
                            maxLength={300}
                            value={adminNote}
                            onChange={(e) => setAdminNote(e.target.value)}
                            placeholder="ระบุเหตุผลหรือสังกัดเพื่อประกอบการอนุมัติ"
                            className="w-full px-gutter-md py-gutter-sm rounded bg-light-surface-bright text-light-on-surface border border-light-outline font-body text-body-md focus:outline-none focus:border-light-primary"
                          />
                        </label>

                        {adminMessage && (
                          <p className="font-label text-label-sm text-success">{adminMessage}</p>
                        )}

                        <button
                          type="submit"
                          disabled={adminSaving}
                          className="inline-flex items-center justify-center gap-gutter-sm px-gutter-xl py-gutter-md rounded bg-light-tertiary text-light-on-tertiary border border-light-tertiary font-label text-label-lg hover:bg-light-primary hover:border-bronze-gold disabled:opacity-60 cursor-pointer"
                        >
                          <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                          <span>
                            {adminSaving
                              ? 'กำลังส่งคำขอ...'
                              : myAdminReg
                                ? 'อัปเดตคำขอลงทะเบียนผู้ดูแล'
                                : 'ลงทะเบียนขอสิทธิ์ผู้ดูแลระบบ'}
                          </span>
                        </button>
                      </>
                    )}
                  </form>
                )}
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
};
