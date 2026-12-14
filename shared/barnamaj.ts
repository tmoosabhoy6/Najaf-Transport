/**
 * The departure barnamaj: one picture (and the same as text) telling every zaereen leaving on a day which flight, the
 * transport, when it leaves Najaf, and the groups on it, with the desk's notices (bag tags and the like) under it.
 * Built from the plan; the desk may reword the transport or time of a flight, hide one, and add notices.
 */
import { clock12, dayLabel, placeName, type Lang } from './messages.ts';
import { specOf, type LegSeats } from './plan.ts';
import type { BarnamajDay, BarnamajNotice, Leg, Settings, Wave } from './types.ts';

export const BW = {
  en: {
    title: 'Transport Barnamaj', city: 'Najaf al-Ashraf', departure: 'Departure', transport: 'Transport', time: 'Time', pax: 'pax',
    today: 'today', tonight: 'tonight', tomorrow: 'tomorrow', afterMidnight: 'tonight, after midnight', notice: 'Notice',
    foot: 'Faiz-e-Husaini · Najaf transport desk',
  },
  ar: {
    title: 'برنامج النقل', city: 'النجف الأشرف', departure: 'المغادرة', transport: 'النقل', time: 'الوقت', pax: 'زائر',
    today: 'اليوم', tonight: 'الليلة', tomorrow: 'غداً', afterMidnight: 'الليلة، بعد منتصف الليل', notice: 'تنبيه',
    foot: 'فيض حسيني · مكتب النقل في النجف',
  },
} as const;

export interface BarnamajGroup { name: string; pax: number }
export interface BarnamajCard {
  key: string;            // wave key | flight
  flight: string;         // "MS 628", or "" for a road departure
  place: string;          // "Najaf Airport"
  transport: string;      // what the picture says: the desk's words, else the plan's
  autoTransport: string;  // the plan's: "2 × Bus · Coaster"
  time: string;
  autoTime: string;       // "10:00 PM tonight"
  at: string;             // local ISO the vehicle leaves Najaf (for order)
  hide: boolean;
  groups: BarnamajGroup[];
  pax: number;
}

const addDay = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);

/** When the vehicle leaves Najaf, as a local ISO stamp: the pick-up clock falls on the flight's day, or the day before. */
export function pickupAt(flightAt: string, pickup: string | undefined): string {
  const at = flightAt.slice(0, 16);
  if (!pickup) return at;
  const day = at.slice(0, 10);
  return `${pickup > at.slice(11, 16) ? addDay(day, -1) : day}T${pickup}`;
}

/** "10:00 PM tonight", "1:00 AM tonight, after midnight", "9:30 AM tomorrow", "4:00 PM Wednesday 16 December" (said on `today`). */
export function timeLabel(at: string, today: string, lang: Lang): string {
  const t = BW[lang];
  const day = at.slice(0, 10), clock = at.slice(11, 16), h = Number(clock.slice(0, 2));
  const c = clock12(clock, lang);
  if (day === today) return `${c} ${h >= 18 ? t.tonight : t.today}`;
  if (day === addDay(today, 1)) return `${c} ${h < 5 ? t.afterMidnight : t.tomorrow}`;
  return `${c} · ${dayLabel(day, lang)}`;
}

/** "2 × Bus · Coaster": the vehicles that carry these legs. */
function vehiclesOf(w: Wave, legKeys: Set<string>, s: Settings, lang: Lang): string {
  const count = new Map<string, number>();
  for (const v of w.vehicles) if (v.loads.some((x) => legKeys.has(x.legKey))) count.set(v.type, (count.get(v.type) ?? 0) + 1);
  return [...count].map(([type, n]) => {
    const spec = specOf(s, type);
    const name = lang === 'ar' && spec.ar ? spec.ar : spec.name;
    return n > 1 ? `${n} × ${name}` : name;
  }).join(' · ');
}

export interface BarnamajInput {
  date: string;                       // the departure date (flights on this day)
  today: string;
  waves: Wave[];
  legs: Leg[];
  seatsByLeg: Record<string, LegSeats>;
  settings: Settings;
  day?: BarnamajDay;
  lang: Lang;
  /** The flight's local time (the airline's, when it moved) and the pick-up clock, per wave. */
  when: (w: Wave) => { flightAt: string; pickup?: string };
}

