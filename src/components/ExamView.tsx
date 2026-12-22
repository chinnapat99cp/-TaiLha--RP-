import React, { useEffect, useRef } from 'react';
import { ArrowLeft, ArrowRight, BadgeCheck, Clock, Info } from 'lucide-react';
import { formatDurationMmSs } from '../lib/storage';
import { CATEGORY_LABELS, ExamQuestion, THAI_CHOICE_LABELS } from '../types';
import { AcademySeal } from './AcademyArtwork';

interface ExamViewProps {
  candidateName: string;
  questions: ExamQuestion[];
  currentIndex: number;
  answers: (number | null)[];
  secondsRemaining: number;
  isSubmitting: boolean;
  incompleteNotice: string | null;
  onSelectIndex: (idx: number) => void;
  onSelectChoice: (questionIdx: number, choiceIdx: number) => void;
  onPrev: () => void;
  onNext: () => void;
  onSubmit: (timedOut?: boolean) => void;
}

export const ExamView: React.FC<ExamViewProps> = ({
  candidateName,
  questions,
  currentIndex,
  answers,
  secondsRemaining,
  isSubmitting,
  incompleteNotice,
  onSelectIndex,
  onSelectChoice,
  onPrev,
  onNext,
  onSubmit,
}) => {
  const question = questions[currentIndex];
  const answeredCount = answers.filter((a) => a !== null).length;
  const numStr = String(currentIndex + 1).padStart(2, '0');
  const totalStr = String(questions.length).padStart(2, '0');
  const isUrgent = secondsRemaining <= 60;
  const autoSubmittedRef = useRef(false);

  // Trigger automatic submission once timer hits 0
  useEffect(() => {
    if (secondsRemaining <= 0 && !isSubmitting && !autoSubmittedRef.current) {
      autoSubmittedRef.current = true;
      onSubmit(true);
    }
  }, [secondsRemaining, isSubmitting, onSubmit]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
        return;
      }
      if (e.key === 'ArrowLeft' && currentIndex > 0) {
        onPrev();
      } else if (e.key === 'ArrowRight' && currentIndex < questions.length - 1) {
        onNext();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [currentIndex, questions.length, onPrev, onNext]);

  if (!question) {
    return (
      <div className="py-gutter-xl text-center text-light-on-surface-variant">
        ไม่พบข้อสอบในระบบ
      </div>
    );
  }

  return (
    <section className="flex flex-col gap-gutter-lg">
      {/* Exam Header, 5-Minute Countdown Timer & Progress */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-md pb-gutter-md border-b border-light-outline-variant">
        <div className="flex items-center gap-gutter-md">
          <AcademySeal sizeClass="w-11 h-11" />
          <div className="flex flex-col">
            <span className="font-title text-title-md text-light-on-surface">
              ผู้เข้าสอบ: {candidateName}
            </span>
            <span className="font-label text-label-sm text-light-on-surface-variant tabular-nums">
              ตอบแล้ว {answeredCount} จาก {questions.length} ข้อ · {CATEGORY_LABELS[question.category].label}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-gutter-sm shrink-0">
          {/* 5-Minute Countdown Clock */}
          <div
            role="timer"
            aria-live="off"
            className={`inline-flex items-center gap-1.5 px-gutter-md py-gutter-xs rounded border font-mono text-mono-md tabular-nums whitespace-nowrap ${
              isUrgent
                ? 'bg-light-error-container text-light-on-error-container border-light-error'
                : 'bg-jade-field text-light-secondary-container border-bronze-gold'
            }`}
          >
            <Clock className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>
              {isUrgent ? 'ใกล้หมดเวลา ' : 'เวลาคงเหลือ '}
              {formatDurationMmSs(secondsRemaining)}
            </span>
          </div>

          <span className="px-gutter-md py-gutter-xs rounded bg-light-secondary-container text-light-on-secondary-container border border-bronze-gold font-mono text-mono-md tabular-nums whitespace-nowrap">
            ข้อ {numStr} / {totalStr}
          </span>
        </div>
      </div>

      {/* Question Quick Navigator */}
      <nav aria-label="ตัวนำทางข้อสอบ" className="flex flex-col gap-gutter-xs">
        <div className="grid grid-cols-5 sm:grid-cols-10 md:grid-cols-[repeat(15,minmax(0,1fr))] gap-gutter-xs">
          {questions.map((q, idx) => {
            const isCurrent = idx === currentIndex;
            const isAnswered = answers[idx] !== null;

            return (
              <button
                key={q.id}
                type="button"
                disabled={isSubmitting}
                onClick={() => onSelectIndex(idx)}
                aria-label={`ไปที่ข้อ ${idx + 1}${isAnswered ? ' (ตอบแล้ว)' : ''}`}
                aria-current={isCurrent ? 'step' : undefined}
                className={`h-9 rounded font-mono text-mono-md border tabular-nums focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-bronze-gold cursor-pointer ${
                  isCurrent
                    ? 'bg-light-primary text-light-on-primary border-bronze-gold'
                    : isAnswered
                      ? 'bg-light-secondary-container text-light-on-secondary-container border-bronze-gold'
                      : 'bg-light-surface-container-low text-light-on-surface-variant border-light-outline-variant hover:bg-light-surface-container'
                }`}
              >
                {idx + 1}
              </button>
            );
          })}
        </div>
      </nav>

      {/* Progress Bar */}
      <div className="w-full h-1.5 rounded-full bg-light-surface-container overflow-hidden">
        <div
          className="h-full bg-jade-field transition-all duration-200"
          style={{ width: `${questions.length > 0 ? (answeredCount / questions.length) * 100 : 0}%` }}
        />
      </div>

      {/* Question & Choices Area */}
      <div className="py-gutter-sm">
        <fieldset disabled={isSubmitting} className="flex flex-col gap-gutter-sm w-full">
          <legend className="font-headline text-headline-md text-light-on-surface mb-gutter-md text-pretty">
            ข้อ {currentIndex + 1}. {question.prompt}
          </legend>

          <div className="flex flex-col gap-gutter-sm">
            {question.choices.map((choiceText, cIdx) => {
              const checked = answers[currentIndex] === cIdx;
              const choiceLabel = THAI_CHOICE_LABELS[cIdx] ?? String(cIdx + 1);

              return (
                <label
                  key={cIdx}
                  className={`flex items-start sm:items-center gap-gutter-md p-gutter-md rounded border cursor-pointer ${
                    checked
                      ? 'bg-light-secondary-container border-light-primary'
                      : 'bg-light-surface-container-low border-light-outline-variant hover:bg-light-surface-container hover:border-bronze-gold'
                  }`}
                >
                  <input
                    type="radio"
                    name={`question-${question.id}`}
                    value={String(cIdx)}
                    checked={checked}
                    onChange={() => onSelectChoice(currentIndex, cIdx)}
                    className="mt-1 sm:mt-0 w-4 h-4 accent-[#062014] shrink-0 cursor-pointer"
                  />
                  <span className="font-body text-body-lg text-light-on-surface">
                    <span className="font-semibold mr-1.5">{choiceLabel}.</span>
                    {choiceText}
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>
      </div>

      {/* Inline Warning if submitting incomplete */}
      {incompleteNotice && (
        <div className="p-gutter-md rounded bg-light-error-container text-light-on-error-container border border-light-error flex items-center gap-gutter-sm">
          <Info className="w-5 h-5 shrink-0" aria-hidden="true" />
          <span className="font-body text-body-md">{incompleteNotice}</span>
        </div>
      )}

      {/* Exam Footer Controls */}
      <div className="pt-gutter-md border-t border-light-outline-variant flex flex-wrap items-center justify-between gap-gutter-md">
        <button
          type="button"
          onClick={onPrev}
          disabled={currentIndex === 0 || isSubmitting}
          className="inline-flex items-center justify-center gap-gutter-sm px-gutter-lg py-gutter-sm rounded bg-light-surface-container-low text-light-on-surface border border-light-outline font-label text-label-lg hover:bg-light-surface-container focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bronze-gold disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
        >
          <ArrowLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>ข้อก่อนหน้า</span>
        </button>

        <div className="flex flex-wrap items-center gap-gutter-sm">
          {currentIndex < questions.length - 1 && (
            <button
              type="button"
              disabled={isSubmitting}
              onClick={onNext}
              className="inline-flex items-center justify-center gap-gutter-sm px-gutter-lg py-gutter-sm rounded bg-light-primary text-light-on-primary border border-bronze-gold font-label text-label-lg hover:bg-light-primary-container focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bronze-gold cursor-pointer whitespace-nowrap"
            >
              <span>ข้อถัดไป</span>
              <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
            </button>
          )}

          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => onSubmit(false)}
            className="inline-flex items-center justify-center gap-gutter-sm px-gutter-lg py-gutter-sm rounded bg-light-tertiary text-light-on-tertiary border border-light-tertiary font-label text-label-lg hover:bg-light-primary hover:border-bronze-gold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bronze-gold disabled:opacity-60 cursor-pointer whitespace-nowrap"
          >
            <BadgeCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{isSubmitting ? 'กำลังส่งกระดาษคำตอบ...' : 'ส่งกระดาษคำตอบ'}</span>
          </button>
        </div>
      </div>
    </section>
  );
};
