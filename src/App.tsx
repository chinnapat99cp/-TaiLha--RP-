import { useCallback, useEffect, useState } from 'react';
import { AdminPasscodeGate } from './components/AdminPasscodeGate';
import { AdminView } from './components/AdminView';
import { AcademyShell } from './components/AcademyShell';
import { ExamView } from './components/ExamView';
import { LoginView } from './components/LoginView';
import { ResultView } from './components/ResultView';
import { WelcomeView } from './components/WelcomeView';
import { createSamplePassAttempt, DEFAULT_QUESTIONS } from './data/questions';
import {
  appointMemberAdminApi,
  deleteAttemptApi,
  fetchAdminOverviewApi,
  fetchAuthStatus,
  fetchQuestionsApi,
  getCooldownStatus,
  logoutDiscordApi,
  overrideCandidateCooldownApi,
  resetQuestionsApi,
  revokeMemberAdminApi,
  saveCandidateProfileApi,
  saveOwnerAdminCodeApi,
  saveQuestionsApi,
  submitAdminRegistrationApi,
  submitExamAttemptApi,
  syncDiscordProfileApi,
  verifyAdminPasscodeApi,
} from './lib/apiClient';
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
  const [discordConfigured, setDiscordConfigured] = useState(true);
  const [session, setSession] = useState<SessionState | null>(null);

  const [questions, setQuestions] = useState<ExamQuestion[]>(DEFAULT_QUESTIONS);
  const [questionsCustomized, setQuestionsCustomized] = useState(false);

  const [candidateProfile, setCandidateProfile] = useState<CandidateProfile | null>(null);
  const [candidateNameInput, setCandidateNameInput] = useState('');
  const [myAttempts, setMyAttempts] = useState<ExamAttempt[]>([]);
  const [myAdminReg, setMyAdminReg] = useState<AdminRegistration | null>(null);

  // Admin / Owner datasets (loaded strictly after server-side RBAC + passcode verification)
  const [allCandidates, setAllCandidates] = useState<CandidateProfile[]>([]);
  const [allAttempts, setAllAttempts] = useState<ExamAttempt[]>([]);
  const [adminRegistrations, setAdminRegistrations] = useState<AdminRegistration[]>([]);
  const [approvedAdminUids, setApprovedAdminUids] = useState<string[]>([]);
  const [adminSecurityConfig, setAdminSecurityConfig] = useState<AdminSecurityConfig | null>(null);
  const [isAdminPasscodeVerified, setIsAdminPasscodeVerified] = useState(false);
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

  const loadAdminOverview = useCallback(async () => {
    setIsRefreshingAdmin(true);
    try {
      const overview = await fetchAdminOverviewApi();
      setAllCandidates(overview.candidates);
      setAllAttempts(overview.attempts);
      setQuestions(overview.questions);
      setQuestionsCustomized(overview.questionsCustomized);
      setAdminRegistrations(overview.adminRegistrations);
      setApprovedAdminUids(overview.approvedAdminUids);
      setAdminSecurityConfig(overview.adminSecurity);
      setIsAdminPasscodeVerified(true);
    } catch (err) {
      if (err instanceof Error && err.message === 'PASSCODE_REQUIRED') {
        setIsAdminPasscodeVerified(false);
        setAllCandidates([]);
        setAllAttempts([]);
      } else {
        setGlobalError(err instanceof Error ? err.message : 'ไม่สามารถโหลดข้อมูลแผงผู้ดูแลได้');
      }
    } finally {
      setIsRefreshingAdmin(false);
    }
  }, []);

  const loadSessionState = useCallback(async () => {
    setGlobalError(null);
    try {
      const [status, qRes] = await Promise.all([fetchAuthStatus(), fetchQuestionsApi()]);
      setDiscordConfigured(status.discordConfigured);
      setQuestions(qRes.questions);
      setQuestionsCustomized(qRes.customized);

      if (!status.connected || !status.session) {
        setSession(null);
        setCandidateProfile(null);
        setMyAttempts([]);
        setMyAdminReg(null);
        setAllCandidates([]);
        setAllAttempts([]);
        setAdminRegistrations([]);
        setApprovedAdminUids([]);
        setAdminSecurityConfig(null);
        setIsAdminPasscodeVerified(false);
        setExamStartedAtMs(null);
        setActiveView('login');
        return;
      }

      setSession(status.session);
      setCandidateProfile(status.candidateProfile);
      setCandidateNameInput(
        status.candidateProfile?.characterName ||
          status.session.discordGlobalName ||
          status.session.discordUsername
      );
      setMyAdminReg(status.myAdminReg);
      setMyAttempts(status.myAttempts);
      setAdminSecurityConfig(status.adminSecurity);
      setIsAdminPasscodeVerified(status.isAdminPasscodeVerified);

      if (
        (status.session.role === 'owner' || status.session.role === 'admin') &&
        status.isAdminPasscodeVerified
      ) {
        await loadAdminOverview();
      } else {
        setAllCandidates([]);
        setAllAttempts([]);
        setAdminRegistrations([]);
        setApprovedAdminUids([]);
      }

      setActiveView((prev) => {
        if (prev === 'exam' || prev === 'result') return prev;
        if (status.session?.role === 'owner' || status.session?.role === 'admin') return 'admin';
        if (status.candidateProfile) return 'welcome';
        return 'login';
      });
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้');
    } finally {
      setAuthReady(true);
    }
  }, [loadAdminOverview]);

  useEffect(() => {
    void loadSessionState();
  }, [loadSessionState]);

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

  const handleSyncDiscord = async () => {
    const res = await syncDiscordProfileApi();
    setSession(res.session);
    if (res.candidateProfile) {
      setCandidateProfile(res.candidateProfile);
    }
    if (isAdminPasscodeVerified && (res.session.role === 'owner' || res.session.role === 'admin')) {
      await loadAdminOverview();
    }
  };

  const handleLogout = async () => {
    if (session) {
      try {
        window.sessionStorage.removeItem(timerStorageKey(session.uid));
      } catch {
        // ignore
      }
    }
    await logoutDiscordApi();
    setSession(null);
    setCandidateProfile(null);
    setMyAttempts([]);
    setMyAdminReg(null);
    setAllCandidates([]);
    setAllAttempts([]);
    setAdminRegistrations([]);
    setApprovedAdminUids([]);
    setAdminSecurityConfig(null);
    setIsAdminPasscodeVerified(false);
    setExamStartedAtMs(null);
    setActiveView('login');
  };

  const handleSaveCandidateProfile = async (characterName: string, rankTitle: string) => {
    const saved = await saveCandidateProfileApi(characterName, rankTitle);
    setCandidateProfile(saved);
    setCandidateNameInput(saved.characterName);
    setSession((prev) => (prev ? { ...prev, name: saved.characterName } : prev));
    if (isAdminPasscodeVerified && (session?.role === 'admin' || session?.role === 'owner')) {
      void loadAdminOverview();
    }
  };

  const handleSubmitAdminReg = async (
    displayName: string,
    positionTitle: string,
    note: string
  ) => {
    const reg = await submitAdminRegistrationApi({ displayName, positionTitle, note });
    setMyAdminReg(reg);
  };

  const handleVerifyAdminPasscode = async (
    rawCode: string
  ): Promise<{ ok: boolean; error?: string }> => {
    const result = await verifyAdminPasscodeApi(rawCode);
    if (result.ok) {
      setIsAdminPasscodeVerified(true);
      await loadAdminOverview();
    }
    return result;
  };

  const handleStartExam = async () => {
    if (!session) {
      setActiveView('login');
      return;
    }

    setIsStartingExam(true);
    setGlobalError(null);
    try {
      const resolvedName =
        candidateNameInput.trim() ||
        candidateProfile?.characterName ||
        session.discordGlobalName ||
        session.discordUsername;

      const freshProfile =
        candidateProfile && candidateProfile.characterName === resolvedName
          ? candidateProfile
          : await saveCandidateProfileApi(resolvedName, candidateProfile?.rankTitle || 'สมาชิก');

      setCandidateProfile(freshProfile);
      setCandidateNameInput(freshProfile.characterName);

      // Re-verify latest cooldown status from server before opening exam
      const latestStatus = await fetchAuthStatus();
      const verifiedProfile = latestStatus.candidateProfile ?? freshProfile;
      setCandidateProfile(verifiedProfile);

      const cooldown = getCooldownStatus(verifiedProfile);
      if (!cooldown.canTakeExam) {
        setActiveView('welcome');
        return;
      }

      const key = timerStorageKey(session.uid);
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
      if (!session || isSubmittingExam) return;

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
        const durationSeconds = timedOut
          ? EXAM_DURATION_SECONDS
          : examStartedAtMs
            ? Math.min(
                EXAM_DURATION_SECONDS,
                Math.max(1, Math.round((Date.now() - examStartedAtMs) / 1000))
              )
            : 0;

        const { attempt, updatedProfile } = await submitExamAttemptApi({
          answers,
          durationSeconds,
          timedOut,
        });

        try {
          window.sessionStorage.removeItem(timerStorageKey(session.uid));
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

        if (isAdminPasscodeVerified && (session.role === 'admin' || session.role === 'owner')) {
          void loadAdminOverview();
        }
      } catch (err) {
        setIncompleteNotice(
          err instanceof Error ? err.message : 'ไม่สามารถบันทึกผลสอบได้ กรุณาลองกดส่งอีกครั้ง'
        );
      } finally {
        setIsSubmittingExam(false);
      }
    },
    [
      session,
      isSubmittingExam,
      answers,
      questions.length,
      examStartedAtMs,
      isAdminPasscodeVerified,
      loadAdminOverview,
    ]
  );

  const handleOverrideCooldown = async (
    targetUid: string,
    mode: 'now' | 'custom' | 'reset',
    customDate?: Date
  ) => {
    const updated = await overrideCandidateCooldownApi({ targetUid, mode, customDate });
    setAllCandidates((prev) => prev.map((c) => (c.uid === targetUid ? updated : c)));
    if (candidateProfile?.uid === targetUid) {
      setCandidateProfile(updated);
    }
  };

  const handleDeleteAttempt = async (id: string) => {
    await deleteAttemptApi(id);
    setAllAttempts((prev) => prev.filter((a) => a.id !== id));
    setMyAttempts((prev) => prev.filter((a) => a.id !== id));
  };

  const handleApproveAdmin = async (reg: AdminRegistration) => {
    await appointMemberAdminApi(reg.uid, reg.positionTitle);
    await loadAdminOverview();
  };

  const handleRevokeAdmin = async (reg: AdminRegistration) => {
    await revokeMemberAdminApi(reg.uid);
    await loadAdminOverview();
  };

  const handleAppointMember = async (candidate: CandidateProfile) => {
    await appointMemberAdminApi(candidate.uid);
    await loadAdminOverview();
  };

  const handleRevokeMember = async (uid: string) => {
    await revokeMemberAdminApi(uid);
    await loadAdminOverview();
  };

  const handleSaveAdminCode = async (rawCode: string) => {
    const saved = await saveOwnerAdminCodeApi(rawCode);
    setAdminSecurityConfig(saved);
  };

  const handleUpdateQuestions = async (next: ExamQuestion[]) => {
    const saved = await saveQuestionsApi(next);
    setQuestions(saved.questions);
    setQuestionsCustomized(saved.customized);
  };

  const handleResetQuestions = async () => {
    const saved = await resetQuestionsApi();
    setQuestions(saved.questions);
    setQuestionsCustomized(saved.customized);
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
            กำลังตรวจสอบการเชื่อมต่อบัญชี Discord และสำนักศึกษาหลวง...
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
              discordConfigured={discordConfigured}
              session={session}
              candidateProfile={candidateProfile}
              myAdminReg={myAdminReg}
              myAttemptCount={myAttempts.length}
              adminSecurityConfig={adminSecurityConfig}
              isAdminPasscodeVerified={isAdminPasscodeVerified}
              onAuthCompleted={loadSessionState}
              onSyncDiscord={handleSyncDiscord}
              onVerifyAdminPasscode={handleVerifyAdminPasscode}
              onSaveCandidateProfile={handleSaveCandidateProfile}
              onSubmitAdminReg={handleSubmitAdminReg}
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
              candidateName={
                candidateProfile?.characterName ||
                candidateNameInput ||
                session?.discordGlobalName ||
                session?.discordUsername ||
                'เจ้าหน้าที่ผู้เข้าสอบ'
              }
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
              onBackToAdmin={
                isStaff && isAdminPasscodeVerified ? () => handleNavigate('admin') : undefined
              }
            />
          )}

          {activeView === 'admin' && isStaff && session && (
            isAdminPasscodeVerified ? (
              <AdminView
                role={session.role}
                adminEmail={session.email || `@${session.discordUsername}`}
                candidates={allCandidates}
                attempts={allAttempts}
                adminRegistrations={adminRegistrations}
                approvedAdminUids={approvedAdminUids}
                adminSecurityConfig={adminSecurityConfig}
                questions={questions}
                questionsFromFirestore={questionsCustomized}
                passThreshold={passThreshold}
                isRefreshing={isRefreshingAdmin}
                onRefreshData={loadAdminOverview}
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
                adminEmail={session.email || `@${session.discordUsername}`}
                adminSecurityConfig={adminSecurityConfig}
                onVerifyPasscode={handleVerifyAdminPasscode}
                onReloadConfig={loadSessionState}
                onBackToWelcome={() => handleNavigate('welcome')}
              />
            )
          )}
        </>
      )}
    </AcademyShell>
  );
}
