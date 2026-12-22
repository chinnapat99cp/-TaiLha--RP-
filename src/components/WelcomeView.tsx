import React, { useEffect, useState } from 'react';
import { Award, Clock, FilePenLine, Lock, LogIn, ShieldCheck } from 'lucide-react';
import { formatRemainingCooldown, getCooldownStatus } from '../lib/apiClient';
import { formatDurationThai, formatThaiDate } from '../lib/storage';
import { CandidateProfile, ExamAttempt, SessionState } from '../types';
import { AcademyEmblem } from './AcademyArtwork';

interface WelcomeViewProps {
  session: SessionState | null;
  candidateProfile: CandidateProfile | null;
  candidateName: string;
  onCandidateNameChange: (name: string) => void;
  onStartExam: () => void;
  onGoToLogin: () => void;
  totalQuestions: number;
  passThreshold: number;
  myAttempts: ExamAttempt[];
  onViewAttempt: (attempt: ExamAttempt) => void;
  isStarting: boolean;
}

export const WelcomeView: React.FC<WelcomeViewProps> = ({
  session,
  candidateProfile,
  candidateName,
  onCandidateNameChange,
  onStartExam,
  onGoToLogin,
  totalQuestions,
  passThreshold,
  myAttempts,
  onViewAttempt,
  isStarting,
}) => {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => window.clearInterval(id);
  }, []);

  const cooldown = getCooldownStatus(candidateProfile, nowMs);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!session) {
      onGoToLogin();
      return;
    }
    if (!cooldown.canTakeExam) return;
    onStartExam();
  };

  return (
    <section className="flex flex-col gap-gutter-xl">
      <div className="grid grid-cols-1 md:grid-cols-12 gap-gutter-lg items-center">
        {/* Academy Banner Emblem */}
        <div className="md:col-span-4 flex flex-col items-center justify-center p-gutter-md rounded bg-jade-field border border-bronze-gold">
          <AcademyEmblem className="w-36 md:w-44" />
          <span className="font-label text-label-sm text-light-secondary-container mt-gutter-sm text-center">
            ตราประจำสำนักศึกษาหลวง
          </span>
        </div>

        {/* Title & Exam Rules */}
        <div className="md:col-span-8 flex flex-col gap-gutter-md">
          <div className="flex flex-col gap-gutter-xs border-b border-light-outline-variant pb-gutter-md">
            <span className="font-label text-label-sm text-light-secondary">
              สำนักศึกษาหลวง · ข้อสอบราชการ
            </span>
            <h1 className="font-display text-display-lg-mobile md:text-display-lg text-light-on-surface text-balance">
              แบบทดสอบเลื่อนขั้นขุนนางขั้น 9
            </h1>
            <p className="font-body text-body-lg text-light-on-surface-variant text-pretty">
              สำหรับเจ้าหน้าที่ผู้เข้าสอบประเมินความรู้และธรรมเนียมราชสำนัก เพื่อรับการแต่งตั้งขึ้นเป็นขุนนางขั้น 9
            </p>
          </div>

          {/* Rules Summary Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-gutter-sm">
            <div className="p-gutter-sm rounded bg-light-surface-container-low border border-light-outline-variant flex flex-col gap-1">
              <span className="font-label text-label-sm text-light-on-surface-variant">จำนวนข้อ</span>
              <span className="font-headline text-title-md text-light-on-surface tabular-nums">
                {totalQuestions} ข้อ
              </span>
            </div>
            <div className="p-gutter-sm rounded bg-light-surface-container-low border border-light-outline-variant flex flex-col gap-1">
              <span className="font-label text-label-sm text-light-on-surface-variant">เวลาทำข้อสอบ</span>
              <span className="font-headline text-title-md text-light-on-surface tabular-nums">
                5 นาที
              </span>
            </div>
            <div className="p-gutter-sm rounded bg-light-surface-container-low border border-light-outline-variant flex flex-col gap-1">
              <span className="font-label text-label-sm text-light-on-surface-variant">เว้นระยะสอบใหม่</span>
              <span className="font-headline text-title-md text-light-on-surface tabular-nums">
                7 วัน
              </span>
            </div>
            <div className="p-gutter-sm rounded bg-light-secondary-container border border-bronze-gold flex flex-col gap-1">
              <span className="font-label text-label-sm text-light-on-secondary-container">
                เกณฑ์สอบผ่าน
              </span>
              <span className="font-headline text-title-md text-light-on-secondary-container tabular-nums">
                {passThreshold}+ คะแนน
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Auth Gate or Candidate Entry & Cooldown Status */}
      {!session ? (
        <div className="pt-gutter-lg border-t border-light-outline-variant flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-md">
          <div className="flex flex-col gap-1">
            <h2 className="font-headline text-title-md text-light-on-surface">
              กรุณาเข้าสู่ระบบด้วยบัญชี Discord ก่อนเริ่มทำข้อสอบ
            </h2>
            <p className="font-body text-body-md text-light-on-surface-variant">
              ระบบจะซิงค์ชื่อผู้ใช้ บันทึกประวัติการสอบ ชื่อตัวละคร และสิทธิ์การสอบรอบถัดไปผูกไว้กับบัญชี Discord ของท่านโดยอัตโนมัติ
            </p>
          </div>
          <button
            type="button"
            onClick={onGoToLogin}
            className="inline-flex items-center justify-center gap-gutter-sm px-gutter-xl py-gutter-md rounded bg-light-primary text-light-on-primary border border-bronze-gold font-label text-label-lg hover:bg-light-primary-container cursor-pointer whitespace-nowrap shrink-0"
          >
            <LogIn className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>เข้าสู่ระบบด้วย Discord</span>
          </button>
        </div>
      ) : (
        <form
          onSubmit={handleSubmit}
          className="pt-gutter-lg border-t border-light-outline-variant flex flex-col gap-gutter-md"
        >
          {/* Cooldown Blocked Notice */}
          {!cooldown.canTakeExam && cooldown.eligibleAtMs !== null && (
            <div className="p-gutter-md rounded bg-light-error-container border border-light-error text-light-on-error-container flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-sm">
              <div className="flex items-start gap-gutter-sm">
                <Lock className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="flex flex-col gap-0.5">
                  <span className="font-title text-title-md">
                    ยังไม่ครบกำหนดเว้นระยะสอบใหม่ (7 วัน)
                  </span>
                  <span className="font-body text-body-md tabular-nums">
                    ท่านจะกลับมาสอบใหม่ได้ในวันที่ {formatThaiDate(cooldown.eligibleAtMs)} (เหลืออีก{' '}
                    {formatRemainingCooldown(cooldown.remainingMs)}) เว้นแต่ผู้ดูแลระบบจะปรับสิทธิ์ให้สอบก่อนกำหนด
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Early Unlock Notice */}
          {cooldown.canTakeExam && cooldown.isOverridden && (
            <div className="p-gutter-md rounded bg-light-secondary-container border border-bronze-gold text-light-on-secondary-container flex items-center gap-gutter-sm">
              <ShieldCheck className="w-5 h-5 shrink-0 text-success" aria-hidden="true" />
              <span className="font-body text-body-md">
                ผู้ดูแลระบบ ({cooldown.overrideBy || 'ฝ่ายคุมสอบ'}) อนุญาตให้ท่านเข้าสอบรอบใหม่ก่อนครบกำหนด 7 วันแล้ว
              </span>
            </div>
          )}

          <div className="flex flex-col md:flex-row md:items-end justify-between gap-gutter-lg">
            <label className="flex-1 flex flex-col gap-gutter-xs">
              <span className="font-label text-label-lg text-light-on-surface">
                นามผู้เข้าสอบ (ชื่อในเกม) · Discord @{session.discordUsername}
              </span>
              <input
                type="text"
                maxLength={80}
                value={candidateName}
                onChange={(e) => onCandidateNameChange(e.target.value)}
                placeholder="ระบุนามหรือชื่อตัวละครในเกมของท่าน"
                className="w-full px-gutter-md py-gutter-sm rounded bg-light-surface-bright text-light-on-surface border border-light-outline font-body text-body-md placeholder:text-light-on-surface-variant/70 focus:outline-none focus:border-light-primary focus:ring-1 focus:ring-light-primary"
              />
            </label>

            <button
              type="submit"
              disabled={!cooldown.canTakeExam || isStarting}
              className="inline-flex items-center justify-center gap-gutter-sm px-gutter-xl py-gutter-md rounded bg-light-primary text-light-on-primary border border-bronze-gold font-label text-label-lg hover:bg-light-primary-container focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bronze-gold disabled:opacity-45 disabled:cursor-not-allowed shrink-0 cursor-pointer whitespace-nowrap"
            >
              {cooldown.canTakeExam ? (
                <FilePenLine className="w-4 h-4 shrink-0" aria-hidden="true" />
              ) : (
                <Clock className="w-4 h-4 shrink-0" aria-hidden="true" />
              )}
              <span>
                {isStarting
                  ? 'กำลังเปิดกระดาษคำตอบ...'
                  : cooldown.canTakeExam
                    ? 'เริ่มทำข้อสอบ (จับเวลา 5 นาที)'
                    : 'รอครบกำหนด 7 วัน'}
              </span>
            </button>
          </div>

          {/* Candidate Personal Exam History */}
          {myAttempts.length > 0 && (
            <div className="pt-gutter-md border-t border-light-outline-variant/70 flex flex-col gap-gutter-sm">
              <h2 className="font-headline text-title-md text-light-on-surface">
                ประวัติการสอบของท่าน ({myAttempts.length} ครั้ง)
              </h2>
              <div className="flex flex-col gap-gutter-xs">
                {myAttempts.map((att) => (
                  <div
                    key={att.id}
                    className="p-gutter-sm px-gutter-md rounded border border-light-outline-variant bg-light-surface-container-low flex flex-wrap items-center justify-between gap-gutter-sm"
                  >
                    <div className="flex flex-wrap items-center gap-gutter-sm text-body-md tabular-nums">
                      <span className="font-mono text-label-sm text-light-secondary">
                        {att.decreeNumber}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-semibold text-light-on-surface">
                        {att.score}/{att.totalQuestions} คะแนน
                      </span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={`font-label text-label-sm font-semibold ${
                          att.passed ? 'text-success' : 'text-light-tertiary'
                        }`}
                      >
                        {att.passed ? 'สอบผ่าน' : 'ไม่ผ่านเกณฑ์'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="text-label-sm text-light-on-surface-variant">
                        ใช้เวลา {formatDurationThai(att.durationSeconds)} · {formatThaiDate(att.submittedAtMs)}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onViewAttempt(att)}
                      className="inline-flex items-center gap-1.5 font-label text-label-sm text-light-primary hover:text-light-secondary underline underline-offset-4 cursor-pointer whitespace-nowrap"
                    >
                      <Award className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>ดูใบประกาศ</span>
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </form>
      )}
    </section>
  );
};
