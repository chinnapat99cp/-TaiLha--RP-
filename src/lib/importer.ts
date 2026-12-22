import { ExamQuestion, QuestionCategory } from '../types';

export const DEFAULT_GAS_EXEC_URL =
  'https://script.google.com/macros/s/AKfycbwwpJ-YwWESxaCUJIRfv16dAJNFzCm69pQjNb8lQOzo4iD0lsjvYEo7CMoR4QNAdhBp/exec';

const ALLOWED_SYNC_HOSTS = new Set([
  'script.google.com',
  'script.googleusercontent.com',
  'docs.google.com',
]);

const THAI_ANSWER_MAP: Record<string, number> = {
  ก: 0,
  ข: 1,
  ค: 2,
  ง: 3,
  จ: 4,
  a: 0,
  b: 1,
  c: 2,
  d: 3,
  e: 4,
};

function parseAnswerIndex(raw: unknown, choiceCount: number, zeroBasedHint = false): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    if (zeroBasedHint && raw >= 0 && raw < choiceCount) return raw;
    if (raw >= 1 && raw <= choiceCount) return raw - 1;
    if (raw >= 0 && raw < choiceCount) return raw;
    return null;
  }
  const str = String(raw ?? '').trim().toLowerCase();
  if (!str) return null;

  if (str in THAI_ANSWER_MAP) {
    const idx = THAI_ANSWER_MAP[str];
    return idx < choiceCount ? idx : null;
  }

  const num = Number(str);
  if (Number.isInteger(num)) {
    if (zeroBasedHint && num >= 0 && num < choiceCount) return num;
    if (num >= 1 && num <= choiceCount) return num - 1;
    if (num >= 0 && num < choiceCount) return num;
  }
  return null;
}

function assignCategory(index: number, total: number, explicit?: unknown): QuestionCategory {
  if (explicit === 'structure' || explicit === 'banner' || explicit === 'ethics') {
    return explicit;
  }
  if (total <= 3) return 'structure';
  const ratio = index / total;
  if (ratio < 1 / 3) return 'structure';
  if (ratio < 2 / 3) return 'banner';
  return 'ethics';
}

export function parseQuestionsFromJson(payload: unknown): ExamQuestion[] {
  let list: unknown[] | null = null;

  if (Array.isArray(payload)) {
    list = payload;
  } else if (payload && typeof payload === 'object') {
    const obj = payload as Record<string, unknown>;
    if (Array.isArray(obj.questions)) list = obj.questions;
    else if (Array.isArray(obj.data)) list = obj.data;
    else if (Array.isArray(obj.items)) list = obj.items;
  }

  if (!list) {
    throw new Error('ไม่พบรายการข้อสอบในข้อมูล JSON (ต้องเป็นอาเรย์หรือฟิลด์ questions)');
  }

  const parsed: ExamQuestion[] = [];
  list.forEach((raw, idx) => {
    if (!raw || typeof raw !== 'object') return;
    const item = raw as Record<string, unknown>;

    const prompt = String(item.q ?? item.prompt ?? item.question ?? '').trim();
    if (!prompt) return;

    let choices: string[] = [];
    if (Array.isArray(item.c)) {
      choices = item.c.map((v) => String(v ?? '').trim()).filter(Boolean);
    } else if (Array.isArray(item.choices)) {
      choices = item.choices.map((v) => String(v ?? '').trim()).filter(Boolean);
    } else if (Array.isArray(item.opts)) {
      choices = item.opts
        .map((o) =>
          typeof o === 'object' && o !== null
            ? String((o as Record<string, unknown>).t ?? '').trim()
            : String(o ?? '').trim()
        )
        .filter(Boolean);
    } else {
      choices = [item.c1, item.c2, item.c3, item.c4, item.c5]
        .map((v) => String(v ?? '').trim())
        .filter(Boolean);
    }

    if (choices.length < 2) return;

    const hasZeroBased = item.correctIndex !== undefined;
    const rawAns = item.correctIndex ?? item.a ?? item.answer ?? item.correct;
    const answerIdx = parseAnswerIndex(rawAns, choices.length, hasZeroBased);
    if (answerIdx === null) return;

    parsed.push({
      id: typeof item.id === 'number' && Number.isFinite(item.id) ? item.id : idx + 1,
      prompt,
      choices,
      correctIndex: answerIdx,
      category: assignCategory(idx, list.length, item.category),
    });
  });

  if (parsed.length === 0) {
    throw new Error('ไม่พบข้อสอบที่มีคำถาม ตัวเลือก และเฉลยครบถ้วนในข้อมูล JSON');
  }

  return parsed.map((q, idx) => ({ ...q, id: idx + 1 }));
}

