import type { Kind } from '../shared/types.ts';

export type Lang = 'en' | 'ar';

const loc = (lang: Lang) => (lang === 'ar' ? 'ar-IQ-u-nu-latn' : 'en-GB');
const offset = (iso: string, today: string) => Math.round((Date.parse(iso) - Date.parse(today)) / 86_400_000);
const REL = {
  en: { 0: 'Today', 1: 'Tomorrow', [-1]: 'Yesterday' },
  ar: { 0: 'اليوم', 1: 'غداً', [-1]: 'أمس' },
} as Record<Lang, Record<number, string>>;

/** { name: "Today" | "Tomorrow" | "Sat", weekday: "Sat", date: "28 Nov" } */
export function dayParts(iso: string, today: string, lang: Lang = 'en') {
  const d = new Date(iso + 'T12:00:00Z');
  const weekday = d.toLocaleDateString(loc(lang), { weekday: lang === 'ar' ? 'long' : 'short', timeZone: 'UTC' });
  return {
    name: REL[lang][offset(iso, today)] ?? weekday,
    weekday,
    date: d.toLocaleDateString(loc(lang), { day: 'numeric', month: 'short', timeZone: 'UTC' }),
  };
}

/** "Today, Friday 27 Nov" */
export function dayLong(iso: string, today: string, lang: Lang = 'en') {
  const d = new Date(iso + 'T12:00:00Z');
  const full = d.toLocaleDateString(loc(lang), { weekday: 'long', day: 'numeric', month: 'short', year: offset(iso, today) < -150 ? 'numeric' : undefined, timeZone: 'UTC' }).replace(',', '');
  const rel = REL[lang][offset(iso, today)];
  return rel ? `${rel}${lang === 'ar' ? '، ' : ', '}${full}` : full;
}

export const ago = (ms: number | undefined, lang: Lang = 'en', now = Date.now()) => {
  const ar = lang === 'ar';
  if (!ms) return ar ? 'لم يتم بعد' : 'not yet';
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 60) return ar ? `قبل ${s} ث` : `${s} s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return ar ? `قبل ${m} د` : `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return ar ? `قبل ${h} س` : `${h} h ago`;
  return ar ? `قبل ${Math.round(h / 24)} يوم` : `${Math.round(h / 24)} days ago`;
};

export const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;
export const signed = (n: number) => (n > 0 ? `+${n}` : `${n}`);
export const nowLocal = () => new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 16);
export const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);
export const cx = (...xs: (string | false | null | undefined)[]) => xs.filter(Boolean).join(' ');
export const fmt = (n: number) => Math.round(n).toLocaleString('en-US');
export const isAtraf = (k: Kind) => k === 'atraf1' || k === 'atraf2';
