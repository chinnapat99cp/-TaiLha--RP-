import { CATEGORY_LABELS, CategorySummary, ExamAttempt, QuestionCategory } from '../types';

export function getPassThreshold(totalQuestions: number): number {
  if (totalQuestions === 15) return 11;
  return Math.ceil(totalQuestions * (11 / 15));
}

export function computeCategoryBreakdown(attempt: ExamAttempt): CategorySummary[] {
  const order: QuestionCategory[] = ['structure', 'banner', 'ethics'];
  const grouped: Record<QuestionCategory, { correct: number; total: number; indices: number[] }> = {
    structure: { correct: 0, total: 0, indices: [] },
    banner: { correct: 0, total: 0, indices: [] },
    ethics: { correct: 0, total: 0, indices: [] },
  };

  attempt.questionsSnapshot.forEach((q, idx) => {
    const bucket = grouped[q.category] || grouped.structure;
    bucket.total += 1;
    bucket.indices.push(idx + 1);
    if (attempt.answers[idx] === q.correctIndex) {
      bucket.correct += 1;
    }
  });

  return order
    .filter((key) => grouped[key].total > 0)
    .map((key) => {
      const bucket = grouped[key];
      const isContiguous =
        bucket.indices.length > 0 &&
        bucket.indices.every((v, i) => i === 0 || v === bucket.indices[i - 1] + 1);
      const rangeLabel =
        isContiguous && bucket.indices.length > 1
          ? `ข้อ ${bucket.indices[0]}–${bucket.indices[bucket.indices.length - 1]}`
          : bucket.indices.length === 1
            ? `ข้อ ${bucket.indices[0]}`
            : `${bucket.total} ข้อ`;

      return {
        key,
        label: CATEGORY_LABELS[key].label,
        rangeLabel,
        correct: bucket.correct,
        total: bucket.total,
      };
    });
}

export function formatThaiDate(input: string | number): string {
  try {
    return new Intl.DateTimeFormat('th-TH', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(input));
  } catch {
    return String(input);
  }
}

export function formatDurationMmSs(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function formatDurationThai(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  if (m === 0) return `${s} วินาที`;
  return `${m} นาที ${s} วินาที`;
}

export function exportAttemptsCsv(attempts: ExamAttempt[]): void {
  const header = [
    'เลขที่ประกาศ',
    'ชื่อผู้เข้าสอบ',
    'อีเมล',
    'คะแนน',
    'จำนวนข้อ',
    'ร้อยละ',
    'เวลาที่ใช้ (วินาที)',
    'ผลการสอบ',
    'วันที่ส่ง',
  ];
  const rows = attempts.map((a) => {
    const pct = a.totalQuestions > 0 ? ((a.score / a.totalQuestions) * 100).toFixed(1) : '0.0';
    return [
      a.decreeNumber,
      a.candidateName,
      a.email,
      String(a.score),
      String(a.totalQuestions),
      `${pct}%`,
      String(a.durationSeconds),
      a.passed ? 'สอบผ่าน' : 'ไม่ผ่านเกณฑ์',
      formatThaiDate(a.submittedAtMs || a.submittedAt),
    ].map((cell) => `"${String(cell).replace(/"/g, '""')}"`);
  });

  const csvContent = `\uFEFF${[header.join(','), ...rows.map((r) => r.join(','))].join('\n')}`;
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', 'imperial-academy-results.csv');
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
