import React, { useMemo, useState } from 'react';
import {
  Award,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  Crown,
  Download,
  Eye,
  EyeOff,
  History,
  KeyRound,
  Link2,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Unlock,
  Upload,
  UserPlus,
  Users,
  XCircle,
} from 'lucide-react';
import {
  formatRemainingCooldown,
  getCooldownStatus,
} from '../lib/apiClient';
import {
  DEFAULT_GAS_EXEC_URL,
  fetchQuestionsFromExternalUrl,
  parseQuestionsFromTable,
} from '../lib/importer';
import { exportAttemptsCsv, formatDurationThai, formatThaiDate } from '../lib/storage';
import {
  AdminRegistration,
  AdminSecurityConfig,
  CandidateProfile,
  CATEGORY_LABELS,
  ExamAttempt,
  ExamQuestion,
  OWNER_EMAIL,
  QuestionCategory,
  THAI_CHOICE_LABELS,
  UserRole,
} from '../types';

interface AdminViewProps {
  role: UserRole;
  adminEmail: string;
  candidates: CandidateProfile[];
  attempts: ExamAttempt[];
  adminRegistrations: AdminRegistration[];
  approvedAdminUids: string[];
  adminSecurityConfig: AdminSecurityConfig | null;
  questions: ExamQuestion[];
  questionsFromFirestore: boolean;
  passThreshold: number;
  isRefreshing: boolean;
  onRefreshData: () => Promise<void>;
  onViewAttempt: (attempt: ExamAttempt) => void;
  onViewSamplePass: () => void;
  onDeleteAttempt: (id: string) => Promise<void>;
  onOverrideCooldown: (
    targetUid: string,
    mode: 'now' | 'custom' | 'reset',
    customDate?: Date
  ) => Promise<void>;
  onApproveAdmin: (reg: AdminRegistration) => Promise<void>;
  onRevokeAdmin: (reg: AdminRegistration) => Promise<void>;
  onAppointMember: (candidate: CandidateProfile) => Promise<void>;
  onRevokeMember: (uid: string) => Promise<void>;
  onSaveAdminCode: (rawCode: string) => Promise<void>;
  onUpdateQuestions: (questions: ExamQuestion[]) => Promise<void>;
  onResetQuestions: () => Promise<void>;
}

