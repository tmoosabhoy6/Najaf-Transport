/**
 * The zaereen's feedback form: six questions the desk sets (rating 1–5, yes / no, or a few words), opened from a QR code
 * without signing in. Answers are kept with each question as it was asked, so changing the questions later keeps old answers readable.
 */
import {
  DEFAULT_FEEDBACK, FEEDBACK_QUESTIONS, QUESTION_TYPES, type FeedbackAnswer, type FeedbackForm, type FeedbackQuestion, type FeedbackResponse,
} from './types.ts';

const txt = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** The form as the desk typed it, made safe: always six questions (a form kept with fewer gets the new ones from the defaults), each with text and a known type. */
export function cleanForm(f: Partial<FeedbackForm> | undefined): FeedbackForm {
  const qs: FeedbackQuestion[] = [];
  for (let i = 0; i < FEEDBACK_QUESTIONS; i++) {
    const q = (f?.questions ?? [])[i] as Partial<FeedbackQuestion> | undefined;
    const d = DEFAULT_FEEDBACK.questions[i];
    const text = txt(q?.text, 200);
    qs.push({
      id: `q${i + 1}`,
      text: text || d.text,
      ar: text ? txt(q?.ar, 200) || undefined : (txt(q?.ar, 200) || d.ar),
      type: QUESTION_TYPES.includes(q?.type as never) ? q!.type! : d.type,
    });
  }
  return {
    title: txt(f?.title, 80) || DEFAULT_FEEDBACK.title,
    titleAr: txt(f?.titleAr, 80) || undefined,
    open: f?.open !== false,
    questions: qs,
  };
}

/** A zair's answers, checked against the form. Null when nothing usable was answered. */
export function cleanAnswers(form: FeedbackForm, body: { answers?: unknown }): FeedbackAnswer[] | null {
  const given = body.answers && typeof body.answers === 'object' ? body.answers as Record<string, unknown> : {};
  const out: FeedbackAnswer[] = [];
  for (const q of form.questions) {
    const v = given[q.id];
    let value: number | boolean | string | null = null;
    if (q.type === 'rating') { const n = Number(v); if (Number.isInteger(n) && n >= 1 && n <= 5) value = n; }
    else if (q.type === 'yesno') { if (v === true || v === false) value = v; }
    else { const s = txt(v, 1000); if (s) value = s; }
    if (value !== null) out.push({ id: q.id, text: q.text, type: q.type, value });
  }
  return out.length ? out : null;
}

/** A tour number from the QR link (3556, or NKERP/TOUR/2026/3556), or nothing. */
export const tourOf = (v: unknown) => { const m = /(\d{2,7})\s*$/.exec(txt(v, 40)); return m ? m[1] : undefined; };

export interface QuestionSummary { id: string; text: string; type: FeedbackQuestion['type']; answered: number; average?: number; yes?: number; stars?: number[]; recent?: string[] }

/** Per question of the form as it is now: how many answered, the average rating, how many said yes, the latest comments. */
export function summarize(form: FeedbackForm, responses: FeedbackResponse[]): QuestionSummary[] {
  return form.questions.map((q) => {
    // an answer counts for the question in the same place with the same kind of answer (its words may have been improved since)
    const vals = responses.map((r) => r.answers.find((a) => a.id === q.id && a.type === q.type)?.value).filter((v) => v !== undefined);
    const s: QuestionSummary = { id: q.id, text: q.text, type: q.type, answered: vals.length };
    if (q.type === 'rating') {
      const ns = vals.map(Number);
      s.average = ns.length ? Math.round((ns.reduce((a, n) => a + n, 0) / ns.length) * 10) / 10 : undefined;
      s.stars = [1, 2, 3, 4, 5].map((k) => ns.filter((n) => n === k).length);
    }
    if (q.type === 'yesno') s.yes = vals.filter((v) => v === true).length;
    if (q.type === 'text') s.recent = vals.map(String).slice(0, 5);
    return s;
  });
}

const cell = (v: unknown) => { const s = String(v ?? ''); return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const when = (ms: number) => new Date(ms + 3 * 3600_000).toISOString().slice(0, 16).replace('T', ' ');
export const answerText = (a: FeedbackAnswer | undefined) => (!a ? '' : a.type === 'yesno' ? (a.value ? 'Yes' : 'No') : String(a.value));

/** Every response for Excel: one row each, one column per question of the form as it is now. */
export function feedbackCsv(form: FeedbackForm, responses: FeedbackResponse[]): string {
  const head = ['Time (Najaf)', 'Tour', 'Language', ...form.questions.map((q, i) => `${i + 1}. ${q.text}`)];
  const lines = responses.map((r) => [when(r.at), r.tour ?? '', r.lang === 'ar' ? 'Arabic' : 'English',
    ...form.questions.map((q) => answerText(r.answers.find((a) => a.id === q.id)))]);
  return '﻿' + [head, ...lines].map((l) => l.map(cell).join(',')).join('\r\n');
}
