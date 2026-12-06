/**
 * Search everything the desk has seen: a tour by its ID, NKERP reference, group, leader or office; a zair by name or ITS;
 * a flight; a date; a hotel, driver or voucher. Every word typed must match. Each tour comes back with its whole stay,
 * past and ahead, so one search answers "where were they, and what is next".
 */
import type { CarBooking, Kind, Leg, Person } from './types.ts';

/** Lower case, no Arabic diacritics or tatweel, alef / yaa / taa marbuta forms folded, one space. */
export function fold(s: string) {
  return s.normalize('NFKD').toLowerCase()
    .replace(/[̀-ًͯ-ٰٟـ]/g, '')
    .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ').trim();
}

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const pad = (n: number) => String(n).padStart(2, '0');

/**
 * A date typed in the search box → YYYY-MM-DD, or null. "2026-12-06", "6/12", "06/12/2026", "6-12", "6 dec", "dec 6".
 * Day first, as the desk writes it. A year left out is the one nearest `today`.
 */
export function parseDate(q: string, today: string): string | null {
  const s = q.trim().toLowerCase();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return valid(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?$/);
  if (m) return withYear(+m[1], +m[2], m[3], today);
  m = s.match(/^(\d{1,2})\s*([a-z]{3,})\.?(?:\s+(\d{4}))?$/) ?? null;
  if (m && MONTHS[m[2].slice(0, 3)]) return withYear(+m[1], MONTHS[m[2].slice(0, 3)], m[3], today);
  m = s.match(/^([a-z]{3,})\.?\s*(\d{1,2})(?:,?\s+(\d{4}))?$/);
  if (m && MONTHS[m[1].slice(0, 3)]) return withYear(+m[2], MONTHS[m[1].slice(0, 3)], m[3], today);
  return null;
}

function withYear(d: number, mo: number, y: string | undefined, today: string) {
  if (y) return valid(y.length === 2 ? 2000 + Number(y) : Number(y), mo, d);
  const ty = Number(today.slice(0, 4));
  const options = [ty - 1, ty, ty + 1].map((yy) => valid(yy, mo, d)).filter(Boolean) as string[];
  const dist = (x: string) => Math.abs(Date.parse(x) - Date.parse(today));
  return options.sort((a, b) => dist(a) - dist(b))[0] ?? null;
}

function valid(y: number, m: number, d: number) {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const s = `${y}-${pad(m)}-${pad(d)}`;
  return new Date(`${s}T12:00:00Z`).toISOString().slice(0, 10) === s ? s : null;
}

export interface Move {
  legKey: string;
  waveKey?: string;
  kind: Kind;
  date: string;
  time: string;
  place: string;
  flight?: string;
  pax: number;
  vehicles: string[];      // "Bus 1 · Ali"
  past: boolean;
}

export interface TourHit {
  tourId: number;
  short: string;
  ref: string;
  group: string;
  leader: string;
  office: string;
  pax: number;
  hotel?: string;
  moves: Move[];
  people: Pick<Person, 'name' | 'its'>[];   // the zaereen whose name or ITS matched
  exact: boolean;
}

export interface SearchResult { q: string; date?: string; tours: TourHit[]; cars: CarBooking[]; more: number }

/** What the server indexes for one tour. */
export interface TourDoc {
  tourId: number;
  short: string;
  ref: string;
  group: string;
  leader: string;
  office: string;
  pax: number;
  hotel?: string;          // hotel name
  people: Pick<Person, 'name' | 'its'>[];
  legs: Leg[];
  extra: string;           // drivers, vouchers, vehicles on its pick-ups
}

export function searchTours(q: string, docs: TourDoc[], cars: CarBooking[], today: string, nowLocal: string,
  movesOf: (legs: Leg[]) => Move[], limit = 40): SearchResult {
  const words = fold(q).split(' ').filter(Boolean);
  if (!words.length) return { q, tours: [], cars: [], more: 0 };
  // a whole query that is a date ("6/12", "6 dec") means "everything moving that day"
  const date = parseDate(q, today);
  const textWords = date ? [] : words.map((w) => ({ w, d: parseDate(w, today) }));
  const exact = words.length === 1 && /^\d+$/.test(words[0]) ? words[0].replace(/^0+/, '') : null;
  const hits: TourHit[] = [];
  for (const d of docs) {
    let people: Pick<Person, 'name' | 'its'>[] = [];
    let ok: boolean;
    if (date) ok = d.legs.some((l) => l.date === date);
    else {
      const base = fold([d.short, d.tourId, d.ref, d.group, d.leader, d.office, d.hotel, d.extra,
        ...d.legs.map((l) => `${l.flight ?? ''} ${(l.flight ?? '').replace(/\s+/g, '')} ${l.place}`)].filter(Boolean).join(' | '));
      const dates = new Set(d.legs.map((l) => l.date));
      ok = textWords.every(({ w, d: day }) => base.includes(w) || (day !== null && dates.has(day))
        || d.people.some((p) => p.its === w || fold(p.name).includes(w)));
      if (ok) {
        const personWords = textWords.filter(({ w, d: day }) => !base.includes(w) && !(day && dates.has(day)));
        if (personWords.length) people = d.people.filter((p) => personWords.every(({ w }) => p.its === w || fold(p.name).includes(w)));
        else if (words.length === 1 && /^\d{5,}$/.test(words[0])) people = d.people.filter((p) => p.its === words[0]);
      }
    }
    if (!ok) continue;
    const moves = movesOf(d.legs).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
    hits.push({
      tourId: d.tourId, short: d.short, ref: d.ref, group: d.group, leader: d.leader, office: d.office, pax: d.pax, hotel: d.hotel,
      moves: moves.map((m) => ({ ...m, past: `${m.date}T${m.time}` < nowLocal })), people: people.slice(0, 12),
      exact: exact !== null && (d.short.replace(/^0+/, '') === exact || String(d.tourId) === exact),
    });
  }
  const next = (h: TourHit) => h.moves.find((m) => !m.past) ?? h.moves[h.moves.length - 1];
  hits.sort((a, b) => Number(b.exact) - Number(a.exact) || b.people.length - a.people.length
    || (next(a) && next(b) ? (next(a).date + next(a).time).localeCompare(next(b).date + next(b).time) : 0)
    || a.short.localeCompare(b.short, 'en', { numeric: true }));
  const carHits = cars.filter((c) => {
    if (date) return c.date === date;
    const hay = fold([c.passenger, c.phone, c.from, c.to, c.car, c.driver, c.driverPhone, c.staff, c.tour, c.notes, c.voucher, c.date].filter(Boolean).join(' | '));
    return words.every((w) => hay.includes(w));
  }).sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time)).slice(0, 20);
  return { q, date: date ?? undefined, tours: hits.slice(0, limit), cars: carHits, more: Math.max(0, hits.length - limit) };
}