export const AdminView: React.FC<AdminViewProps> = ({
  role,
  adminEmail,
  candidates,
  attempts,
  adminRegistrations,
  approvedAdminUids,
  adminSecurityConfig,
  questions,
  questionsFromFirestore,
  passThreshold,
  isRefreshing,
  onRefreshData,
  onViewAttempt,
  onViewSamplePass,
  onDeleteAttempt,
  onOverrideCooldown,
  onApproveAdmin,
  onRevokeAdmin,
  onAppointMember,
  onRevokeMember,
  onSaveAdminCode,
  onUpdateQuestions,
  onResetQuestions,
}) => {
  const isOwner = role === 'owner';

  const [activeTab, setActiveTab] = useState<'candidates' | 'records' | 'bank' | 'admins'>(
    'candidates'
  );
  const [candidateSearch, setCandidateSearch] = useState('');
  const [expandedCandidateUid, setExpandedCandidateUid] = useState<string | null>(null);
  const [customDateByUid, setCustomDateByUid] = useState<Record<string, string>>({});
  const [actionBusyUid, setActionBusyUid] = useState<string | null>(null);
  const [adminStatusMsg, setAdminStatusMsg] = useState('');

  // Owner-only: Admin verification code & member appointment picker
  const [memberPickSearch, setMemberPickSearch] = useState('');
  const [newAdminCode, setNewAdminCode] = useState('');
  const [confirmAdminCode, setConfirmAdminCode] = useState('');
  const [showNewAdminCode, setShowNewAdminCode] = useState(false);
  const [codeSaving, setCodeSaving] = useState(false);
  const [codeMessage, setCodeMessage] = useState('');
  const [codeError, setCodeError] = useState('');

  // Attempts filters
  const [statusFilter, setStatusFilter] = useState<'all' | 'pass' | 'fail'>('all');
  const [attemptSearch, setAttemptSearch] = useState('');

  // Question editor state
  const [editingId, setEditingId] = useState<number | null>(null);
  const [draftPrompt, setDraftPrompt] = useState('');
  const [draftCategory, setDraftCategory] = useState<QuestionCategory>('structure');
  const [draftChoices, setDraftChoices] = useState<string[]>(['', '', '', '']);
  const [draftCorrect, setDraftCorrect] = useState(0);
  const [bankNotice, setBankNotice] = useState('');
  const [bankError, setBankError] = useState('');
  const [isSavingBank, setIsSavingBank] = useState(false);

  // External sync / bulk import state
  const [showImportPanel, setShowImportPanel] = useState(false);
  const [syncUrl, setSyncUrl] = useState(`${DEFAULT_GAS_EXEC_URL}?api=questions`);
  const [isSyncing, setIsSyncing] = useState(false);
  const [bulkText, setBulkText] = useState('');

  const approvedAdminUidSet = useMemo(() => new Set(approvedAdminUids), [approvedAdminUids]);

  const selectableMembers = useMemo(() => {
    const q = memberPickSearch.trim().toLowerCase();
    return candidates.filter((c) => {
      if (c.email.toLowerCase() === OWNER_EMAIL.toLowerCase()) return false;
      if (!q) return true;
      return (
        c.characterName.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q) ||
        (c.discordUsername ?? '').toLowerCase().includes(q) ||
        c.rankTitle.toLowerCase().includes(q)
      );
    });
  }, [candidates, memberPickSearch]);

  const handleSaveVerificationCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setCodeMessage('');
    setCodeError('');
    const trimmed = newAdminCode.trim();
    if (trimmed.length < 4) {
      setCodeError('รหัสยืนยันผู้ดูแลต้องมีความยาวอย่างน้อย 4 ตัวอักษร');
      return;
    }
    if (trimmed !== confirmAdminCode.trim()) {
      setCodeError('รหัสยืนยันทั้งสองช่องไม่ตรงกัน กรุณาตรวจสอบอีกครั้ง');
      return;
    }

    setCodeSaving(true);
    try {
      await onSaveAdminCode(trimmed);
      setNewAdminCode('');
      setConfirmAdminCode('');
      setCodeMessage('บันทึกรหัสยืนยันผู้ดูแลใหม่เรียบร้อยแล้ว (ผู้ดูแลทุกคนต้องใช้รหัสใหม่นี้ในการเข้าแผงผู้ดูแล)');
    } catch (err) {
      setCodeError(err instanceof Error ? err.message : 'ไม่สามารถบันทึกรหัสยืนยันได้');
    } finally {
      setCodeSaving(false);
    }
  };

  const stats = useMemo(() => {
    const totalCandidates = candidates.length;
    const totalAttempts = attempts.length;
    const passedAttempts = attempts.filter((a) => a.passed).length;
    const lockedCount = candidates.filter((c) => !getCooldownStatus(c).canTakeExam).length;
    return { totalCandidates, totalAttempts, passedAttempts, lockedCount };
  }, [candidates, attempts]);

  const attemptsByUid = useMemo(() => {
    const map = new Map<string, ExamAttempt[]>();
    attempts.forEach((a) => {
      const list = map.get(a.uid) ?? [];
      list.push(a);
      map.set(a.uid, list);
    });
    return map;
  }, [attempts]);

  const filteredCandidates = useMemo(() => {
    const q = candidateSearch.trim().toLowerCase();
    if (!q) return candidates;
    return candidates.filter(
      (c) =>
        c.characterName.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q) ||
        (c.discordUsername ?? '').toLowerCase().includes(q) ||
        c.rankTitle.toLowerCase().includes(q)
    );
  }, [candidates, candidateSearch]);

  const filteredAttempts = useMemo(() => {
    const q = attemptSearch.trim().toLowerCase();
    return attempts.filter((item) => {
      if (statusFilter === 'pass' && !item.passed) return false;
      if (statusFilter === 'fail' && item.passed) return false;
      if (q) {
        return (
          item.candidateName.toLowerCase().includes(q) ||
          item.email.toLowerCase().includes(q) ||
          item.decreeNumber.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [attempts, statusFilter, attemptSearch]);

  const handleCooldownAction = async (
    targetUid: string,
    mode: 'now' | 'custom' | 'reset',
    customDateStr?: string
  ) => {
    setActionBusyUid(targetUid);
    setAdminStatusMsg('');
    try {
      let customDate: Date | undefined;
      if (mode === 'custom') {
        if (!customDateStr) {
          setAdminStatusMsg('กรุณาเลือกวันและเวลาที่อนุญาตให้สอบใหม่ก่อนกดบันทึก');
          setActionBusyUid(null);
          return;
        }
        customDate = new Date(customDateStr);
        if (Number.isNaN(customDate.getTime())) {
          setAdminStatusMsg('รูปแบบวันเวลาไม่ถูกต้อง');
          setActionBusyUid(null);
          return;
        }
      }
      await onOverrideCooldown(targetUid, mode, customDate);
      setAdminStatusMsg(
        mode === 'now'
          ? 'ปลดล็อกสิทธิ์ให้ผู้เข้าสอบสอบใหม่ได้ทันทีเรียบร้อยแล้ว'
          : mode === 'custom'
            ? 'ปรับกำหนดวันเวลาสอบใหม่เรียบร้อยแล้ว'
            : 'คืนค่าเกณฑ์เว้นระยะ 7 วันตามมาตรฐานแล้ว'
      );
    } finally {
      setActionBusyUid(null);
    }
  };

  const startNewQuestion = () => {
    setEditingId(-1);
    setDraftPrompt('');
    setDraftCategory('structure');
    setDraftChoices(['', '', '', '']);
    setDraftCorrect(0);
    setBankNotice('');
    setBankError('');
  };

  const startEditQuestion = (q: ExamQuestion) => {
    setEditingId(q.id);
    setDraftPrompt(q.prompt);
    setDraftCategory(q.category);
    setDraftChoices([...q.choices]);
    setDraftCorrect(q.correctIndex);
    setBankNotice('');
    setBankError('');
  };

  const handleSaveQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedPrompt = draftPrompt.trim();
    const cleanedChoices = draftChoices.map((c) => c.trim()).filter(Boolean);

    if (!cleanedPrompt || cleanedChoices.length < 2) {
      setBankError('กรุณากรอกคำถามและตัวเลือกอย่างน้อย 2 ข้อ');
      return;
    }

    const safeCorrect = Math.min(draftCorrect, cleanedChoices.length - 1);
    setIsSavingBank(true);
    setBankError('');
    try {
      if (editingId === -1) {
        const nextId = questions.reduce((max, q) => Math.max(max, q.id), 0) + 1;
        await onUpdateQuestions([
          ...questions,
          {
            id: nextId,
            prompt: cleanedPrompt,
            category: draftCategory,
            choices: cleanedChoices,
            correctIndex: safeCorrect,
          },
        ]);
        setBankNotice('บันทึกคำถามใหม่ลงฐานข้อมูลเรียบร้อยแล้ว');
      } else if (editingId !== null) {
        await onUpdateQuestions(
          questions.map((q) =>
            q.id === editingId
              ? {
                  ...q,
                  prompt: cleanedPrompt,
                  category: draftCategory,
                  choices: cleanedChoices,
                  correctIndex: safeCorrect,
                }
              : q
          )
        );
        setBankNotice('บันทึกการแก้ไขข้อสอบลงฐานข้อมูลแล้ว');
      }
      setEditingId(null);
    } catch (err) {
      setBankError(err instanceof Error ? err.message : 'ไม่สามารถบันทึกข้อสอบได้');
    } finally {
      setIsSavingBank(false);
    }
  };

  const handleDeleteQuestion = async (id: number) => {
    if (questions.length <= 1) {
      setBankError('ต้องมีข้อสอบอย่างน้อย 1 ข้อในระบบ');
      return;
    }
    setIsSavingBank(true);
    setBankError('');
    try {
      await onUpdateQuestions(questions.filter((q) => q.id !== id));
      setBankNotice('ลบข้อสอบออกจากฐานข้อมูลแล้ว');
    } finally {
      setIsSavingBank(false);
    }
  };

  const handleSyncFromUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    setBankNotice('');
    setBankError('');
    setIsSyncing(true);
    try {
      const imported = await fetchQuestionsFromExternalUrl(syncUrl);
      await onUpdateQuestions(imported);
      setShowImportPanel(false);
      setBankNotice(`ซิงค์ข้อสอบลงฐานข้อมูลสำเร็จ (${imported.length} ข้อ)`);
    } catch (err) {
      setBankError(err instanceof Error ? err.message : 'ไม่สามารถดึงข้อสอบจากลิงก์ได้');
    } finally {
      setIsSyncing(false);
    }
  };

  const handleBulkImport = async () => {
    setBankNotice('');
    setBankError('');
    setIsSavingBank(true);
    try {
      const imported = parseQuestionsFromTable(bulkText);
      await onUpdateQuestions(imported);
      setBulkText('');
      setShowImportPanel(false);
      setBankNotice(`นำเข้าข้อสอบลงฐานข้อมูลทั้งหมด ${imported.length} ข้อเรียบร้อยแล้ว`);
    } catch (err) {
      setBankError(err instanceof Error ? err.message : 'ไม่สามารถนำเข้าข้อมูลข้อสอบได้');
    } finally {
      setIsSavingBank(false);
    }
  };

  return (
    <div className="flex flex-col gap-gutter-lg">
      {/* Header Row */}
      <section className="flex flex-col md:flex-row md:items-center justify-between gap-gutter-md pb-gutter-md border-b border-light-outline-variant">
        <div className="flex flex-col gap-gutter-xs">
          <span className="font-label text-label-sm text-light-secondary">
            {isOwner ? 'แผงควบคุมยศเจ้าของระบบ' : 'แผงควบคุมผู้ดูแลระบบ'} · {adminEmail}
          </span>
          <h1 className="font-display text-headline-lg text-light-on-surface">
            ทะเบียนผู้เข้าสอบ ประวัติการสอบ และคลังข้อสอบ
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-gutter-xs self-start md:self-auto">
          <button
            type="button"
            disabled={isRefreshing}
            onClick={onRefreshData}
            className="inline-flex items-center gap-1.5 px-gutter-md py-gutter-sm rounded bg-light-surface-container-low text-light-on-surface border border-light-outline font-label text-label-sm hover:bg-light-surface-container disabled:opacity-60 cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-4 h-4 shrink-0 ${isRefreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>รีเฟรชข้อมูล</span>
          </button>

          <button
            type="button"
            onClick={onViewSamplePass}
            className="inline-flex items-center gap-1.5 px-gutter-md py-gutter-sm rounded bg-light-secondary-container text-light-on-secondary-container border border-bronze-gold font-label text-label-sm hover:opacity-90 cursor-pointer whitespace-nowrap"
          >
            <Award className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>ตัวอย่างใบประกาศ</span>
          </button>
        </div>
      </section>

      {/* Summary KPI Row */}
      <section className="grid grid-cols-2 sm:grid-cols-4 gap-gutter-sm">
        <div className="p-gutter-md rounded bg-light-surface-container-low border border-light-outline-variant flex flex-col gap-1">
          <span className="font-label text-label-sm text-light-on-surface-variant">
            ผู้เข้าสอบลงทะเบียน
          </span>
          <span className="font-mono text-headline-lg text-light-on-surface tabular-nums">
            {stats.totalCandidates}
          </span>
        </div>
        <div className="p-gutter-md rounded bg-light-surface-container-low border border-light-outline-variant flex flex-col gap-1">
          <span className="font-label text-label-sm text-light-on-surface-variant">
            ส่งข้อสอบทั้งหมด
          </span>
          <span className="font-mono text-headline-lg text-light-on-surface tabular-nums">
            {stats.totalAttempts}
          </span>
        </div>
        <div className="p-gutter-md rounded bg-light-surface-container-low border border-light-outline-variant flex flex-col gap-1">
          <span className="font-label text-label-sm text-light-on-surface-variant">สอบผ่าน</span>
          <span className="font-mono text-headline-lg text-success tabular-nums">
            {stats.passedAttempts}
          </span>
        </div>
        <div className="p-gutter-md rounded bg-light-secondary-container border border-bronze-gold flex flex-col gap-1">
          <span className="font-label text-label-sm text-light-on-secondary-container">
            ติดเว้นระยะ 7 วัน
          </span>
          <span className="font-mono text-headline-lg text-light-on-secondary-container tabular-nums">
            {stats.lockedCount}
          </span>
        </div>
      </section>

      {/* Primary Section Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-gutter-md">
        <div
          role="tablist"
          aria-label="หมวดจัดการระบบผู้ดูแล"
          className="flex flex-wrap gap-gutter-xs p-gutter-xs rounded bg-light-surface-container border border-light-outline-variant"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'candidates'}
            onClick={() => setActiveTab('candidates')}
            className={`inline-flex items-center gap-1.5 px-gutter-md py-gutter-xs rounded font-label text-label-sm whitespace-nowrap cursor-pointer ${
              activeTab === 'candidates'
                ? 'bg-light-primary text-light-on-primary'
                : 'text-light-on-surface-variant hover:bg-light-surface-container-high'
            }`}
          >
            <Users className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>ทะเบียนผู้เข้าสอบ ({candidates.length})</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'records'}
            onClick={() => setActiveTab('records')}
            className={`inline-flex items-center gap-1.5 px-gutter-md py-gutter-xs rounded font-label text-label-sm whitespace-nowrap cursor-pointer ${
              activeTab === 'records'
                ? 'bg-light-primary text-light-on-primary'
                : 'text-light-on-surface-variant hover:bg-light-surface-container-high'
            }`}
          >
            <History className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>ประวัติการสอบทั้งหมด ({attempts.length})</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'bank'}
            onClick={() => setActiveTab('bank')}
            className={`inline-flex items-center gap-1.5 px-gutter-md py-gutter-xs rounded font-label text-label-sm whitespace-nowrap cursor-pointer ${
              activeTab === 'bank'
                ? 'bg-light-primary text-light-on-primary'
                : 'text-light-on-surface-variant hover:bg-light-surface-container-high'
            }`}
          >
            <BookOpen className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>คลังข้อสอบ ({questions.length})</span>
          </button>

          {/* OWNER-ONLY TAB: Admin Registrations */}
          {isOwner && (
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'admins'}
              onClick={() => setActiveTab('admins')}
              className={`inline-flex items-center gap-1.5 px-gutter-md py-gutter-xs rounded font-label text-label-sm whitespace-nowrap cursor-pointer ${
                activeTab === 'admins'
                  ? 'bg-light-tertiary text-light-on-tertiary'
                  : 'text-light-tertiary hover:bg-light-surface-container-high'
              }`}
            >
              <Crown className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>จัดการผู้ดูแล & รหัสยืนยัน ({approvedAdminUids.length})</span>
            </button>
          )}
        </div>

        {activeTab === 'records' && attempts.length > 0 && (
          <button
            type="button"
            onClick={() => exportAttemptsCsv(filteredAttempts)}
            className="inline-flex items-center gap-1.5 px-gutter-md py-gutter-xs rounded bg-light-surface-container-low text-light-on-surface border border-light-outline font-label text-label-sm hover:bg-light-surface-container cursor-pointer whitespace-nowrap"
          >
            <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>ส่งออก CSV</span>
          </button>
        )}
      </div>

      {adminStatusMsg && (
        <div className="p-gutter-sm rounded bg-light-secondary-container border border-bronze-gold text-light-on-secondary-container font-label text-label-sm">
          {adminStatusMsg}
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 1: REGISTERED CANDIDATES + INDIVIDUAL HISTORY + COOLDOWN OVERRIDE */}
      {/* ===================================================================== */}
      {activeTab === 'candidates' && (
        <section className="flex flex-col gap-gutter-md">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-sm">
            <div className="relative flex-1 max-w-md">
              <Search
                className="w-4 h-4 text-light-on-surface-variant absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                value={candidateSearch}
                onChange={(e) => setCandidateSearch(e.target.value)}
                placeholder="ค้นหาชื่อตัวละคร อีเมล หรือตำแหน่งผู้เข้าสอบ"
                className="w-full pl-9 pr-gutter-md py-gutter-xs rounded bg-light-surface-bright text-light-on-surface border border-light-outline font-body text-body-md focus:outline-none focus:border-light-primary"
              />
            </div>
            <span className="font-label text-label-sm text-light-on-surface-variant">
              แสดงข้อมูลลงทะเบียนผู้เข้าสอบทั้งหมด (ไม่รวมทะเบียนผู้ดูแล)
            </span>
          </div>

          {filteredCandidates.length === 0 ? (
            <div className="p-gutter-xl rounded border border-light-outline-variant bg-light-surface-container-low text-center">
              <p className="font-title text-title-md text-light-on-surface">
                ยังไม่มีผู้เข้าสอบลงทะเบียน
              </p>
              <p className="font-body text-body-md text-light-on-surface-variant mt-1">
                เมื่อผู้เข้าสอบล็อกอินด้วยบัญชี Discord รายชื่อจะปรากฏที่นี่โดยอัตโนมัติ
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-gutter-sm">
              {filteredCandidates.map((cand) => {
                const cd = getCooldownStatus(cand);
                const personAttempts = attemptsByUid.get(cand.uid) ?? [];
                const isExpanded = expandedCandidateUid === cand.uid;
                const isBusy = actionBusyUid === cand.uid;

                return (
                  <article
                    key={cand.uid}
                    className="rounded border border-light-outline-variant bg-light-surface-container-low p-gutter-md flex flex-col gap-gutter-md"
                  >
                    <div className="flex flex-col md:flex-row md:items-start justify-between gap-gutter-md">
                      <div className="flex items-start gap-gutter-sm">
                        {cand.discordAvatarUrl && (
                          <img
                            src={cand.discordAvatarUrl}
                            alt=""
                            className="w-10 h-10 rounded-full border border-bronze-gold object-cover shrink-0 mt-0.5"
                          />
                        )}
                        <div className="flex flex-col gap-1">
                          <div className="flex flex-wrap items-center gap-gutter-sm">
                            <h3 className="font-headline text-title-md text-light-on-surface">
                              {cand.characterName}
                            </h3>
                            {cand.discordUsername && (
                              <span className="font-mono text-label-sm text-light-secondary">
                                @{cand.discordUsername}
                              </span>
                            )}
                            <span className="font-label text-label-sm text-light-on-surface-variant">
                              · {cand.rankTitle || 'สมาชิก'}
                            </span>
                            <span
                              className={`font-label text-label-sm font-semibold ${
                                cand.hasPassed ? 'text-success' : 'text-light-on-surface-variant'
                              }`}
                            >
                              · {cand.hasPassed ? 'ผ่านเกณฑ์แล้ว' : 'ยังไม่ผ่านเกณฑ์'}
                            </span>
                          </div>

                          <p className="font-body text-body-md text-light-on-surface-variant">
                            Discord ID: <span className="font-mono text-light-on-surface">{cand.discordId || cand.uid}</span>
                            {cand.email ? (
                              <>
                                {' '}· อีเมล: <span className="text-light-on-surface">{cand.email}</span>
                              </>
                            ) : null}{' '}
                            · ลงทะเบียน: {formatThaiDate(cand.registeredAtMs)}
                          </p>

                        <p className="font-label text-label-sm text-light-on-surface-variant tabular-nums">
                          สอบแล้ว {cand.totalAttempts} ครั้ง · คะแนนสูงสุด {cand.bestScore} ·{' '}
                          {cd.canTakeExam ? (
                            <span className="text-success font-semibold">
                              {cd.isOverridden
                                ? `ปลดล็อกให้สอบก่อนกำหนดแล้ว (โดย ${cd.overrideBy || 'ผู้ดูแล'})`
                                : 'พร้อมสอบรอบถัดไป'}
                            </span>
                          ) : (
                            <span className="text-light-tertiary font-semibold">
                              ติดเว้นระยะ 7 วัน — สอบได้อีก {formatRemainingCooldown(cd.remainingMs)}{' '}
                              ({cd.eligibleAtMs ? formatThaiDate(cd.eligibleAtMs) : ''})
                            </span>
                          )}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-gutter-xs shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedCandidateUid(isExpanded ? null : cand.uid)
                          }
                          className="inline-flex items-center gap-1 px-gutter-md py-1.5 rounded border border-light-outline bg-light-surface text-light-on-surface font-label text-label-sm hover:border-bronze-gold cursor-pointer whitespace-nowrap"
                        >
                          <History className="w-4 h-4 shrink-0" aria-hidden="true" />
                          <span>
                            {isExpanded
                              ? 'ซ่อนประวัติและตั้งค่า'
                              : `ประวัติสอบ (${personAttempts.length}) / ปรับสิทธิ์`}
                          </span>
                        </button>

                        {!cd.canTakeExam && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleCooldownAction(cand.uid, 'now')}
                            className="inline-flex items-center gap-1 px-gutter-md py-1.5 rounded bg-light-primary text-light-on-primary border border-bronze-gold font-label text-label-sm hover:bg-light-primary-container disabled:opacity-60 cursor-pointer whitespace-nowrap"
                          >
                            <Unlock className="w-4 h-4 shrink-0" aria-hidden="true" />
                            <span>ปลดล็อกให้สอบได้ทันที</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Expanded: Cooldown Override Controls + Candidate's Individual Attempts */}
                    {isExpanded && (
                      <div className="pt-gutter-md border-t border-light-outline-variant flex flex-col gap-gutter-md">
                        {/* Cooldown Override Bar */}
                        <div className="p-gutter-md rounded bg-light-surface border border-light-outline-variant flex flex-col gap-gutter-sm">
                          <span className="font-label text-label-sm text-light-on-surface font-semibold">
                            ปรับกำหนดเวลาสอบใหม่ (ยกเว้นเกณฑ์เว้นระยะ 7 วัน)
                          </span>
                          <div className="flex flex-wrap items-center gap-gutter-sm">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleCooldownAction(cand.uid, 'now')}
                              className="inline-flex items-center gap-1.5 px-gutter-md py-1.5 rounded bg-light-primary text-light-on-primary border border-bronze-gold font-label text-label-sm cursor-pointer whitespace-nowrap"
                            >
                              <Unlock className="w-4 h-4 shrink-0" aria-hidden="true" />
                              <span>อนุญาตให้สอบได้ทันที</span>
                            </button>

                            <div className="flex flex-wrap items-center gap-gutter-xs">
                              <input
                                type="datetime-local"
                                value={customDateByUid[cand.uid] ?? ''}
                                onChange={(e) =>
                                  setCustomDateByUid((prev) => ({
                                    ...prev,
                                    [cand.uid]: e.target.value,
                                  }))
                                }
                                aria-label="กำหนดวันเวลาที่อนุญาตให้สอบใหม่"
                                className="px-gutter-sm py-1 rounded bg-light-surface-bright border border-light-outline text-label-sm font-mono"
                              />
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  handleCooldownAction(
                                    cand.uid,
                                    'custom',
                                    customDateByUid[cand.uid]
                                  )
                                }
                                className="inline-flex items-center gap-1 px-gutter-md py-1.5 rounded bg-light-secondary-container text-light-on-secondary-container border border-bronze-gold font-label text-label-sm cursor-pointer whitespace-nowrap"
                              >
                                <CalendarClock className="w-4 h-4 shrink-0" aria-hidden="true" />
                                <span>กำหนดวันเวลาสอบใหม่</span>
                              </button>
                            </div>

                            {cand.retakeAllowedAtMs !== null && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleCooldownAction(cand.uid, 'reset')}
                                className="px-gutter-md py-1.5 rounded bg-light-surface-container-low text-light-on-surface border border-light-outline font-label text-label-sm cursor-pointer whitespace-nowrap"
                              >
                                คืนค่าเว้นระยะ 7 วัน
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Individual Exam History */}
                        <div className="flex flex-col gap-gutter-xs">
                          <span className="font-label text-label-sm text-light-on-surface font-semibold">
                            ประวัติการสอบของ {cand.characterName} ({personAttempts.length} ครั้ง)
                          </span>
                          {personAttempts.length === 0 ? (
                            <p className="font-body text-body-md text-light-on-surface-variant">
                              ผู้เข้าสอบรายนี้ยังไม่เคยส่งกระดาษคำตอบ
                            </p>
                          ) : (
                            personAttempts.map((att) => (
                              <div
                                key={att.id}
                                className="p-gutter-sm px-gutter-md rounded bg-light-surface border border-light-outline-variant flex flex-wrap items-center justify-between gap-gutter-sm"
                              >
                                <div className="flex flex-wrap items-center gap-gutter-sm text-body-md tabular-nums">
                                  <span className="font-mono text-label-sm text-light-secondary">
                                    {att.decreeNumber}
                                  </span>
                                  <span>·</span>
                                  <span className="font-semibold">
                                    {att.score}/{att.totalQuestions}
                                  </span>
                                  <span>·</span>
                                  <span
                                    className={`font-label text-label-sm font-semibold ${
                                      att.passed ? 'text-success' : 'text-light-tertiary'
                                    }`}
                                  >
                                    {att.passed ? 'สอบผ่าน' : 'ไม่ผ่านเกณฑ์'}
                                  </span>
                                  <span>·</span>
                                  <span className="text-label-sm text-light-on-surface-variant">
                                    ใช้เวลา {formatDurationThai(att.durationSeconds)}
                                    {att.timedOut ? ' (หมดเวลา)' : ''} · {formatThaiDate(att.submittedAtMs)}
                                  </span>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => onViewAttempt(att)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-light-outline-variant bg-light-surface-container-low text-light-on-surface text-label-sm hover:border-bronze-gold cursor-pointer"
                                >
                                  <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>ดูผลและเฉลย</span>
                                </button>
                              </div>
                            ))
                          )}
                        </div>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* ===================================================================== */}
      {/* TAB 2: ALL EXAM ATTEMPTS TABLE                                        */}
      {/* ===================================================================== */}
      {activeTab === 'records' && (
        <section className="flex flex-col gap-gutter-md">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-sm">
            <div className="relative flex-1 max-w-sm">
              <Search
                className="w-4 h-4 text-light-on-surface-variant absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                value={attemptSearch}
                onChange={(e) => setAttemptSearch(e.target.value)}
                placeholder="ค้นหาชื่อ อีเมล หรือเลขที่ประกาศ"
                className="w-full pl-9 pr-gutter-md py-gutter-xs rounded bg-light-surface-bright text-light-on-surface border border-light-outline font-body text-body-md focus:outline-none focus:border-light-primary"
              />
            </div>

            <div className="flex items-center gap-1 p-1 rounded bg-light-surface-container border border-light-outline-variant self-start sm:self-auto">
              {[
                { key: 'all' as const, label: 'ทั้งหมด' },
                { key: 'pass' as const, label: 'สอบผ่าน' },
                { key: 'fail' as const, label: 'ไม่ผ่าน' },
              ].map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setStatusFilter(opt.key)}
                  className={`px-3 py-1 rounded text-label-sm font-label whitespace-nowrap cursor-pointer ${
                    statusFilter === opt.key
                      ? 'bg-light-surface text-light-on-surface font-semibold'
                      : 'text-light-on-surface-variant hover:text-light-on-surface'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {filteredAttempts.length === 0 ? (
            <div className="p-gutter-xl rounded border border-light-outline-variant bg-light-surface-container-low text-center">
              <p className="font-title text-title-md text-light-on-surface">
                ยังไม่มีประวัติการสอบที่ตรงกับเงื่อนไข
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto rounded border border-light-outline-variant bg-light-surface-bright">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-light-surface-container-low border-b border-light-outline-variant font-label text-label-sm text-light-on-surface-variant">
                    <th className="px-gutter-md py-gutter-sm whitespace-nowrap">เลขที่</th>
                    <th className="px-gutter-md py-gutter-sm whitespace-nowrap">ผู้เข้าสอบ / อีเมล</th>
                    <th className="px-gutter-md py-gutter-sm whitespace-nowrap text-right">คะแนน</th>
                    <th className="px-gutter-md py-gutter-sm whitespace-nowrap">เวลาที่ใช้</th>
                    <th className="px-gutter-md py-gutter-sm whitespace-nowrap">ผลสอบ</th>
                    <th className="px-gutter-md py-gutter-sm whitespace-nowrap text-right">จัดการ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-light-outline-variant/70 font-body text-body-md">
                  {filteredAttempts.map((item) => (
                    <tr key={item.id} className="hover:bg-light-surface-container-low/60">
                      <td className="px-gutter-md py-gutter-sm font-mono text-label-sm text-light-secondary whitespace-nowrap tabular-nums">
                        {item.decreeNumber}
                      </td>
                      <td className="px-gutter-md py-gutter-sm">
                        <div className="flex flex-col">
                          <span className="font-medium text-light-on-surface">{item.candidateName}</span>
                          <span className="text-label-sm text-light-on-surface-variant">
                            {item.email} · {formatThaiDate(item.submittedAtMs)}
                          </span>
                        </div>
                      </td>
                      <td className="px-gutter-md py-gutter-sm text-right font-mono tabular-nums whitespace-nowrap">
                        {item.score}/{item.totalQuestions}
                      </td>
                      <td className="px-gutter-md py-gutter-sm text-label-sm text-light-on-surface-variant whitespace-nowrap tabular-nums">
                        {formatDurationThai(item.durationSeconds)}
                        {item.timedOut ? ' (หมดเวลา)' : ''}
                      </td>
                      <td className="px-gutter-md py-gutter-sm whitespace-nowrap">
                        <span
                          className={`font-label text-label-sm font-semibold ${
                            item.passed ? 'text-success' : 'text-light-tertiary'
                          }`}
                        >
                          {item.passed ? 'สอบผ่าน' : 'ไม่ผ่านเกณฑ์'}
                        </span>
                      </td>
                      <td className="px-gutter-md py-gutter-sm text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-gutter-xs">
                          <button
                            type="button"
                            onClick={() => onViewAttempt(item)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-light-outline-variant bg-light-surface-container-low text-light-on-surface text-label-sm hover:border-bronze-gold cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>ดูผล</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void onDeleteAttempt(item.id)}
                            aria-label={`ลบผลสอบของ ${item.candidateName}`}
                            className="p-1.5 rounded border border-transparent text-light-on-surface-variant hover:text-light-error hover:bg-light-error-container/50 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" aria-hidden="true" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* ===================================================================== */}
      {/* TAB 3: QUESTION BANK (FIRESTORE SYNCED)                               */}
      {/* ===================================================================== */}
      {activeTab === 'bank' && (
        <section className="flex flex-col gap-gutter-md">
          <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
            <p className="font-body text-body-md text-light-on-surface-variant tabular-nums">
              เกณฑ์สอบผ่าน: {passThreshold} จาก {questions.length} ข้อ ·{' '}
              {questionsFromFirestore ? 'ซิงค์บนฐานข้อมูลกลางแล้ว' : 'ใช้ชุดข้อสอบมาตรฐาน (บันทึกเมื่อแก้ไขหรือนำเข้า)'}
            </p>
            <div className="flex flex-wrap items-center gap-gutter-sm">
              <button
                type="button"
                onClick={() => {
                  setShowImportPanel((prev) => !prev);
                  setEditingId(null);
                  setBankError('');
                }}
                className="inline-flex items-center gap-1.5 px-gutter-md py-gutter-xs rounded bg-light-secondary-container text-light-on-secondary-container border border-bronze-gold font-label text-label-sm hover:opacity-90 cursor-pointer whitespace-nowrap"
              >
                <Upload className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>นำเข้า / ซิงค์ข้อสอบ</span>
              </button>
              <button
                type="button"
                onClick={startNewQuestion}
                className="inline-flex items-center gap-1.5 px-gutter-md py-gutter-xs rounded bg-light-primary text-light-on-primary border border-bronze-gold font-label text-label-sm hover:bg-light-primary-container cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>เพิ่มข้อสอบ</span>
              </button>
              <button
                type="button"
                disabled={isSavingBank}
                onClick={async () => {
                  setIsSavingBank(true);
                  setBankError('');
                  try {
                    await onResetQuestions();
                    setEditingId(null);
                    setBankNotice('บันทึกชุดข้อสอบมาตรฐาน 15 ข้อลงฐานข้อมูลกลางแล้ว');
                  } finally {
                    setIsSavingBank(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-gutter-md py-gutter-xs rounded bg-light-surface-container-low text-light-on-surface border border-light-outline font-label text-label-sm hover:bg-light-surface-container cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>คืนค่ามาตรฐาน</span>
              </button>
            </div>
          </div>

          {bankNotice && (
            <div className="p-gutter-sm rounded bg-light-secondary-container border border-bronze-gold text-light-on-secondary-container font-label text-label-sm">
              {bankNotice}
            </div>
          )}

          {bankError && (
            <div className="p-gutter-sm rounded bg-light-error-container border border-light-error text-light-on-error-container font-body text-body-md">
              {bankError}
            </div>
          )}

          {showImportPanel && (
            <div className="p-gutter-lg rounded border border-bronze-gold bg-light-surface-container-low flex flex-col gap-gutter-lg">
              <div className="flex flex-col gap-1">
                <h3 className="font-headline text-title-md text-light-on-surface">
                  นำเข้าข้อสอบจาก Google Apps Script หรือ Google Sheets
                </h3>
                <p className="font-body text-body-md text-light-on-surface-variant">
                  ข้อสอบที่นำเข้าจะถูกบันทึกลงฐานข้อมูลกลางเพื่อให้ผู้เข้าสอบทุกคนใช้ชุดเดียวกันทันที
                </p>
              </div>

              <form onSubmit={handleSyncFromUrl} className="flex flex-col gap-gutter-xs">
                <label className="font-label text-label-sm text-light-on-surface">
                  ซิงค์จากลิงก์ Google Apps Script (JSON) หรือ Google Sheets (CSV)
                </label>
                <div className="flex flex-col sm:flex-row gap-gutter-sm">
                  <input
                    type="url"
                    value={syncUrl}
                    onChange={(e) => setSyncUrl(e.target.value)}
                    placeholder="https://script.google.com/macros/s/.../exec?api=questions"
                    className="flex-1 px-gutter-md py-gutter-xs rounded bg-light-surface-bright border border-light-outline text-body-md font-mono"
                  />
                  <button
                    type="submit"
                    disabled={isSyncing}
                    className="inline-flex items-center justify-center gap-1.5 px-gutter-md py-gutter-xs rounded bg-light-primary text-light-on-primary border border-bronze-gold font-label text-label-sm hover:bg-light-primary-container disabled:opacity-60 cursor-pointer whitespace-nowrap"
                  >
                    <Link2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{isSyncing ? 'กำลังดึงข้อมูล...' : 'ดึงข้อสอบจากลิงก์'}</span>
                  </button>
                </div>
              </form>

              <div className="pt-gutter-md border-t border-light-outline-variant flex flex-col gap-gutter-xs">
                <label className="font-label text-label-sm text-light-on-surface">
                  หรือวางข้อมูลจาก Google Sheets / ตารางผู้ดูแล / JSON
                </label>
                <textarea
                  rows={5}
                  value={bulkText}
                  onChange={(e) => setBulkText(e.target.value)}
                  placeholder={'รูปแบบต่อแถว: คำถาม [Tab] ต.1 [Tab] ต.2 [Tab] ต.3 [Tab] ต.4 [Tab] เฉลย (1-4)\nหรือวางข้อมูล JSON จาก Apps Script โดยตรง'}
                  className="w-full px-gutter-md py-gutter-sm rounded bg-light-surface-bright border border-light-outline text-body-md font-mono"
                />
                <div className="flex flex-wrap items-center gap-gutter-sm pt-1">
                  <button
                    type="button"
                    disabled={isSavingBank}
                    onClick={() => void handleBulkImport()}
                    className="inline-flex items-center gap-1.5 px-gutter-lg py-gutter-xs rounded bg-light-primary text-light-on-primary border border-bronze-gold font-label text-label-sm disabled:opacity-60 cursor-pointer"
                  >
                    <Upload className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{isSavingBank ? 'กำลังบันทึก...' : 'นำเข้าแทนคลังข้อสอบเดิม'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowImportPanel(false);
                      setBankError('');
                    }}
                    className="px-gutter-md py-gutter-xs rounded bg-light-surface text-light-on-surface border border-light-outline font-label text-label-sm cursor-pointer"
                  >
                    ปิด
                  </button>
                </div>
              </div>
            </div>
          )}

          {editingId !== null && (
            <form
              onSubmit={handleSaveQuestion}
              className="p-gutter-lg rounded border border-bronze-gold bg-light-surface-container-low flex flex-col gap-gutter-md"
            >
              <h3 className="font-headline text-title-md text-light-on-surface">
                {editingId === -1 ? 'เพิ่มคำถามใหม่' : 'แก้ไขคำถาม'}
              </h3>

              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm text-light-on-surface">หมวดหมู่</span>
                <select
                  value={draftCategory}
                  onChange={(e) => setDraftCategory(e.target.value as QuestionCategory)}
                  className="max-w-xs px-gutter-md py-gutter-xs rounded bg-light-surface-bright border border-light-outline text-body-md"
                >
                  <option value="structure">โครงสร้างสำนักหลวง</option>
                  <option value="banner">ระบบกองธงและวุฒิ</option>
                  <option value="ethics">จรรยาบรรณขุนนาง</option>
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm text-light-on-surface">ข้อความคำถาม</span>
                <textarea
                  rows={2}
                  maxLength={500}
                  value={draftPrompt}
                  onChange={(e) => setDraftPrompt(e.target.value)}
                  className="w-full px-gutter-md py-gutter-xs rounded bg-light-surface-bright border border-light-outline text-body-md"
                  placeholder="ระบุคำถาม"
                />
              </label>

              <div className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-sm text-light-on-surface">
                  ตัวเลือก (เลือกปุ่มด้านซ้ายเพื่อกำหนดคำตอบที่ถูก)
                </span>
                {draftChoices.map((choice, cIdx) => (
                  <div key={cIdx} className="flex items-center gap-gutter-sm">
                    <input
                      type="radio"
                      name="draft-correct"
                      checked={draftCorrect === cIdx}
                      onChange={() => setDraftCorrect(cIdx)}
                      aria-label={`กำหนดตัวเลือก ${THAI_CHOICE_LABELS[cIdx] ?? cIdx + 1} เป็นคำตอบที่ถูก`}
                      className="w-4 h-4 accent-[#062014] cursor-pointer"
                    />
                    <span className="font-label text-label-sm w-5 shrink-0">
                      {THAI_CHOICE_LABELS[cIdx] ?? cIdx + 1}.
                    </span>
                    <input
                      type="text"
                      maxLength={250}
                      value={choice}
                      onChange={(e) => {
                        const copy = [...draftChoices];
                        copy[cIdx] = e.target.value;
                        setDraftChoices(copy);
                      }}
                      placeholder={`ตัวเลือกที่ ${cIdx + 1}`}
                      className="flex-1 px-gutter-sm py-1.5 rounded bg-light-surface-bright border border-light-outline text-body-md"
                    />
                    {draftChoices.length > 2 && (
                      <button
                        type="button"
                        onClick={() => {
                          const next = draftChoices.filter((_, idx) => idx !== cIdx);
                          setDraftChoices(next);
                          if (draftCorrect >= next.length) setDraftCorrect(0);
                        }}
                        className="p-1 text-light-on-surface-variant hover:text-light-error cursor-pointer"
                        aria-label="ลบตัวเลือก"
                      >
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                ))}
                {draftChoices.length < 5 && (
                  <button
                    type="button"
                    onClick={() => setDraftChoices([...draftChoices, ''])}
                    className="self-start text-label-sm font-label text-light-secondary hover:text-light-primary underline underline-offset-2 mt-1 cursor-pointer"
                  >
                    + เพิ่มตัวเลือก (สูงสุด 5 ข้อ)
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-gutter-sm pt-gutter-xs">
                <button
                  type="submit"
                  disabled={isSavingBank}
                  className="inline-flex items-center gap-1.5 px-gutter-lg py-gutter-xs rounded bg-light-primary text-light-on-primary border border-bronze-gold font-label text-label-sm disabled:opacity-60 cursor-pointer"
                >
                  <Save className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{isSavingBank ? 'กำลังบันทึก...' : 'บันทึกคำถาม'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setEditingId(null)}
                  className="px-gutter-md py-gutter-xs rounded bg-light-surface text-light-on-surface border border-light-outline font-label text-label-sm cursor-pointer"
                >
                  ยกเลิก
                </button>
              </div>
            </form>
          )}

          <div className="flex flex-col gap-gutter-sm">
            {questions.map((q, idx) => (
              <article
                key={q.id}
                className="p-gutter-md rounded border border-light-outline-variant bg-light-surface-container-low flex flex-col sm:flex-row sm:items-start justify-between gap-gutter-md"
              >
                <div className="flex flex-col gap-1 flex-1">
                  <span className="font-label text-label-sm text-light-secondary">
                    ข้อ {idx + 1} · {CATEGORY_LABELS[q.category].label}
                  </span>
                  <p className="font-title text-title-md text-light-on-surface">{q.prompt}</p>
                  <p className="font-body text-body-md text-success">
                    เฉลย: {THAI_CHOICE_LABELS[q.correctIndex] ?? q.correctIndex + 1}.{' '}
                    {q.choices[q.correctIndex]}
                  </p>
                </div>

                <div className="flex items-center gap-gutter-xs shrink-0">
                  <button
                    type="button"
                    onClick={() => startEditQuestion(q)}
                    className="px-gutter-md py-1 rounded border border-light-outline bg-light-surface text-light-on-surface font-label text-label-sm hover:border-bronze-gold cursor-pointer"
                  >
                    แก้ไข
                  </button>
                  <button
                    type="button"
                    disabled={isSavingBank}
                    onClick={() => void handleDeleteQuestion(q.id)}
                    aria-label={`ลบข้อที่ ${idx + 1}`}
                    className="p-1.5 rounded border border-transparent text-light-on-surface-variant hover:text-light-error hover:bg-light-error-container/50 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      {/* ===================================================================== */}
      {/* TAB 4: OWNER-ONLY ADMIN SECURITY CODE, MEMBER PICKER & REGISTRATIONS  */}
      {/* ===================================================================== */}
      {isOwner && activeTab === 'admins' && (
        <section className="flex flex-col gap-gutter-lg">
          <div className="p-gutter-md rounded bg-light-secondary-container border border-bronze-gold flex items-start gap-gutter-sm text-light-on-secondary-container">
            <ShieldAlert className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="flex flex-col gap-0.5">
              <span className="font-title text-title-md">
                ส่วนสงวนเฉพาะยศเจ้าของระบบ ({OWNER_EMAIL})
              </span>
              <span className="font-body text-body-md">
                บัญชี Discord อื่นทุกบัญชีที่เชื่อมต่อเข้ามาจะเป็นสมาชิกเท่านั้น เจ้าของสามารถเลือกแต่งตั้งสมาชิกที่ล็อกอินแล้วเป็นผู้ดูแล และกำหนดรหัสยืนยันลับที่มีเฉพาะเจ้าของและผู้ดูแลเท่านั้นที่ทราบ
              </span>
            </div>
          </div>

          {/* SECTION A: OWNER-DEFINED ADMIN VERIFICATION CODE */}
          <form
            onSubmit={handleSaveVerificationCode}
            className="p-gutter-lg rounded border border-bronze-gold bg-light-surface-container-low flex flex-col gap-gutter-md"
            noValidate
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-xs">
              <div className="flex items-center gap-gutter-xs">
                <KeyRound className="w-5 h-5 text-light-secondary shrink-0" aria-hidden="true" />
                <h2 className="font-headline text-title-md text-light-on-surface">
                  รหัสยืนยันผู้ดูแลระบบ (กำหนดโดยเจ้าของเท่านั้น)
                </h2>
              </div>
              <span
                className={`font-label text-label-sm font-semibold ${
                  adminSecurityConfig?.configured ? 'text-success' : 'text-light-tertiary'
                }`}
              >
                {adminSecurityConfig?.configured
                  ? `ตั้งค่าแล้ว (รุ่นที่ ${adminSecurityConfig.version} · อัปเดต ${adminSecurityConfig.updatedAtMs ? formatThaiDate(adminSecurityConfig.updatedAtMs) : ''})`
                  : 'ยังไม่ได้ตั้งค่ารหัสยืนยัน'}
              </span>
            </div>

            <p className="font-body text-body-md text-light-on-surface-variant">
              รหัสยืนยันนี้จะถูกเข้ารหัสแบบ scrypt และตรวจสอบฝั่งเซิร์ฟเวอร์เท่านั้น สมาชิกทั่วไปไม่สามารถอ่านได้ ผู้ดูแลที่ได้รับเลือกทุกคนต้องกรอกรหัสนี้ให้ถูกต้องจึงจะเข้าแผงผู้ดูแลได้ (หากเปลี่ยนรหัสใหม่ ผู้ดูแลจะต้องยืนยันด้วยรหัสใหม่ในรอบถัดไป)
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm">
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm text-light-on-surface">
                  {adminSecurityConfig?.configured ? 'รหัสยืนยันผู้ดูแลใหม่' : 'ตั้งรหัสยืนยันผู้ดูแล'}
                </span>
                <div className="relative flex items-center">
                  <input
                    type={showNewAdminCode ? 'text' : 'password'}
                    value={newAdminCode}
                    onChange={(e) => {
                      setNewAdminCode(e.target.value);
                      setCodeError('');
                    }}
                    placeholder="อย่างน้อย 4 ตัวอักษร"
                    autoComplete="new-password"
                    maxLength={64}
                    className="w-full pr-10 px-gutter-md py-gutter-xs rounded bg-light-surface-bright text-light-on-surface border border-light-outline font-body text-body-md focus:outline-none focus:border-light-primary"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewAdminCode((prev) => !prev)}
                    aria-label={showNewAdminCode ? 'ซ่อนรหัสยืนยัน' : 'แสดงรหัสยืนยัน'}
                    className="absolute right-2 p-1 text-light-on-surface-variant hover:text-light-on-surface cursor-pointer"
                  >
                    {showNewAdminCode ? (
                      <EyeOff className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      <Eye className="w-4 h-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm text-light-on-surface">
                  ยืนยันรหัสอีกครั้ง
                </span>
                <input
                  type={showNewAdminCode ? 'text' : 'password'}
                  value={confirmAdminCode}
                  onChange={(e) => {
                    setConfirmAdminCode(e.target.value);
                    setCodeError('');
                  }}
                  placeholder="กรอกรหัสยืนยันให้ตรงกัน"
                  autoComplete="new-password"
                  maxLength={64}
                  className="w-full px-gutter-md py-gutter-xs rounded bg-light-surface-bright text-light-on-surface border border-light-outline font-body text-body-md focus:outline-none focus:border-light-primary"
                />
              </label>
            </div>

            {codeError && (
              <p className="font-label text-label-sm text-light-error">{codeError}</p>
            )}
            {codeMessage && (
              <p className="font-label text-label-sm text-success">{codeMessage}</p>
            )}

            <div className="flex flex-wrap items-center gap-gutter-sm">
              <button
                type="submit"
                disabled={codeSaving}
                className="inline-flex items-center gap-1.5 px-gutter-lg py-gutter-xs rounded bg-light-primary text-light-on-primary border border-bronze-gold font-label text-label-sm hover:bg-light-primary-container disabled:opacity-60 cursor-pointer"
              >
                <Save className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>
                  {codeSaving
                    ? 'กำลังบันทึก...'
                    : adminSecurityConfig?.configured
                      ? 'เปลี่ยนรหัสยืนยันผู้ดูแล'
                      : 'บันทึกรหัสยืนยันผู้ดูแล'}
                </span>
              </button>
            </div>
          </form>

          {/* SECTION B: SELECT LOGGED-IN MEMBERS TO APPOINT AS ADMIN */}
          <div className="flex flex-col gap-gutter-sm">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-sm">
              <div className="flex items-center gap-gutter-xs">
                <UserPlus className="w-5 h-5 text-light-primary shrink-0" aria-hidden="true" />
                <h2 className="font-headline text-title-md text-light-on-surface">
                  เลือกสมาชิกที่ล็อกอินแล้วเพื่อแต่งตั้งเป็นผู้ดูแลระบบ ({selectableMembers.length})
                </h2>
              </div>

              <div className="relative w-full sm:w-72">
                <Search
                  className="w-4 h-4 text-light-on-surface-variant absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={memberPickSearch}
                  onChange={(e) => setMemberPickSearch(e.target.value)}
                  placeholder="ค้นหาชื่อหรืออีเมลสมาชิก"
                  className="w-full pl-9 pr-gutter-md py-gutter-xs rounded bg-light-surface-bright text-light-on-surface border border-light-outline font-body text-body-md focus:outline-none focus:border-light-primary"
                />
              </div>
            </div>

            {selectableMembers.length === 0 ? (
              <div className="p-gutter-lg rounded border border-light-outline-variant bg-light-surface-container-low text-center">
                <p className="font-title text-title-md text-light-on-surface">
                  ยังไม่มีสมาชิกที่ล็อกอินเข้ามาในระบบ
                </p>
                <p className="font-body text-body-md text-light-on-surface-variant mt-1">
                  เมื่อมีผู้ใช้ล็อกอินด้วยบัญชี Discord เข้ามา รายชื่อจะปรากฏที่นี่โดยอัตโนมัติในฐานะสมาชิก เพื่อให้เจ้าของเลือกแต่งตั้งเป็นผู้ดูแลได้
                </p>
              </div>
            ) : (
              <div className="flex flex-col gap-gutter-xs">
                {selectableMembers.map((member) => {
                  const isAppointed = approvedAdminUidSet.has(member.uid);
                  const isBusy = actionBusyUid === member.uid;
                  return (
                    <article
                      key={member.uid}
                      className="p-gutter-md rounded border border-light-outline-variant bg-light-surface-container-low flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-sm"
                    >
                      <div className="flex items-center gap-gutter-sm">
                        {member.discordAvatarUrl && (
                          <img
                            src={member.discordAvatarUrl}
                            alt=""
                            className="w-9 h-9 rounded-full border border-bronze-gold object-cover shrink-0"
                          />
                        )}
                        <div className="flex flex-col gap-0.5">
                          <div className="flex flex-wrap items-center gap-gutter-xs">
                            <span className="font-headline text-title-md text-light-on-surface">
                              {member.characterName}
                            </span>
                            {member.discordUsername && (
                              <span className="font-mono text-label-sm text-light-secondary">
                                @{member.discordUsername}
                              </span>
                            )}
                            <span
                              className={`font-label text-label-sm font-semibold ${
                                isAppointed ? 'text-success' : 'text-light-on-surface-variant'
                              }`}
                            >
                              · {isAppointed ? 'ผู้ดูแลระบบ (ได้รับเลือกแล้ว)' : 'สมาชิกทั่วไป'}
                            </span>
                          </div>
                          <p className="font-body text-body-md text-light-on-surface-variant">
                            Discord ID: <span className="font-mono text-light-on-surface">{member.discordId || member.uid}</span>
                            {member.email ? (
                              <>
                                {' '}· อีเมล: <span className="text-light-on-surface">{member.email}</span>
                              </>
                            ) : null}{' '}
                            · เข้าระบบเมื่อ {formatThaiDate(member.registeredAtMs)}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-gutter-xs shrink-0">
                        {isAppointed ? (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={async () => {
                              setActionBusyUid(member.uid);
                              setAdminStatusMsg('');
                              try {
                                await onRevokeMember(member.uid);
                                setAdminStatusMsg(`ถอดถอนสิทธิ์ผู้ดูแลของ ${member.characterName} กลับเป็นสมาชิกแล้ว`);
                              } finally {
                                setActionBusyUid(null);
                              }
                            }}
                            className="inline-flex items-center gap-1 px-gutter-md py-1.5 rounded bg-light-tertiary text-light-on-tertiary border border-light-tertiary font-label text-label-sm hover:opacity-90 disabled:opacity-60 cursor-pointer whitespace-nowrap"
                          >
                            <XCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                            <span>ถอดถอนเป็นผู้ดูแล</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={async () => {
                              setActionBusyUid(member.uid);
                              setAdminStatusMsg('');
                              try {
                                await onAppointMember(member);
                                setAdminStatusMsg(
                                  `แต่งตั้ง ${member.characterName} (${member.email}) เป็นผู้ดูแลระบบเรียบร้อยแล้ว — ผู้ดูแลต้องกรอกรหัสยืนยันก่อนเข้าแผงผู้ดูแล`
                                );
                              } finally {
                                setActionBusyUid(null);
                              }
                            }}
                            className="inline-flex items-center gap-1 px-gutter-md py-1.5 rounded bg-light-primary text-light-on-primary border border-bronze-gold font-label text-label-sm hover:bg-light-primary-container disabled:opacity-60 cursor-pointer whitespace-nowrap"
                          >
                            <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                            <span>เลือกเป็นผู้ดูแลระบบ</span>
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>

          {/* SECTION C: ADMIN REGISTRATION HISTORY & REQUESTS */}
          <div className="flex flex-col gap-gutter-sm pt-gutter-md border-t border-light-outline-variant">
            <h2 className="font-headline text-title-md text-light-on-surface">
              ทะเบียนประวัติการแต่งตั้งและคำขอสิทธิ์ผู้ดูแล ({adminRegistrations.length})
            </h2>

            {adminRegistrations.length === 0 ? (
              <div className="p-gutter-lg rounded border border-light-outline-variant bg-light-surface-container-low text-center">
                <p className="font-body text-body-md text-light-on-surface-variant">
                  ยังไม่มีรายการคำขอหรือการแต่งตั้งผู้ดูแลระบบ
                </p>
              </div>
            ) : (
              <div className="flex flex-col gap-gutter-sm">
                {adminRegistrations.map((reg) => {
                  const isBusy = actionBusyUid === reg.uid;
                  return (
                    <article
                      key={reg.uid}
                      className="p-gutter-md rounded border border-light-outline-variant bg-light-surface-container-low flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-md"
                    >
                      <div className="flex flex-col gap-1">
                        <div className="flex flex-wrap items-center gap-gutter-sm">
                          <span className="font-headline text-title-md text-light-on-surface">
                            {reg.displayName}
                          </span>
                          <span className="font-label text-label-sm text-light-on-surface-variant">
                            · {reg.positionTitle}
                          </span>
                          <span
                            className={`font-label text-label-sm font-semibold ${
                              reg.status === 'approved'
                                ? 'text-success'
                                : reg.status === 'revoked'
                                  ? 'text-light-tertiary'
                                  : 'text-light-secondary'
                            }`}
                          >
                            ·{' '}
                            {reg.status === 'approved'
                              ? 'อนุมัติเป็นผู้ดูแลแล้ว'
                              : reg.status === 'revoked'
                                ? 'ถูกถอดถอนสิทธิ์'
                                : 'รออนุมัติ'}
                          </span>
                        </div>
                        <p className="font-body text-body-md text-light-on-surface-variant">
                          อีเมล: <span className="text-light-on-surface">{reg.email}</span> · ลงทะเบียนเมื่อ{' '}
                          {formatThaiDate(reg.registeredAtMs)}
                        </p>
                        {reg.note && (
                          <p className="font-body text-body-md text-light-on-surface-variant">
                            หมายเหตุ: {reg.note}
                          </p>
                        )}
                        {reg.reviewedBy && reg.reviewedAtMs && (
                          <p className="font-label text-label-sm text-light-on-surface-variant">
                            พิจารณาล่าสุดโดย {reg.reviewedBy} · {formatThaiDate(reg.reviewedAtMs)}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-gutter-xs shrink-0">
                        {reg.status !== 'approved' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={async () => {
                              setActionBusyUid(reg.uid);
                              setAdminStatusMsg('');
                              try {
                                await onApproveAdmin(reg);
                                setAdminStatusMsg(`อนุมัติสิทธิ์ผู้ดูแลให้ ${reg.displayName} แล้ว`);
                              } finally {
                                setActionBusyUid(null);
                              }
                            }}
                            className="inline-flex items-center gap-1 px-gutter-md py-1.5 rounded bg-light-primary text-light-on-primary border border-bronze-gold font-label text-label-sm hover:bg-light-primary-container disabled:opacity-60 cursor-pointer whitespace-nowrap"
                          >
                            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                            <span>อนุมัติเป็นผู้ดูแล</span>
                          </button>
                        )}
                        {reg.status !== 'revoked' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={async () => {
                              setActionBusyUid(reg.uid);
                              setAdminStatusMsg('');
                              try {
                                await onRevokeAdmin(reg);
                                setAdminStatusMsg(`ถอดถอนสิทธิ์ผู้ดูแลของ ${reg.displayName} แล้ว`);
                              } finally {
                                setActionBusyUid(null);
                              }
                            }}
                            className="inline-flex items-center gap-1 px-gutter-md py-1.5 rounded bg-light-tertiary text-light-on-tertiary border border-light-tertiary font-label text-label-sm hover:opacity-90 disabled:opacity-60 cursor-pointer whitespace-nowrap"
                          >
                            <XCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                            <span>ถอดถอนสิทธิ์</span>
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
};
