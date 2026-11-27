import type { Kind } from '../shared/types.ts';

export const KIND_SHORT: Record<Kind, string> = {
  arrival: 'Arrivals', departure: 'Departures', toKarbala: 'To Karbala', fromKarbala: 'From Karbala', atraf1: 'Atraf 1', atraf2: 'Atraf 2',
};
export const KIND_VERB: Record<Kind, string> = {
  arrival: 'lands', departure: 'flies', toKarbala: 'leaves for Karbala', fromKarbala: 'comes from Karbala', atraf1: 'Hannanah, Kumail, Kufa', atraf2: 'Moulana Rushaid',
};

const offset = (iso: string, today: string) => Math.round((Date.parse(iso) - Date.parse(today)) / 86_400_000);

/** { name: "Today" | "Tomorrow" | "Sat", date: "28 Nov" } */
export function dayParts(iso: string, today: string) {
  const d = new Date(iso + 'T12:00:00Z');
  const diff = offset(iso, today);
  const weekday = d.toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' });
  return {
    name: diff === 0 ? 'Today' : diff === 1 ? 'Tomorrow' : diff === -1 ? 'Yesterday' : weekday,
    weekday,
    date: d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }),
  };
}

/** "Today, Friday 27 Nov" */
export function dayLong(iso: string, today: string) {
  const d = new Date(iso + 'T12:00:00Z');
  const diff = offset(iso, today);
  const full = d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' }).replace(',', '');
  return diff === 0 ? `Today, ${full}` : diff === 1 ? `Tomorrow, ${full}` : diff === -1 ? `Yesterday, ${full}` : full;
}

export const ago = (ms?: number, now = Date.now()) => {
  if (!ms) return 'not yet';
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 60) return `${s} s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  return `${Math.round(m / 60)} h ago`;
};

export const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;
export const signed = (n: number) => (n > 0 ? `+${n}` : `${n}`);
export const nowLocal = () => new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 16);