/** One card per departing flight, in the order the vehicles leave Najaf. Tours that travel on their own are left out. */
export function barnamajCards(p: BarnamajInput): BarnamajCard[] {
  const byKey = new Map(p.legs.map((l) => [l.key, l]));
  const out: BarnamajCard[] = [];
  for (const w of p.waves) {
    if (w.kind !== 'departure' || w.date !== p.date) continue;
    const { flightAt, pickup } = p.when(w);
    const at = pickupAt(flightAt, pickup);
    const autoTime = timeLabel(at, p.today, p.lang);
    const legs = w.legKeys.map((k) => byKey.get(k)).filter((l): l is Leg => Boolean(l));
    const flights = [...new Set(legs.map((l) => l.flight?.trim() || ''))];
    for (const flight of flights) {
      const mine = legs.filter((l) => (l.flight?.trim() || '') === flight);
      const groups = new Map<string, number>();
      for (const l of mine) {
        const n = p.seatsByLeg[l.key]?.seats ?? (l.transport ? l.pax : 0);
        if (n > 0) groups.set(l.group || l.short, (groups.get(l.group || l.short) ?? 0) + n);
      }
      if (!groups.size) continue;
      const key = `${w.key}|${flight}`;
      const edit = p.day?.cards?.[key] ?? {};
      const autoTransport = vehiclesOf(w, new Set(mine.map((l) => l.key)), p.settings, p.lang);
      out.push({
        key, flight, place: placeName(w.place, p.lang),
        transport: edit.transport?.trim() || autoTransport, autoTransport,
        time: edit.time?.trim() || autoTime, autoTime, at, hide: Boolean(edit.hide),
        groups: [...groups].map(([name, pax]) => ({ name, pax })),
        pax: [...groups.values()].reduce((a, b) => a + b, 0),
      });
    }
  }
  return out.sort((a, b) => a.at.localeCompare(b.at) || a.flight.localeCompare(b.flight));
}

/** The same barnamaj as a WhatsApp text, sent with the picture or on its own. */
export function barnamajText(date: string, cards: BarnamajCard[], notices: BarnamajNotice[], lang: Lang): string {
  const t = BW[lang];
  const out = [`*${t.title} · ${t.city}*`, `*${t.departure} · ${dayLabel(date, lang)}*`];
  for (const c of cards) {
    if (c.hide) continue;
    out.push('', `${c.flight ? '✈️' : '🚌'} *${c.flight || c.place}*${c.flight ? ` · ${c.place}` : ''}`);
    if (c.transport) out.push(`${t.transport}: ${c.transport}`);
    out.push(`${t.time}: *${c.time}*`);
    for (const g of c.groups) out.push(`• ${g.name}: ${g.pax} ${t.pax}`);
  }
  for (const n of notices) {
    if (!n.title.trim() && !n.text.trim()) continue;
    out.push('', `📌 *${n.title.trim() || t.notice}*`);
    if (n.text.trim()) out.push(n.text.trim());
    if (n.time?.trim()) out.push(`${t.time}: *${n.time.trim()}*`);
  }
  return out.join('\n');
}

/** What the Worker keeps of a day typed in the app: short strings, at most 80 flights and 6 notices. */
export function cleanBarnamajDay(v: unknown): BarnamajDay | null {
  if (!v || typeof v !== 'object') return null;
  const s = (x: unknown, n: number) => (typeof x === 'string' ? x.slice(0, n) : '');
  const src = v as BarnamajDay;
  const cards: NonNullable<BarnamajDay['cards']> = {};
  for (const [k, c] of Object.entries(src.cards ?? {}).slice(0, 80)) {
    if (!c || typeof c !== 'object') continue;
    const e = { transport: s(c.transport, 120).trim() || undefined, time: s(c.time, 80).trim() || undefined, hide: c.hide === true || undefined };
    if (e.transport || e.time || e.hide) cards[s(k, 200)] = JSON.parse(JSON.stringify(e));
  }
  const notices = (Array.isArray(src.notices) ? src.notices : []).slice(0, 6).map((n, i) => ({
    id: s(n?.id, 40) || `n${i}`, title: s(n?.title, 120), text: s(n?.text, 1000), ...(s(n?.time, 80) ? { time: s(n?.time, 80) } : {}),
  }));
  const day: BarnamajDay = {};
  if (Object.keys(cards).length) day.cards = cards;
  if (notices.length) day.notices = notices;
  return Object.keys(day).length ? day : null;
}