function splitCsvLine(line: string, delimiter: string): string[] {
  if (delimiter === '\t') {
    return line.split('\t').map((cell) => cell.trim());
  }
  const result: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

export function parseQuestionsFromTable(text: string): ExamQuestion[] {
  const trimmed = text.trim();
  if (!trimmed) {
    throw new Error('กรุณาวางข้อมูลข้อสอบก่อนนำเข้า');
  }

  // If user pasted JSON directly into the box, parse as JSON automatically
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    return parseQuestionsFromJson(JSON.parse(trimmed));
  }

  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const delimiter = lines[0].includes('\t') ? '\t' : ',';
  const rows = lines.map((line) => splitCsvLine(line, delimiter));

  const parsed: ExamQuestion[] = [];

  rows.forEach((cols) => {
    if (cols.length < 4) return;

    // Skip header rows
    const firstLower = cols[0].toLowerCase();
    const secondLower = (cols[1] ?? '').toLowerCase();
    if (
      firstLower === 'คำถาม' ||
      firstLower === 'ลำดับ' ||
      firstLower === 'question' ||
      firstLower === 'id' ||
      secondLower === 'คำถาม' ||
      secondLower === 'question'
    ) {
      return;
    }

    // Detect if col 0 is an index number (copied from Admin table: ลำดับ | คำถาม | ต.1 | ต.2 | ต.3 | ต.4 | เฉลย ...)
    const offset = /^\d+$/.test(cols[0]) && cols.length >= 7 ? 1 : 0;
    const prompt = cols[offset]?.trim();
    if (!prompt) return;

    // Support 4-choice format (prompt, c1..c4, answer) or 5-choice format (prompt, c1..c5, answer)
    const remaining = cols.slice(offset + 1);
    let choices: string[] = [];
    let answerIdx: number | null = null;

    // Try 4 choices first (exact format of the Google Apps Script: ต.1, ต.2, ต.3, ต.4, เฉลย)
    if (remaining.length >= 5) {
      const candidateChoices4 = remaining.slice(0, 4).filter(Boolean);
      const ans4 = parseAnswerIndex(remaining[4], candidateChoices4.length, false);
      if (candidateChoices4.length >= 2 && ans4 !== null) {
        choices = candidateChoices4;
        answerIdx = ans4;
      }
    }

    // Fallback to 5 choices (prompt, c1..c5, answer)
    if (answerIdx === null && remaining.length >= 6) {
      const candidateChoices5 = remaining.slice(0, 5).filter(Boolean);
      const ans5 = parseAnswerIndex(remaining[5], candidateChoices5.length, false);
      if (candidateChoices5.length >= 2 && ans5 !== null) {
        choices = candidateChoices5;
        answerIdx = ans5;
      }
    }

    // Generic fallback: last column is answer, middle columns are choices
    if (answerIdx === null && remaining.length >= 3) {
      const genericChoices = remaining.slice(0, -1).filter(Boolean);
      const ansGeneric = parseAnswerIndex(remaining[remaining.length - 1], genericChoices.length, false);
      if (genericChoices.length >= 2 && ansGeneric !== null) {
        choices = genericChoices;
        answerIdx = ansGeneric;
      }
    }

    if (choices.length >= 2 && answerIdx !== null) {
      parsed.push({
        id: parsed.length + 1,
        prompt,
        choices,
        correctIndex: answerIdx,
        category: 'structure',
      });
    }
  });

  if (parsed.length === 0) {
    throw new Error(
      'ไม่สามารถแยกข้อสอบได้ กรุณาตรวจสอบรูปแบบ: คำถาม [Tab หรือ ,] ตัวเลือก 1, ตัวเลือก 2, ตัวเลือก 3, ตัวเลือก 4, เฉลย (1-4)'
    );
  }

  return parsed.map((q, idx) => ({
    ...q,
    id: idx + 1,
    category: assignCategory(idx, parsed.length),
  }));
}

export function validateSyncUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('รูปแบบ URL ไม่ถูกต้อง');
  }

  if (parsed.protocol !== 'https:') {
    throw new Error('รองรับเฉพาะลิงก์ HTTPS เท่านั้น');
  }

  if (!ALLOWED_SYNC_HOSTS.has(parsed.hostname)) {
    throw new Error('อนุญาตเฉพาะลิงก์จาก script.google.com หรือ docs.google.com เท่านั้น');
  }

  return parsed;
}

export async function fetchQuestionsFromExternalUrl(rawUrl: string): Promise<ExamQuestion[]> {
  const url = validateSyncUrl(rawUrl);

  const response = await fetch(url.toString(), {
    method: 'GET',
    redirect: 'follow',
  });

  if (!response.ok) {
    throw new Error(`ไม่สามารถดึงข้อมูลได้ (HTTP ${response.status})`);
  }

  const text = await response.text();
  const trimmed = text.trim();

  if (trimmed.startsWith('<!doctype html') || trimmed.startsWith('<html') || trimmed.startsWith('<!DOCTYPE html')) {
    throw new Error(
      'ลิงก์นี้ส่งกลับมาเป็นหน้าเว็บ HTML ของ Google Apps Script (ซ่อนเฉลยไว้ฝั่งเซิร์ฟเวอร์) กรุณาเพิ่มช่องทางส่งออก JSON ใน doGet(e) หรือวางข้อมูลจาก Google Sheets ในช่องด้านล่าง'
    );
  }

  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    return parseQuestionsFromJson(JSON.parse(trimmed));
  }

  return parseQuestionsFromTable(trimmed);
}
