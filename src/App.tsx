import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, signOut, User as FirebaseUser } from 'firebase/auth';
import { AdminPasscodeGate } from './components/AdminPasscodeGate';
import { AdminView } from './components/AdminView';
import { AcademyShell } from './components/AcademyShell';
import { ExamView } from './components/ExamView';
import { LoginView } from './components/LoginView';
import { ResultView } from './components/ResultView';
import { WelcomeView } from './components/WelcomeView';
import { createSamplePassAttempt, DEFAULT_QUESTIONS } from './data/questions';
import { auth } from './firebase';
import {
  appointMemberAsAdmin,
  approveAdminRegistration,
  deleteAttemptRecord,
  ensureMemberRecordOnLogin,
  fetchAdminSecurityConfig,
  fetchAllAdminRegistrations,
  fetchAllAttempts,
  fetchAllCandidates,
  fetchApprovedAdminUids,
  fetchMyAttempts,
  fetchQuestionsFromFirestore,
  getCandidateProfile,
  getCooldownStatus,
  getMyAdminRegistration,
  hashAdminVerificationCode,
  overrideCandidateCooldown,
  resolveUserRole,
  revokeAdminRegistration,
  revokeMemberAdmin,
  saveAdminVerificationCode,
  saveAllQuestionsToFirestore,
  submitAdminRegistration,
  submitExamAttemptAtomic,
  upsertCandidateRegistration,
} from './lib/firestoreService';
import { getPassThreshold } from './lib/storage';
import {
  AdminRegistration,
  AdminSecurityConfig,
  CandidateProfile,
  EXAM_DURATION_SECONDS,
  ExamAttempt,
  ExamQuestion,
  SessionState,
  ViewMode,
} from './types';

