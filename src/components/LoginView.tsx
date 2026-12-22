import React, { useEffect, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signInWithPopup,
  User as FirebaseUser,
} from 'firebase/auth';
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
  Mail,
  RefreshCw,
  Shield,
  ShieldCheck,
  User,
} from 'lucide-react';
import { auth, googleProvider } from '../firebase';
import { formatRemainingCooldown, getCooldownStatus } from '../lib/firestoreService';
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
  firebaseUser: FirebaseUser | null;
  session: SessionState | null;
  candidateProfile: CandidateProfile | null;
  myAdminReg: AdminRegistration | null;
  myAttemptCount: number;
  adminSecurityConfig: AdminSecurityConfig | null;
  isAdminPasscodeVerified: boolean;
  onVerifyAdminPasscode: (code: string) => Promise<{ ok: boolean; error?: string }>;
  onSaveCandidateProfile: (characterName: string, rankTitle: string) => Promise<void>;
  onSubmitAdminReg: (displayName: string, positionTitle: string, note: string) => Promise<void>;
  onRefreshVerification: () => Promise<void>;
  onGoToWelcome: () => void;
  onGoToExam: () => void;
  onGoToAdmin: () => void;
  onViewSamplePass: () => void;
  onViewLatestResult: () => void;
}

function mapAuthError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: string }).code)
      : '';

  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return 'ปิดหน้าต่างเข้าสู่ระบบก่อนเสร็จสิ้น กรุณาลองใหม่อีกครั้ง';
  }
  if (code === 'auth/popup-blocked') {
    return 'เบราว์เซอร์บล็อกหน้าต่างป๊อปอัป กรุณาอนุญาตป๊อปอัปสำหรับเว็บนี้';
  }
  if (code === 'auth/operation-not-allowed') {
    return 'ระบบ Email/Password ยังไม่ได้เปิดใช้งานใน Firebase Console กรุณาเข้าสู่ระบบด้วยปุ่ม "เข้าสู่ระบบด้วยอีเมล Google" ด้านบน (พร้อมใช้งานทันที)';
  }
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
    return 'อีเมลหรือรหัสผ่านไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง';
  }
  if (code === 'auth/email-already-in-use') {
    return 'อีเมลนี้ถูกลงทะเบียนไว้แล้ว กรุณาเปลี่ยนไปใช้โหมด "เข้าสู่ระบบด้วยอีเมล"';
  }
  if (code === 'auth/weak-password') {
    return 'รหัสผ่านต้องมีความยาวอย่างน้อย 6 ตัวอักษร';
  }
  if (code === 'auth/invalid-email') {
    return 'รูปแบบอีเมลไม่ถูกต้อง';
  }
  return err instanceof Error ? err.message : 'ไม่สามารถเข้าสู่ระบบได้ กรุณาลองใหม่';
}

