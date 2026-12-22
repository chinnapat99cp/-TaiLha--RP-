import React, { useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  History,
  Lock,
  Printer,
  RotateCcw,
  XCircle,
} from 'lucide-react';
import { formatRemainingCooldown, getCooldownStatus } from '../lib/apiClient';
import {
  computeCategoryBreakdown,
  formatDurationThai,
  formatThaiDate,
  getPassThreshold,
} from '../lib/storage';
import { CandidateProfile, ExamAttempt, THAI_CHOICE_LABELS } from '../types';
import { AcademyEmblem, AcademySeal } from './AcademyArtwork';

interface ResultViewProps {
  attempt: ExamAttempt;
  candidateProfile?: CandidateProfile | null;
  isSamplePreview?: boolean;
  onRetry: () => void;
  onBackToAdmin?: () => void;
}

export const ResultView: React.FC<ResultViewProps> = ({
  attempt,
  candidateProfile = null,
  isSamplePreview = false,
  onRetry,
  onBackToAdmin,
}) => {
  const [showBreakdown, setShowBreakdown] = useState(false);
  const [showReview, setShowReview] = useState(false);

  const threshold = getPassThreshold(attempt.totalQuestions);
  const percentage =
    attempt.totalQuestions > 0
      ? ((attempt.score / attempt.totalQuestions) * 100).toFixed(1)
      : '0.0';
  const categories = computeCategoryBreakdown(attempt);
  const cooldown = !isSamplePreview ? getCooldownStatus(candidateProfile) : null;

  return (
    <div className="flex flex-col gap-gutter-xl">
      {/* Header: Emblem Banner + Decree Heading + Official Seal Stamp */}
      <section className="flex flex-col md:flex-row items-center justify-between gap-gutter-lg pb-gutter-lg border-b border-light-outline-variant">
        <div className="flex flex-col sm:flex-row items-center gap-gutter-lg text-center sm:text-left">
          <div className="p-gutter-xs rounded bg-jade-field border border-bronze-gold shrink-0 overflow-hidden">
            <AcademyEmblem className="w-28 md:w-32" />
          </div>
          <div className="flex flex-col gap-gutter-xs">
            <span className="font-label text-label-sm text-light-secondary tabular-nums">
              ประกาศผลสอบสำนักศึกษาหลวง · เลขที่ {attempt.decreeNumber}
              {isSamplePreview ? ' · ตัวอย่างประกาศ' : ''}
            </span>
            <h1 className="font-display text-display-lg-mobile md:text-display-lg text-light-on-surface text-balance">
              {attempt.passed ? 'สอบผ่านเกณฑ์ขุนนางขั้น 9' : 'ยังไม่ผ่านเกณฑ์การสอบ'}
            </h1>
            <p className="font-body text-body-lg text-light-on-surface-variant text-pretty">
              ผู้เข้าสอบ: {attempt.candidateName} ({attempt.discordUsername ? `@${attempt.discordUsername}` : attempt.email}) · {formatThaiDate(attempt.submittedAtMs || attempt.submittedAt)}
            </p>
            <p className="font-label text-label-sm text-light-on-surface-variant tabular-nums">
              เวลาที่ใช้ทำข้อสอบ: {formatDurationThai(attempt.durationSeconds)}
              {attempt.timedOut ? ' · หมดเวลา 5 นาที (ส่งกระดาษคำตอบอัตโนมัติ)' : ''}
            </p>
          </div>
        </div>

        {/* Official Academy Circular Seal + Rotated Stamp */}
        <div className="flex flex-col items-center gap-gutter-sm shrink-0">
          <div
            className={`px-gutter-lg py-gutter-sm rounded border-2 flex flex-col items-center justify-center bg-light-surface ${
              attempt.passed
                ? 'seal-stamp-pass border-success text-success'
                : 'seal-stamp-fail border-light-tertiary text-light-tertiary'
            }`}
          >
            <span className="font-headline text-headline-md whitespace-nowrap">
              {attempt.passed ? 'สอบผ่าน' : 'ไม่ผ่านเกณฑ์'}
            </span>
            <span className="font-label text-label-sm whitespace-nowrap">
              ตราสำนักศึกษาหลวง
            </span>
          </div>
          <div className="flex items-center gap-gutter-xs text-light-on-surface-variant">
            <AcademySeal sizeClass="w-6 h-6" />
            <span className="font-label text-label-sm">
              {attempt.passed ? 'ประทับตรารับรองแล้ว' : 'บันทึกผลการสอบแล้ว'}
            </span>
          </div>
        </div>
      </section>

      {/* Score & Promotion Summary Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-gutter-md">
        <div className="p-gutter-md rounded bg-light-surface-container-low border border-light-outline-variant flex flex-col gap-gutter-xs">
          <span className="font-label text-label-sm text-light-on-surface-variant">
            คะแนนสอบที่ทำได้
          </span>
          <span
            className={`font-mono text-display-lg-mobile md:text-display-lg tabular-nums ${
              attempt.passed ? 'text-light-primary' : 'text-light-tertiary'
            }`}
          >
            {attempt.score} / {attempt.totalQuestions}
          </span>
          <span
            className={`font-label text-label-sm tabular-nums ${
              attempt.passed ? 'text-success' : 'text-light-tertiary'
            }`}
          >
            คิดเป็นร้อยละ {percentage}
          </span>
        </div>

        <div className="p-gutter-md rounded bg-light-surface-container-low border border-light-outline-variant flex flex-col gap-gutter-xs">
          <span className="font-label text-label-sm text-light-on-surface-variant">
            เกณฑ์ผ่านที่กำหนด
          </span>
          <span className="font-headline text-headline-lg text-light-on-surface tabular-nums">
            {threshold}+ คะแนน
          </span>
          <span className="font-label text-label-sm text-light-on-surface-variant tabular-nums">
            จากทั้งหมด {attempt.totalQuestions} ข้อ (เวลา 5 นาที)
          </span>
        </div>

        <div
          className={`p-gutter-md rounded border flex flex-col gap-gutter-xs ${
            attempt.passed
              ? 'bg-light-secondary-container border-bronze-gold text-light-on-secondary-container'
              : 'bg-light-error-container border-light-error text-light-on-error-container'
          }`}
        >
          <span className="font-label text-label-sm">ผลการแต่งตั้ง</span>
          <span className="font-headline text-headline-md">
            {attempt.passed ? 'ขุนนางขั้น 9 (จิ่วผิ่น)' : 'รอสอบแก้ตัวรอบถัดไป'}
          </span>
          <span className="font-label text-label-sm tabular-nums">
            {attempt.passed
              ? 'มีสิทธิ์รับตราตั้งประจำตำแหน่ง'
              : `ต้องได้อีก ${Math.max(0, threshold - attempt.score)} คะแนนเพื่อผ่านเกณฑ์`}
          </span>
        </div>
      </section>

      {/* 7-Day Cooldown Notice */}
      {!isSamplePreview && cooldown && !cooldown.canTakeExam && cooldown.eligibleAtMs !== null && (
        <section className="p-gutter-md rounded bg-light-surface-container-low border border-light-outline-variant flex items-center gap-gutter-sm text-light-on-surface-variant">
          <Clock className="w-5 h-5 shrink-0 text-light-secondary" aria-hidden="true" />
          <p className="font-body text-body-md tabular-nums">
            บันทึกการส่งกระดาษคำตอบแล้ว · ท่านจะสามารถกลับมาสอบใหม่ได้ในวันที่{' '}
            <strong className="text-light-on-surface">{formatThaiDate(cooldown.eligibleAtMs)}</strong>{' '}
            (อีก {formatRemainingCooldown(cooldown.remainingMs)}) เว้นแต่ผู้ดูแลระบบจะปรับสิทธิ์ให้สอบก่อนกำหนด
          </p>
        </section>
      )}

      {/* Imperial Decree Plaque */}
      <section className="p-gutter-lg rounded bg-light-surface-container-low border border-bronze-gold flex flex-col sm:flex-row items-start sm:items-center gap-gutter-md">
        <AcademySeal sizeClass="w-14 h-14" borderClass="border-2 border-bronze-gold" />
        <div className="flex flex-col gap-gutter-xs">
          <h2 className="font-headline text-title-md text-light-on-surface">
            คำรับรองจากสำนักศึกษาหลวง
          </h2>
          <p className="font-body text-body-md text-light-on-surface-variant text-pretty">
            {attempt.passed
              ? 'ด้วยผู้เข้าสอบมีความรู้ความเข้าใจในระเบียบราชสำนัก จรรยาบรรณขุนนาง และหลักธรรมเนียมการปกครองครบถ้วนตามเกณฑ์ จึงเห็นสมควรประทับตราสำนักศึกษาหลวง เพื่อเลื่อนขั้นเป็นขุนนางขั้น 9 สืบไป'
              : 'ผลการประเมินในรอบนี้ยังไม่ถึงเกณฑ์ที่สำนักศึกษาหลวงกำหนด ขอให้ผู้เข้าสอบทบทวนโครงสร้างราชสำนัก ระบบกองธง และจรรยาบรรณขุนนาง แล้วกลับเข้าทดสอบใหม่เมื่อครบกำหนด 7 วัน หรือเมื่อได้รับอนุมัติจากผู้ดูแลระบบ'}
          </p>
        </div>
      </section>

      {/* Action Row */}
      <section className="no-print flex flex-wrap items-center justify-between gap-gutter-md pt-gutter-sm border-t border-light-outline-variant">
        <div className="flex flex-wrap items-center gap-gutter-sm">
          <button
            type="button"
            onClick={() => setShowBreakdown((prev) => !prev)}
            className="inline-flex items-center justify-center gap-gutter-sm px-gutter-md py-gutter-sm rounded bg-light-surface-container-low text-light-on-surface border border-light-outline font-label text-label-lg hover:bg-light-surface-container cursor-pointer whitespace-nowrap"
          >
            <ClipboardCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{showBreakdown ? 'ซ่อนคะแนนรายหมวด' : 'ดูคะแนนรายหมวด'}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowReview((prev) => !prev)}
            className="inline-flex items-center justify-center gap-gutter-sm px-gutter-md py-gutter-sm rounded bg-light-surface-container-low text-light-on-surface border border-light-outline font-label text-label-lg hover:bg-light-surface-container cursor-pointer whitespace-nowrap"
          >
            <History className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{showReview ? 'ซ่อนเฉลยคำตอบ' : 'ตรวจทานคำตอบและเฉลย'}</span>
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center justify-center gap-gutter-sm px-gutter-md py-gutter-sm rounded bg-light-surface-container-low text-light-on-surface border border-light-outline font-label text-label-lg hover:bg-light-surface-container cursor-pointer whitespace-nowrap"
          >
            <Printer className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>พิมพ์ใบประกาศ</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-gutter-sm">
          {onBackToAdmin && (
            <button
              type="button"
              onClick={onBackToAdmin}
              className="inline-flex items-center justify-center gap-gutter-xs px-gutter-md py-gutter-sm rounded bg-light-surface text-light-on-surface border border-bronze-gold font-label text-label-lg hover:bg-light-surface-container cursor-pointer whitespace-nowrap"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>กลับแผงผู้ดูแล</span>
            </button>
          )}

          <button
            type="button"
            onClick={onRetry}
            className="inline-flex items-center justify-center gap-gutter-sm px-gutter-xl py-gutter-sm rounded bg-light-primary text-light-on-primary border border-bronze-gold font-label text-label-lg hover:bg-light-primary-container cursor-pointer whitespace-nowrap"
          >
            {cooldown && !cooldown.canTakeExam ? (
              <Lock className="w-4 h-4 shrink-0" aria-hidden="true" />
            ) : (
              <RotateCcw className="w-4 h-4 shrink-0" aria-hidden="true" />
            )}
            <span>{cooldown && !cooldown.canTakeExam ? 'กลับหน้าห้องสอบ' : 'ทำแบบทดสอบใหม่อีกครั้ง'}</span>
          </button>
        </div>
      </section>

      {/* Toggleable Category Score Breakdown */}
      {showBreakdown && (
        <section className="flex flex-col gap-gutter-sm pt-gutter-md border-t border-light-outline-variant">
          <h3 className="font-headline text-title-md text-light-on-surface tabular-nums">
            สรุปผลการตรวจกระดาษคำตอบ ({attempt.score} / {attempt.totalQuestions} ข้อ)
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-gutter-sm">
            {categories.map((cat) => {
              const strong = cat.correct / Math.max(1, cat.total) >= 0.7;
              return (
                <div
                  key={cat.key}
                  className="p-gutter-sm rounded border border-light-outline-variant bg-light-surface-container-low flex items-center justify-between gap-2"
                >
                  <span className="font-body text-body-md text-light-on-surface">
                    {cat.rangeLabel}: {cat.label}
                  </span>
                  <span
                    className={`font-mono text-label-sm font-semibold tabular-nums shrink-0 ${
                      strong ? 'text-success' : 'text-light-tertiary'
                    }`}
                  >
                    {cat.correct} / {cat.total}
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Expandable Full Answer Review */}
      {showReview && (
        <section className="flex flex-col gap-gutter-md pt-gutter-md border-t border-light-outline-variant">
          <h3 className="font-headline text-title-md text-light-on-surface">
            รายละเอียดคำตอบและเฉลย
          </h3>
          <div className="flex flex-col gap-gutter-sm">
            {attempt.questionsSnapshot.map((q, idx) => {
              const userAns = attempt.answers[idx];
              const isCorrect = userAns !== null && userAns === q.correctIndex;
              const userLabel =
                userAns !== null && q.choices[userAns]
                  ? `${THAI_CHOICE_LABELS[userAns] ?? userAns + 1}. ${q.choices[userAns]}`
                  : 'ไม่ได้ตอบ';
              const correctLabel = `${THAI_CHOICE_LABELS[q.correctIndex] ?? q.correctIndex + 1}. ${q.choices[q.correctIndex] ?? ''}`;

              return (
                <article
                  key={`${q.id}-${idx}`}
                  className="p-gutter-md rounded border border-light-outline-variant bg-light-surface-container-low flex flex-col gap-gutter-xs"
                >
                  <div className="flex items-start justify-between gap-gutter-sm">
                    <p className="font-title text-title-md text-light-on-surface">
                      ข้อ {idx + 1}. {q.prompt}
                    </p>
                    <span
                      className={`inline-flex items-center gap-1 font-label text-label-sm font-semibold shrink-0 whitespace-nowrap ${
                        isCorrect ? 'text-success' : 'text-light-error'
                      }`}
                    >
                      {isCorrect ? (
                        <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                      ) : (
                        <XCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                      )}
                      {isCorrect ? 'ถูกต้อง' : 'ผิด'}
                    </span>
                  </div>
                  <p className="font-body text-body-md text-light-on-surface-variant">
                    คำตอบของท่าน: {userLabel}
                  </p>
                  {!isCorrect && (
                    <p className="font-label text-label-lg text-light-primary">
                      เฉลย: {correctLabel}
                    </p>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
};