function timerStorageKey(uid: string): string {
  return `imperial_exam_started_at_${uid}`;
}

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [session, setSession] = useState<SessionState | null>(null);

  const [questions, setQuestions] = useState<ExamQuestion[]>(DEFAULT_QUESTIONS);
  const [questionsFromFirestore, setQuestionsFromFirestore] = useState(false);

  const [candidateProfile, setCandidateProfile] = useState<CandidateProfile | null>(null);
  const [candidateNameInput, setCandidateNameInput] = useState('');
  const [myAttempts, setMyAttempts] = useState<ExamAttempt[]>([]);
  const [myAdminReg, setMyAdminReg] = useState<AdminRegistration | null>(null);

  // Admin / Owner datasets
  const [allCandidates, setAllCandidates] = useState<CandidateProfile[]>([]);
  const [allAttempts, setAllAttempts] = useState<ExamAttempt[]>([]);
  const [adminRegistrations, setAdminRegistrations] = useState<AdminRegistration[]>([]);
  const [approvedAdminUids, setApprovedAdminUids] = useState<string[]>([]);
  const [adminSecurityConfig, setAdminSecurityConfig] = useState<AdminSecurityConfig | null>(null);
  // In-memory only (never persisted to localStorage) — requires appointed admins to enter Owner's verification code
  const [verifiedAdminVersion, setVerifiedAdminVersion] = useState<number | null>(null);
  const [isRefreshingAdmin, setIsRefreshingAdmin] = useState(false);

  // Navigation & Exam runtime state
  const [activeView, setActiveView] = useState<ViewMode>('login');
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<(number | null)[]>(() =>
    new Array(DEFAULT_QUESTIONS.length).fill(null)
  );
  const [examStartedAtMs, setExamStartedAtMs] = useState<number | null>(null);
  const [secondsRemaining, setSecondsRemaining] = useState(EXAM_DURATION_SECONDS);
  const [incompleteNotice, setIncompleteNotice] = useState<string | null>(null);
  const [isStartingExam, setIsStartingExam] = useState(false);
  const [isSubmittingExam, setIsSubmittingExam] = useState(false);

  const [activeResult, setActiveResult] = useState<ExamAttempt | null>(null);
  const [isSamplePreview, setIsSamplePreview] = useState(false);
  const [globalError, setGlobalError] = useState<string | null>(null);

  const passThreshold = getPassThreshold(questions.length);

  const loadAuthenticatedData = useCallback(async (user: FirebaseUser) => {
    if (!user.emailVerified) {
      setSession(null);
      setCandidateProfile(null);
      setMyAttempts([]);
      setMyAdminReg(null);
      setAllCandidates([]);
      setAllAttempts([]);
      setAdminRegistrations([]);
      setApprovedAdminUids([]);
      setAdminSecurityConfig(null);
      setVerifiedAdminVersion(null);
      setActiveView('login');
      return;
    }

    setGlobalError(null);
    const [role, qResult, profile, adminReg] = await Promise.all([
      resolveUserRole(user),
      fetchQuestionsFromFirestore(),
      ensureMemberRecordOnLogin(user),
      getMyAdminRegistration(user.uid),
    ]);

    setQuestions(qResult.questions);
    setQuestionsFromFirestore(qResult.fromFirestore);
    setCandidateProfile(profile);
    setCandidateNameInput(profile?.characterName || user.displayName || '');
    setMyAdminReg(adminReg);

    const nextSession: SessionState = {
      uid: user.uid,
      email: user.email ?? '',
      emailVerified: user.emailVerified,
      role,
      name: profile?.characterName || adminReg?.displayName || user.displayName || user.email || '',
    };
    setSession(nextSession);

    const personalAttempts = await fetchMyAttempts(user.uid, qResult.questions);
    setMyAttempts(personalAttempts);

    if (role === 'owner') {
      const [cands, atts, adminRegs, adminUids, secConfig] = await Promise.all([
        fetchAllCandidates(),
        fetchAllAttempts(qResult.questions),
        fetchAllAdminRegistrations(),
        fetchApprovedAdminUids(),
        fetchAdminSecurityConfig(),
      ]);
      setAllCandidates(cands);
      setAllAttempts(atts);
      setAdminRegistrations(adminRegs);
      setApprovedAdminUids(adminUids);
      setAdminSecurityConfig(secConfig);
    } else if (role === 'admin') {
      // Only fetch the security config hash until the appointed admin enters the Owner's verification code
      const secConfig = await fetchAdminSecurityConfig();
      setAdminSecurityConfig(secConfig);
      setAllCandidates([]);
      setAllAttempts([]);
      setAdminRegistrations([]);
      setApprovedAdminUids([]);
    } else {
      setAllCandidates([]);
      setAllAttempts([]);
      setAdminRegistrations([]);
      setApprovedAdminUids([]);
      setAdminSecurityConfig(null);
      setVerifiedAdminVersion(null);
    }

    setActiveView((prev) => {
      if (prev === 'exam' || prev === 'result') return prev;
      if (role === 'owner') return 'admin';
      if (role === 'admin') return 'admin';
      if (profile) return 'welcome';
      return 'login';
    });
  }, []);

  // Auth Readiness Gate
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      setVerifiedAdminVersion(null);
      if (!user) {
        setSession(null);
        setCandidateProfile(null);
        setMyAttempts([]);
        setMyAdminReg(null);
        setAllCandidates([]);
        setAllAttempts([]);
        setAdminRegistrations([]);
        setApprovedAdminUids([]);
        setAdminSecurityConfig(null);
        setExamStartedAtMs(null);
        setActiveView('login');
        setAuthReady(true);
        return;
      }

      try {
        await loadAuthenticatedData(user);
      } catch (err) {
        setGlobalError(err instanceof Error ? err.message : 'ไม่สามารถโหลดข้อมูลบัญชีได้');
      } finally {
        setAuthReady(true);
      }
    });
    return unsubscribe;
  }, [loadAuthenticatedData]);

  // Keep answers array aligned with question bank
  useEffect(() => {
    setAnswers((prev) => {
      if (prev.length === questions.length) return prev;
      return questions.map((_, idx) => prev[idx] ?? null);
    });
    setCurrentIndex((prev) => Math.min(prev, Math.max(0, questions.length - 1)));
  }, [questions]);

  // Live 5-minute countdown ticker during active exam
  useEffect(() => {
    if (activeView !== 'exam' || examStartedAtMs === null) return;

    const updateClock = () => {
      const elapsedSec = Math.floor((Date.now() - examStartedAtMs) / 1000);
      setSecondsRemaining(Math.max(0, EXAM_DURATION_SECONDS - elapsedSec));
    };

    updateClock();
    const id = window.setInterval(updateClock, 500);
    return () => window.clearInterval(id);
  }, [activeView, examStartedAtMs]);

  const refreshAdminDatasets = useCallback(async () => {
    if (!session || (session.role !== 'admin' && session.role !== 'owner')) return;
    setIsRefreshingAdmin(true);
    try {
      const [qResult, latestSecConfig] = await Promise.all([
        fetchQuestionsFromFirestore(),
        fetchAdminSecurityConfig(),
      ]);
      setQuestions(qResult.questions);
      setQuestionsFromFirestore(qResult.fromFirestore);
      setAdminSecurityConfig(latestSecConfig);

      // If Owner rotated the passcode while an Admin was signed in, lock admin console until re-verified
      if (
        session.role === 'admin' &&
        (!latestSecConfig || verifiedAdminVersion !== latestSecConfig.version)
      ) {
        setAllCandidates([]);
        setAllAttempts([]);
        return;
      }

      const [cands, atts, adminRegs, adminUids] = await Promise.all([
        fetchAllCandidates(),
        fetchAllAttempts(qResult.questions),
        session.role === 'owner' ? fetchAllAdminRegistrations() : Promise.resolve([]),
        session.role === 'owner' ? fetchApprovedAdminUids() : Promise.resolve([]),
      ]);
      setAllCandidates(cands);
      setAllAttempts(atts);
      setAdminRegistrations(adminRegs);
      setApprovedAdminUids(adminUids);
    } finally {
      setIsRefreshingAdmin(false);
    }
  }, [session, verifiedAdminVersion]);

  const handleVerifyAdminPasscode = useCallback(
    async (rawCode: string): Promise<{ ok: boolean; error?: string }> => {
      if (!session || (session.role !== 'admin' && session.role !== 'owner')) {
        return { ok: false, error: 'บัญชีนี้ไม่มีสิทธิ์ผู้ดูแลระบบ' };
      }

      const latestConfig = await fetchAdminSecurityConfig();
      setAdminSecurityConfig(latestConfig);
      if (!latestConfig) {
        return { ok: false, error: 'เจ้าของระบบยังไม่ได้ตั้งค่ารหัสยืนยันผู้ดูแล' };
      }

      const inputHash = await hashAdminVerificationCode(rawCode);
      if (inputHash !== latestConfig.codeHash) {
        return { ok: false, error: 'รหัสยืนยันผู้ดูแลไม่ถูกต้อง กรุณาตรวจสอบกับเจ้าของระบบ' };
      }

      setVerifiedAdminVersion(latestConfig.version);
      // Load admin datasets now that passcode is verified
      const qResult = await fetchQuestionsFromFirestore();
      const [cands, atts] = await Promise.all([
        fetchAllCandidates(),
        fetchAllAttempts(qResult.questions),
      ]);
      setQuestions(qResult.questions);
      setQuestionsFromFirestore(qResult.fromFirestore);
      setAllCandidates(cands);
      setAllAttempts(atts);
      return { ok: true };
    },
    [session]
  );

  const handleLogout = async () => {
    if (firebaseUser) {
      try {
        window.sessionStorage.removeItem(timerStorageKey(firebaseUser.uid));
      } catch {
        // ignore
      }
    }
    setVerifiedAdminVersion(null);
    setExamStartedAtMs(null);
    await signOut(auth);
  };

  const handleSaveCandidateProfile = async (characterName: string, rankTitle: string) => {
    if (!firebaseUser) return;
    const saved = await upsertCandidateRegistration(firebaseUser, characterName, rankTitle);
    setCandidateProfile(saved);
    setCandidateNameInput(saved.characterName);
    setSession((prev) => (prev ? { ...prev, name: saved.characterName } : prev));
    if (session?.role === 'admin' || session?.role === 'owner') {
      void refreshAdminDatasets();
    }
  };

  const handleSubmitAdminReg = async (
    displayName: string,
    positionTitle: string,
    note: string
  ) => {
    if (!firebaseUser) return;
    const reg = await submitAdminRegistration({
      user: firebaseUser,
      displayName,
      positionTitle,
      note,
    });
    setMyAdminReg(reg);
  };

  const handleRefreshVerification = async () => {
    if (!firebaseUser) return;
    await firebaseUser.reload();
    const fresh = auth.currentUser;
    if (fresh && fresh.emailVerified) {
      setFirebaseUser(fresh);
      await loadAuthenticatedData(fresh);
    }
  };

  const handleStartExam = async () => {
    if (!firebaseUser || !session) {
      setActiveView('login');
      return;
    }

    setIsStartingExam(true);
    setGlobalError(null);
    try {
      // Ensure candidate registration document exists in Firestore before exam starts
      const resolvedName =
        candidateNameInput.trim() ||
        candidateProfile?.characterName ||
        firebaseUser.displayName ||
        'เจ้าหน้าที่ผู้เข้าสอบ';

      const freshProfile =
        candidateProfile && candidateProfile.characterName === resolvedName
          ? (await getCandidateProfile(firebaseUser.uid)) ?? candidateProfile
          : await upsertCandidateRegistration(
              firebaseUser,
              resolvedName,
              candidateProfile?.rankTitle || 'เจ้าหน้าที่ฝึกหัด'
            );

      setCandidateProfile(freshProfile);
      setCandidateNameInput(freshProfile.characterName);

      // Re-verify 7-day cooldown against latest Firestore record
      const cooldown = getCooldownStatus(freshProfile);
      if (!cooldown.canTakeExam) {
        setActiveView('welcome');
        return;
      }

      const key = timerStorageKey(firebaseUser.uid);
      let startMs = Date.now();
      try {
        const stored = window.sessionStorage.getItem(key);
        if (stored) {
          const parsed = Number(stored);
          if (Number.isFinite(parsed) && Date.now() - parsed < EXAM_DURATION_SECONDS * 1000) {
            startMs = parsed;
          } else {
            window.sessionStorage.setItem(key, String(startMs));
          }
        } else {
          window.sessionStorage.setItem(key, String(startMs));
        }
      } catch {
        // ignore storage restrictions
      }

      setAnswers(new Array(questions.length).fill(null));
      setCurrentIndex(0);
      setIncompleteNotice(null);
      setIsSamplePreview(false);
      setExamStartedAtMs(startMs);
      setSecondsRemaining(
        Math.max(0, EXAM_DURATION_SECONDS - Math.floor((Date.now() - startMs) / 1000))
      );
      setActiveView('exam');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'ไม่สามารถเริ่มทำข้อสอบได้');
    } finally {
      setIsStartingExam(false);
    }
  };

  const handleSelectChoice = (qIdx: number, cIdx: number) => {
    setAnswers((prev) => {
      const next = [...prev];
      next[qIdx] = cIdx;
      return next;
    });
    setIncompleteNotice(null);
  };

  const handleSubmitExam = useCallback(
    async (timedOut = false) => {
      if (!firebaseUser || !candidateProfile || isSubmittingExam) return;

      if (!timedOut) {
        const missingIndex = answers.findIndex((a) => a === null);
        if (missingIndex !== -1) {
          setIncompleteNotice(
            `ท่านยังไม่ได้ตอบข้อที่ ${missingIndex + 1} กรุณาตอบให้ครบทั้ง ${questions.length} ข้อก่อนส่งกระดาษคำตอบ`
          );
          setCurrentIndex(missingIndex);
          return;
        }
      }

      setIsSubmittingExam(true);
      setIncompleteNotice(null);
      try {
        const score = questions.reduce<number>(
          (acc, q, idx) => (answers[idx] === q.correctIndex ? acc + 1 : acc),
          0
        );
        const passed = score >= passThreshold;
        const durationSeconds = timedOut
          ? EXAM_DURATION_SECONDS
          : examStartedAtMs
            ? Math.min(EXAM_DURATION_SECONDS, Math.max(1, Math.round((Date.now() - examStartedAtMs) / 1000)))
            : 0;

        const { attempt, updatedProfile } = await submitExamAttemptAtomic({
          user: firebaseUser,
          profile: candidateProfile,
          questions,
          answers,
          score,
          passed,
          durationSeconds,
          timedOut,
        });

        try {
          window.sessionStorage.removeItem(timerStorageKey(firebaseUser.uid));
        } catch {
          // ignore
        }

        setExamStartedAtMs(null);
        setCandidateProfile(updatedProfile);
        setMyAttempts((prev) => [attempt, ...prev]);
        setActiveResult(attempt);
        setIsSamplePreview(false);
        setActiveView('result');
        window.scrollTo({ top: 0, behavior: 'smooth' });

        if (session?.role === 'admin' || session?.role === 'owner') {
          void refreshAdminDatasets();
        }
      } catch (err) {
        setIncompleteNotice(
          err instanceof Error && err.message.includes('permission-denied')
            ? 'ไม่สามารถส่งกระดาษคำตอบได้ เนื่องจากบัญชีนี้อยู่ในช่วงเว้นระยะ 7 วัน'
            : 'ไม่สามารถบันทึกผลสอบได้ กรุณาลองกดส่งอีกครั้ง'
        );
      } finally {
        setIsSubmittingExam(false);
      }
    },
    [
      firebaseUser,
      candidateProfile,
      isSubmittingExam,
      answers,
      questions,
      passThreshold,
      examStartedAtMs,
      session,
      refreshAdminDatasets,
    ]
  );

  const handleOverrideCooldown = async (
    targetUid: string,
    mode: 'now' | 'custom' | 'reset',
    customDate?: Date
  ) => {
    if (!session) return;
    const updated = await overrideCandidateCooldown({
      targetUid,
      adminEmail: session.email,
      mode,
      customDate,
    });
    setAllCandidates((prev) => prev.map((c) => (c.uid === targetUid ? updated : c)));
    if (candidateProfile?.uid === targetUid) {
      setCandidateProfile(updated);
    }
  };

  const handleDeleteAttempt = async (id: string) => {
    await deleteAttemptRecord(id);
    setAllAttempts((prev) => prev.filter((a) => a.id !== id));
    setMyAttempts((prev) => prev.filter((a) => a.id !== id));
  };

  const handleApproveAdmin = async (reg: AdminRegistration) => {
    if (!session || session.role !== 'owner') return;
    await approveAdminRegistration(reg, session.email);
    await refreshAdminDatasets();
  };

  const handleRevokeAdmin = async (reg: AdminRegistration) => {
    if (!session || session.role !== 'owner') return;
    await revokeAdminRegistration(reg, session.email);
    await refreshAdminDatasets();
  };

  const handleAppointMember = async (candidate: CandidateProfile) => {
    if (!session || session.role !== 'owner') return;
    await appointMemberAsAdmin(candidate, session.email);
    await refreshAdminDatasets();
  };

  const handleRevokeMember = async (uid: string) => {
    if (!session || session.role !== 'owner') return;
    await revokeMemberAdmin(uid, session.email);
    await refreshAdminDatasets();
  };

  const handleSaveAdminCode = async (rawCode: string) => {
    if (!session || session.role !== 'owner') return;
    const saved = await saveAdminVerificationCode(rawCode, session.email);
    setAdminSecurityConfig(saved);
  };

  const handleUpdateQuestions = async (next: ExamQuestion[]) => {
    if (!session) return;
    const saved = await saveAllQuestionsToFirestore(next, session.email);
    setQuestions(saved);
    setQuestionsFromFirestore(true);
  };

  const handleResetQuestions = async () => {
    if (!session) return;
    const saved = await saveAllQuestionsToFirestore(DEFAULT_QUESTIONS, session.email);
    setQuestions(saved);
    setQuestionsFromFirestore(true);
  };

  const handleNavigate = (view: ViewMode) => {
    if (view === 'admin' && session?.role !== 'admin' && session?.role !== 'owner') {
      setActiveView('login');
      return;
    }
    setActiveView(view);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const isStaff = session?.role === 'admin' || session?.role === 'owner';
  const isAdminPasscodeVerified =
    session?.role === 'owner' ||
    (session?.role === 'admin' &&
      adminSecurityConfig !== null &&
      verifiedAdminVersion !== null &&
      verifiedAdminVersion === adminSecurityConfig.version);

  return (
    <AcademyShell
      activeView={activeView}
      onNavigate={handleNavigate}
      session={session}
      onLogout={() => void handleLogout()}
      totalQuestions={questions.length}
      passThreshold={passThreshold}
    >
      {!authReady ? (
        <div className="py-section text-center flex flex-col items-center gap-gutter-sm">
          <p className="font-headline text-title-md text-light-on-surface">
            กำลังตรวจสอบสิทธิ์และเชื่อมต่อสำนักศึกษาหลวง...
          </p>
        </div>
      ) : (
        <>
          {globalError && (
            <div className="mb-gutter-md p-gutter-md rounded bg-light-error-container border border-light-error text-light-on-error-container font-body text-body-md">
              {globalError}
            </div>
          )}

          {activeView === 'login' && (
            <LoginView
              totalQuestions={questions.length}
              passThreshold={passThreshold}
              firebaseUser={firebaseUser}
              session={session}
              candidateProfile={candidateProfile}
              myAdminReg={myAdminReg}
              myAttemptCount={myAttempts.length}
              adminSecurityConfig={adminSecurityConfig}
              isAdminPasscodeVerified={isAdminPasscodeVerified}
              onVerifyAdminPasscode={handleVerifyAdminPasscode}
              onSaveCandidateProfile={handleSaveCandidateProfile}
              onSubmitAdminReg={handleSubmitAdminReg}
              onRefreshVerification={handleRefreshVerification}
              onGoToWelcome={() => handleNavigate('welcome')}
              onGoToExam={() => void handleStartExam()}
              onGoToAdmin={() => handleNavigate('admin')}
              onViewSamplePass={() => {
                setActiveResult(createSamplePassAttempt(questions));
                setIsSamplePreview(true);
                setActiveView('result');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              onViewLatestResult={() => {
                if (myAttempts[0]) {
                  setActiveResult(myAttempts[0]);
                  setIsSamplePreview(false);
                  setActiveView('result');
                }
              }}
            />
          )}

          {activeView === 'welcome' && (
            <WelcomeView
              session={session}
              candidateProfile={candidateProfile}
              candidateName={candidateNameInput}
              onCandidateNameChange={setCandidateNameInput}
              onStartExam={() => void handleStartExam()}
              onGoToLogin={() => handleNavigate('login')}
              totalQuestions={questions.length}
              passThreshold={passThreshold}
              myAttempts={myAttempts}
              onViewAttempt={(attempt) => {
                setActiveResult(attempt);
                setIsSamplePreview(false);
                setActiveView('result');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              isStarting={isStartingExam}
            />
          )}

          {activeView === 'exam' && (
            <ExamView
              candidateName={candidateProfile?.characterName || candidateNameInput || 'เจ้าหน้าที่ผู้เข้าสอบ'}
              questions={questions}
              currentIndex={currentIndex}
              answers={answers}
              secondsRemaining={secondsRemaining}
              isSubmitting={isSubmittingExam}
              incompleteNotice={incompleteNotice}
              onSelectIndex={(idx) => {
                setCurrentIndex(idx);
                setIncompleteNotice(null);
              }}
              onSelectChoice={handleSelectChoice}
              onPrev={() => {
                if (currentIndex > 0) {
                  setCurrentIndex((prev) => prev - 1);
                  setIncompleteNotice(null);
                }
              }}
              onNext={() => {
                if (currentIndex < questions.length - 1) {
                  setCurrentIndex((prev) => prev + 1);
                  setIncompleteNotice(null);
                }
              }}
              onSubmit={(timedOut) => void handleSubmitExam(timedOut)}
            />
          )}

          {activeView === 'result' && activeResult && (
            <ResultView
              attempt={activeResult}
              candidateProfile={
                activeResult.uid === candidateProfile?.uid ? candidateProfile : null
              }
              isSamplePreview={isSamplePreview}
              onRetry={() => {
                setAnswers(new Array(questions.length).fill(null));
                setCurrentIndex(0);
                setIncompleteNotice(null);
                setActiveView('welcome');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              onBackToAdmin={isStaff ? () => handleNavigate('admin') : undefined}
            />
          )}

          {activeView === 'admin' && isStaff && session && (
            isAdminPasscodeVerified ? (
              <AdminView
                role={session.role}
                adminEmail={session.email}
                candidates={allCandidates}
                attempts={allAttempts}
                adminRegistrations={adminRegistrations}
                approvedAdminUids={approvedAdminUids}
                adminSecurityConfig={adminSecurityConfig}
                questions={questions}
                questionsFromFirestore={questionsFromFirestore}
                passThreshold={passThreshold}
                isRefreshing={isRefreshingAdmin}
                onRefreshData={refreshAdminDatasets}
                onViewAttempt={(attempt) => {
                  setActiveResult(attempt);
                  setIsSamplePreview(false);
                  setActiveView('result');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                onViewSamplePass={() => {
                  setActiveResult(createSamplePassAttempt(questions));
                  setIsSamplePreview(true);
                  setActiveView('result');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                onDeleteAttempt={handleDeleteAttempt}
                onOverrideCooldown={handleOverrideCooldown}
                onApproveAdmin={handleApproveAdmin}
                onRevokeAdmin={handleRevokeAdmin}
                onAppointMember={handleAppointMember}
                onRevokeMember={handleRevokeMember}
                onSaveAdminCode={handleSaveAdminCode}
                onUpdateQuestions={handleUpdateQuestions}
                onResetQuestions={handleResetQuestions}
              />
            ) : (
              <AdminPasscodeGate
                adminEmail={session.email}
                adminSecurityConfig={adminSecurityConfig}
                onVerifyPasscode={handleVerifyAdminPasscode}
                onReloadConfig={async () => {
                  const latest = await fetchAdminSecurityConfig();
                  setAdminSecurityConfig(latest);
                }}
                onBackToWelcome={() => handleNavigate('welcome')}
              />
            )
          )}
        </>
      )}
    </AcademyShell>
  );
}