export const LoginView: React.FC<LoginViewProps> = ({
  totalQuestions,
  passThreshold,
  firebaseUser,
  session,
  candidateProfile,
  myAdminReg,
  myAttemptCount,
  adminSecurityConfig,
  isAdminPasscodeVerified,
  onVerifyAdminPasscode,
  onSaveCandidateProfile,
  onSubmitAdminReg,
  onRefreshVerification,
  onGoToWelcome,
  onGoToExam,
  onGoToAdmin,
  onViewSamplePass,
  onViewLatestResult,
}) => {
  const [roleTab, setRoleTab] = useState<'candidate' | 'admin'>(
    session?.role === 'admin' || session?.role === 'owner' ? 'admin' : 'candidate'
  );
  const [emailMode, setEmailMode] = useState<'signin' | 'signup'>('signin');
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [authError, setAuthError] = useState('');
  const [authInfo, setAuthInfo] = useState('');
  const [isAuthenticating, setIsAuthenticating] = useState(false);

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

  useEffect(() => {
    if (candidateProfile) {
      setCharName(candidateProfile.characterName);
      setRankTitle(candidateProfile.rankTitle || 'เจ้าหน้าที่ฝึกหัด');
    } else if (firebaseUser?.displayName && !charName) {
      setCharName(firebaseUser.displayName);
    }
  }, [candidateProfile, firebaseUser]);

  useEffect(() => {
    if (myAdminReg) {
      setAdminDisplayName(myAdminReg.displayName);
      setAdminPosition(myAdminReg.positionTitle);
      setAdminNote(myAdminReg.note);
    } else if (firebaseUser?.displayName && !adminDisplayName) {
      setAdminDisplayName(firebaseUser.displayName);
    }
  }, [myAdminReg, firebaseUser]);

  const handleGoogleSignIn = async () => {
    setAuthError('');
    setAuthInfo('');
    setIsAuthenticating(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setAuthError(mapAuthError(err));
    } finally {
      setIsAuthenticating(false);
    }
  };

  const handleEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = emailInput.trim();
    if (!cleanEmail || !passwordInput) {
      setAuthError('กรุณากรอกอีเมลและรหัสผ่านให้ครบถ้วน');
      return;
    }

    setAuthError('');
    setAuthInfo('');
    setIsAuthenticating(true);
    try {
      if (emailMode === 'signup') {
        const cred = await createUserWithEmailAndPassword(auth, cleanEmail, passwordInput);
        await sendEmailVerification(cred.user);
        setAuthInfo('สร้างบัญชีสำเร็จและส่งลิงก์ยืนยันไปยังอีเมลของท่านแล้ว กรุณายืนยันอีเมลก่อนเข้าใช้งาน');
      } else {
        await signInWithEmailAndPassword(auth, cleanEmail, passwordInput);
      }
      setPasswordInput('');
    } catch (err) {
      setAuthError(mapAuthError(err));
    } finally {
      setIsAuthenticating(false);
    }
  };

  const handleResendVerification = async () => {
    if (!firebaseUser) return;
    setAuthError('');
    try {
      await sendEmailVerification(firebaseUser);
      setAuthInfo('ส่งลิงก์ยืนยันอีเมลอีกครั้งแล้ว กรุณาตรวจสอบกล่องจดหมายของท่าน');
    } catch (err) {
      setAuthError(mapAuthError(err));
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
      await onSaveCandidateProfile(charName.trim(), rankTitle.trim() || 'เจ้าหน้าที่ฝึกหัด');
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
            <Mail className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="font-label text-label-sm">ยืนยันตัวตนด้วยอีเมลเพื่อบันทึกประวัติการสอบ</span>
          </div>
          <div className="flex items-center gap-gutter-xs text-light-secondary-container">
            <Shield className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="font-label text-label-sm">แยกสิทธิ์ผู้เข้าสอบ ผู้ดูแล และเจ้าของระบบ</span>
          </div>
        </div>
      </aside>

      {/* Right Column: Auth & Role Panels */}
      <section className="md:col-span-7 flex flex-col gap-gutter-lg">
        {/* Step 1: Email Authentication Box (when signed out OR unverified) */}
        {!firebaseUser ? (
          <div className="flex flex-col gap-gutter-md">
            <div className="flex flex-col gap-gutter-xs">
              <h2 className="font-headline text-headline-md text-light-on-surface">
                เข้าสู่ระบบด้วยอีเมลสำนักศึกษาหลวง
              </h2>
              <p className="font-body text-body-md text-light-on-surface-variant">
                ล็อกอินด้วยอีเมลเพื่อจดจำข้อมูลลงทะเบียน ประวัติการสอบ และสิทธิ์การเข้าสอบรอบถัดไปของท่าน
              </p>
            </div>

            {/* Instant Google Email Login */}
            <button
              type="button"
              disabled={isAuthenticating}
              onClick={handleGoogleSignIn}
              className="inline-flex items-center justify-center gap-gutter-sm px-gutter-xl py-gutter-md rounded bg-light-primary text-light-on-primary border border-bronze-gold font-label text-label-lg hover:bg-light-primary-container focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bronze-gold disabled:opacity-60 cursor-pointer"
            >
              <Mail className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{isAuthenticating ? 'กำลังเชื่อมต่อ...' : 'เข้าสู่ระบบด้วยอีเมล Google'}</span>
            </button>

            <div className="flex items-center gap-gutter-sm text-light-on-surface-variant">
              <div className="h-px flex-1 bg-light-outline-variant" />
              <span className="font-label text-label-sm">หรือใช้อีเมลและรหัสผ่าน</span>
              <div className="h-px flex-1 bg-light-outline-variant" />
            </div>

            <form onSubmit={handleEmailAuth} className="flex flex-col gap-gutter-sm" noValidate>
              <div className="grid grid-cols-2 gap-1 p-1 rounded bg-light-surface-container border border-light-outline-variant">
                <button
                  type="button"
                  onClick={() => {
                    setEmailMode('signin');
                    setAuthError('');
                  }}
                  className={`py-1.5 rounded font-label text-label-sm cursor-pointer ${
                    emailMode === 'signin'
                      ? 'bg-light-surface text-light-on-surface font-semibold'
                      : 'text-light-on-surface-variant'
                  }`}
                >
                  เข้าสู่ระบบด้วยอีเมล
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEmailMode('signup');
                    setAuthError('');
                  }}
                  className={`py-1.5 rounded font-label text-label-sm cursor-pointer ${
                    emailMode === 'signup'
                      ? 'bg-light-surface text-light-on-surface font-semibold'
                      : 'text-light-on-surface-variant'
                  }`}
                >
                  สมัครสมาชิกใหม่ด้วยอีเมล
                </button>
              </div>

              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm text-light-on-surface">อีเมล</span>
                <input
                  type="email"
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                  placeholder="name@example.com"
                  autoComplete="email"
                  className="w-full px-gutter-md py-gutter-sm rounded bg-light-surface-bright text-light-on-surface border border-light-outline font-body text-body-md focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm text-light-on-surface">รหัสผ่าน</span>
                <div className="relative flex items-center">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={passwordInput}
                    onChange={(e) => setPasswordInput(e.target.value)}
                    placeholder="อย่างน้อย 6 ตัวอักษร"
                    autoComplete={emailMode === 'signup' ? 'new-password' : 'current-password'}
                    className="w-full pr-11 px-gutter-md py-gutter-sm rounded bg-light-surface-bright text-light-on-surface border border-light-outline font-body text-body-md focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน'}
                    className="absolute right-2 p-gutter-xs text-light-on-surface-variant hover:text-light-on-surface cursor-pointer"
                  >
                    {showPassword ? (
                      <EyeOff className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      <Eye className="w-4 h-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </label>

              {authError && (
                <div className="p-gutter-sm rounded bg-light-error-container text-light-on-error-container border border-light-error flex items-start gap-gutter-sm">
                  <Info className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span className="font-body text-body-md">{authError}</span>
                </div>
              )}

              {authInfo && (
                <div className="p-gutter-sm rounded bg-light-secondary-container text-light-on-secondary-container border border-bronze-gold font-body text-body-md">
                  {authInfo}
                </div>
              )}

              <button
                type="submit"
                disabled={isAuthenticating}
                className="inline-flex items-center justify-center gap-gutter-sm px-gutter-lg py-gutter-sm rounded bg-light-surface-container-low text-light-on-surface border border-light-outline font-label text-label-lg hover:bg-light-surface-container disabled:opacity-60 cursor-pointer"
              >
                <LogIn className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{emailMode === 'signup' ? 'สมัครบัญชีด้วยอีเมล' : 'เข้าสู่ระบบด้วยอีเมล'}</span>
              </button>
            </form>
          </div>
        ) : !firebaseUser.emailVerified ? (
          <div className="p-gutter-lg rounded bg-light-secondary-container border border-bronze-gold flex flex-col gap-gutter-md">
            <h2 className="font-headline text-headline-md text-light-on-secondary-container">
              กรุณายืนยันอีเมลก่อนเข้าใช้งาน
            </h2>
            <p className="font-body text-body-md text-light-on-secondary-container">
              ระบบส่งลิงก์ยืนยันไปที่ <strong>{firebaseUser.email}</strong> แล้ว กรุณากดยืนยันในกล่องจดหมาย จากนั้นกดปุ่มตรวจสอบด้านล่าง
            </p>
            {authInfo && (
              <p className="font-label text-label-sm text-success">{authInfo}</p>
            )}
            {authError && (
              <p className="font-label text-label-sm text-light-error">{authError}</p>
            )}
            <div className="flex flex-wrap gap-gutter-sm">
              <button
                type="button"
                onClick={onRefreshVerification}
                className="inline-flex items-center gap-1.5 px-gutter-md py-gutter-sm rounded bg-light-primary text-light-on-primary border border-bronze-gold font-label text-label-sm cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" aria-hidden="true" />
                <span>ตรวจสอบการยืนยันอีเมล</span>
              </button>
              <button
                type="button"
                onClick={handleResendVerification}
                className="px-gutter-md py-gutter-sm rounded bg-light-surface text-light-on-surface border border-light-outline font-label text-label-sm cursor-pointer"
              >
                ส่งลิงก์ยืนยันอีกครั้ง
              </button>
            </div>
          </div>
        ) : (
          /* Signed-in & Verified: Role Switcher + Candidate / Admin Registration */
          <>
            <div className="p-gutter-md rounded bg-light-surface-container-low border border-light-outline-variant flex flex-wrap items-center justify-between gap-gutter-sm">
              <div className="flex flex-col">
                <span className="font-label text-label-sm text-light-on-surface-variant">
                  บัญชีที่เข้าสู่ระบบ
                </span>
                <span className="font-title text-title-md text-light-on-surface">
                  {session?.email}
                </span>
              </div>
              <span className="inline-flex items-center gap-1.5 font-label text-label-sm font-semibold text-light-secondary">
                {session?.role === 'owner' ? (
                  <Crown className="w-4 h-4 shrink-0" aria-hidden="true" />
                ) : (
                  <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                )}
                {session?.role === 'owner'
                  ? 'ยศเจ้าของระบบ'
                  : session?.role === 'admin'
                    ? 'ผู้ดูแลระบบ (ได้รับเลือกจากเจ้าของ)'
                    : 'สมาชิก'}
              </span>
            </div>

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
                    ข้อมูลการลงทะเบียนและประวัติการสอบทั้งหมดของท่านจะถูกบันทึกในระบบสำนักศึกษาหลวงเพื่อให้ผู้ดูแลตรวจสอบได้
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
                    placeholder="เช่น เจ้าหน้าที่ฝึกหัด / สังกัดกองธง"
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
                      เฉพาะบัญชีเจ้าของระบบเท่านั้นที่สามารถเลือกสมาชิกที่ล็อกอินแล้วมาแต่งตั้งเป็นผู้ดูแลระบบ กำหนดรหัสยืนยันผู้ดูแล ตรวจสอบทะเบียนผู้ดูแล และจัดการทุกส่วนของสำนักศึกษาหลวงได้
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
                          บัญชีของท่านได้รับเลือกจากเจ้าของระบบให้เป็นผู้ดูแลแล้ว กรุณากรอกรหัสยืนยันที่เจ้าของระบบกำหนดเพื่อเข้าใช้งานแผงผู้ดูแล
                        </p>
                      </div>

                      {!adminSecurityConfig ? (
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
                          อีเมลที่สมัครเข้ามาทุกบัญชีจะเป็นเพียงสมาชิกเท่านั้น ไม่มีสิทธิ์เป็นผู้ดูแลระบบโดยอัตโนมัติ ต้องรอให้เจ้าของระบบเลือกแต่งตั้งและมอบรหัสยืนยันผู้ดูแลให้ก่อนจึงจะเข้าแผงผู้ดูแลได้
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-col gap-gutter-xs">
                      <h2 className="font-headline text-headline-md text-light-on-surface">
                        ฝากข้อมูลขอรับการพิจารณาเป็นผู้ดูแล (ไม่บังคับ)
                      </h2>
                      <p className="font-body text-body-md text-light-on-surface-variant">
                        เจ้าของระบบสามารถเลือกบัญชีของท่านจากรายชื่อสมาชิกที่ล็อกอินแล้วได้ทันที หรือท่านสามารถส่งตำแหน่งและหมายเหตุเพิ่มเติมไปยัง <strong>ยศเจ้าของระบบเท่านั้น</strong> ด้านล่างนี้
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
