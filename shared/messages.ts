/**
 * WhatsApp messages, in English or Arabic: one pick-up (route) for drivers and staff, the whole day, and a private car.
 * Built from the plan, so they always say what the board says.
 */
import { choiceOf, pickupTime, specOf } from './plan.ts';
import type { CarBooking, Edits, Kind, Leg, Settings, TourInfo, Wave } from './types.ts';

export type Lang = 'en' | 'ar';

const W = {
  en: {
    title: 'Najaf Transport', arrival: 'Arrival', departure: 'Departure', toKarbala: 'Najaf → Karbala', fromKarbala: 'Karbala → Najaf',
    atraf1: 'Atraf 1 (Hannanah, Kumail, Kufa)', atraf2: 'Atraf 2 (Moulana Rushaid)', pax: 'pax', seats: 'seats', seat: 'seat', flight: 'Flight',
    lands: 'Lands', flies: 'Flight', meet: 'Meet', leave: 'Leave Najaf', at: 'Time', tours: 'Tours', hotels: 'Hotels', vehicles: 'Vehicles',
    driver: 'Driver', noDriver: 'driver not set', vajba: 'Vajba', packets: 'packets', packet: 'packet', priv: 'private', notGoing: 'not going', luggage: 'luggage',
    none: 'Nothing moves on this day.', day: 'Day plan', city: 'City car', intercity: 'Intercity car', pick: 'Pick-up', drop: 'Drop',
    passenger: 'Passenger', tour: 'Tour', car: 'Car', staff: 'Musaid / staff', note: 'Note', place: 'Place', leader: 'leader',
    ready: 'Be ready at the hotel', readyAt: 'Be ready at', meetAt: 'Our team meets you after landing, at about', leaves: 'Leaves',
    yourVehicle: 'Your vehicle', yourVehicles: 'Your vehicles', zaereen: 'Zaereen', notTravelling: 'Not travelling', privately: 'Travelling privately', hotel: 'Hotel',
    vajbaGiven: 'A vajba packet is given in the vehicle.', luggageNote: 'Please keep your passports and tickets with you.',
    salaam: 'Salaam. Your transport:',
  },
  ar: {
    title: 'نقل النجف', arrival: 'وصول', departure: 'مغادرة', toKarbala: 'النجف ← كربلاء', fromKarbala: 'كربلاء ← النجف',
    atraf1: 'الأطراف 1 (الحنانة، كميل، الكوفة)', atraf2: 'الأطراف 2 (مولانا رشيد)', pax: 'زائر', seats: 'مقعد', seat: 'مقعد', flight: 'الرحلة',
    lands: 'الهبوط', flies: 'الرحلة', meet: 'الاستقبال', leave: 'الخروج من النجف', at: 'الوقت', tours: 'المجموعات', hotels: 'الفنادق', vehicles: 'المركبات',
    driver: 'السائق', noDriver: 'لم يُحدد السائق', vajba: 'الوجبات', packets: 'وجبة', packet: 'وجبة', priv: 'خاص', notGoing: 'لا يذهبون', luggage: 'حقائب',
    none: 'لا توجد تنقلات في هذا اليوم.', day: 'برنامج اليوم', city: 'سيارة داخل المدينة', intercity: 'سيارة بين المدن', pick: 'الاستلام', drop: 'التوصيل',
    passenger: 'الراكب', tour: 'الجولة', car: 'السيارة', staff: 'المساعد / الكادر', note: 'ملاحظة', place: 'المكان', leader: 'المسؤول',
    ready: 'كونوا جاهزين في الفندق', readyAt: 'كونوا جاهزين الساعة', meetAt: 'يستقبلكم فريقنا بعد الهبوط، حوالي الساعة', leaves: 'الانطلاق',
    yourVehicle: 'مركبتكم', yourVehicles: 'مركباتكم', zaereen: 'الزائرون', notTravelling: 'لا يسافرون', privately: 'يسافرون بشكل خاص', hotel: 'الفندق',
    vajbaGiven: 'تُعطى وجبة في المركبة.', luggageNote: 'يرجى الاحتفاظ بجوازات السفر والتذاكر معكم.',
    salaam: 'السلام عليكم. تفاصيل النقل:',
  },
} as const;

export const PLACE_AR: Record<string, string> = {
  'Baghdad Airport': 'مطار بغداد', 'Najaf Airport': 'مطار النجف', 'Basra Airport': 'مطار البصرة', Saffan: 'سفوان', Karbala: 'كربلاء',
  'Hannanah, Kumail, Kufa': 'الحنانة، كميل، الكوفة', 'Moulana Rushaid': 'مولانا رشيد',
};
export const placeName = (p: string, lang: Lang) => (lang === 'ar' ? PLACE_AR[p] ?? p : p);

export function dayLabel(d: string, lang: Lang) {
  return new Date(d + 'T12:00:00Z').toLocaleDateString(lang === 'ar' ? 'ar-IQ-u-nu-latn' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
}

/** "16:05" → "4:05 PM" / "4:05 م". */
export function clock12(time: string | undefined, lang: Lang = 'en') {
  if (!time || !/^\d\d:\d\d/.test(time)) return '';
  let h = Number(time.slice(0, 2));
  const pm = h >= 12;
  h %= 12; if (h === 0) h = 12;
  return `${h}:${time.slice(3, 5)} ${lang === 'ar' ? (pm ? 'م' : 'ص') : pm ? 'PM' : 'AM'}`;
}

export interface MessageContext {
  legs: Leg[];
  settings: Settings;
  hotels: Record<string, string>;   // tour short → hotel id
}

const nm = (x: { name: string; ar?: string } | undefined, lang: Lang) => (x ? (lang === 'ar' && x.ar ? x.ar : x.name) : '');

function waveLines(w: Wave, ctx: MessageContext, lang: Lang, full: boolean): string[] {
  const t = W[lang];
  const s = ctx.settings;
  const byKey = new Map(ctx.legs.map((l) => [l.key, l]));
  const legs = w.legKeys.map((k) => byKey.get(k)).filter(Boolean) as Leg[];
  const when = pickupTime(w, s);
  const head = `*${clock12(when ?? w.time, lang)}* · ${t[w.kind as Kind]}`;
  const where = [placeName(w.place, lang), w.flights.join(', ')].filter(Boolean).join(' · ');
  const out = [head];
  if (where) out.push(where);
  if (when && w.kind === 'arrival') out.push(`${t.lands} ${clock12(w.time, lang)} · ${t.meet} ${clock12(when, lang)}`);
  if (when && w.kind === 'departure') out.push(`${t.flies} ${clock12(w.time, lang)} · ${t.leave} ${clock12(when, lang)}`);
  const extra = [w.privatePax ? `${w.privatePax} ${t.priv}` : '', w.skipped ? `${w.skipped} ${t.notGoing}` : ''].filter(Boolean).join(', ');
  out.push(`${w.seats} ${t.pax}${extra ? ` (${extra})` : ''}`);
  if (full) {
    out.push(`${t.tours}:`);
    for (const l of legs) out.push(`  ${l.short} ${l.group}${l.leader ? ` · ${l.leader}` : ''} · ${l.pax}`);
    const hotels = new Map<string, number>();
    for (const l of legs) { const h = ctx.hotels[l.short]; if (h) hotels.set(h, (hotels.get(h) ?? 0) + l.pax); }
    if (hotels.size) out.push(`${t.hotels}: ${[...hotels].map(([id, n]) => `${nm(s.hotels.find((x) => x.id === id), lang) || id} (${n})`).join(' · ')}`);
  } else {
    const groups = [...new Set(legs.map((l) => l.group))].join('/');
    if (groups) out.push(groups);
  }
  for (const v of w.vehicles) {
    const spec = specOf(s, v.type);
    const name = `${nm(spec, lang)} ${v.n}`;
    const seats = v.allotted === 0 ? t.luggage : `${v.seated} ${v.seated === 1 ? t.seat : t.seats}`;
    const drv = v.driver ? `${t.driver} ${v.driver}${v.driverPhone ? ` (${v.driverPhone})` : ''}` : t.noDriver;
    out.push(`  🚌 ${name} · ${seats} · ${drv}`);
  }
  if (w.vajba) out.push(`${t.vajba}: ${w.vajba} ${w.vajba === 1 ? t.packet : t.packets}${kindOf(w.vajbaPacket, s, lang)}`);
  return out;
}

/** " (Water only)" when the desk has more than one kind of packet. */
function kindOf(id: string, s: Settings, lang: Lang) {
  const kinds = s.vajbaPackets ?? [];
  if (kinds.length < 2) return '';
  const k = kinds.find((x) => x.id === id);
  return k ? ` (${nm(k, lang)})` : '';
}

/** One pick-up: for its drivers, musaid and staff. */
export function waveMessage(w: Wave, ctx: MessageContext, lang: Lang): string {
  const t = W[lang];
  return [`*${t.title} · ${dayLabel(w.date, lang)}*`, '', ...waveLines(w, ctx, lang, true)].join('\n');
}

/** The whole day, every pick-up in time order. */
export function dayMessage(date: string, waves: Wave[], ctx: MessageContext, lang: Lang): string {
  const t = W[lang];
  const out = [`*${t.title} · ${t.day} · ${dayLabel(date, lang)}*`];
  const day = waves.filter((w) => w.date === date);
  if (!day.length) out.push('', t.none);
  for (const w of day) out.push('', ...waveLines(w, ctx, lang, false));
  const vajba = day.reduce((a, w) => a + w.vajba, 0);
  if (vajba) {
    const by = new Map<string, number>();
    for (const w of day) if (w.vajba) by.set(w.vajbaPacket, (by.get(w.vajbaPacket) ?? 0) + w.vajba);
    const split = by.size > 1 ? ` · ${[...by].map(([id, n]) => `${n}${kindOf(id, ctx.settings, lang)}`).join(', ')}` : '';
    out.push('', `${t.vajba}: ${vajba} ${vajba === 1 ? t.packet : t.packets}${split || (by.size ? kindOf([...by.keys()][0], ctx.settings, lang) : '')}`);
  }
  return out.join('\n');
}

/** The text shared with the driver and the person travelling. */
export function carMessage(c: CarBooking, lang: Lang = 'en', settings?: Pick<Settings, 'fleet'>) {
  const t = W[lang];
  const lines = [
    `*${t.title} · ${c.trip === 'Intercity' ? t.intercity : t.city}*`,
    `${dayLabel(c.date, lang)}, ${clock12(c.time, lang)}`,
    `${t.pick}: ${c.from}`,
    `${t.drop}: ${c.to}`,
    `${t.passenger}: ${c.passenger}${c.pax > 1 ? ` (${c.pax} ${t.pax})` : ''}${c.phone ? `, ${c.phone}` : ''}`,
    c.tour ? `${t.tour}: ${c.tour}` : '',
    c.car || c.driver || c.vehicle ? `${t.car}: ${[c.vehicle && settings ? nm(specOf(settings, c.vehicle), lang) : '', c.car, c.driver, c.driverPhone].filter(Boolean).join(', ')}` : '',
    c.staff ? `${t.staff}: ${c.staff}` : '',
    c.notes ? `${t.note}: ${c.notes}` : '',
  ];
  return lines.filter(Boolean).join('\n');
}

/** "+964 780 123 4567" → "9647801234567"; Iraqi numbers typed as 07… get the 964 prefix. */
export function waNumber(phone?: string): string {
  let d = (phone ?? '').replace(/[^\d+]/g, '');
  if (d.startsWith('+')) d = d.slice(1);
  else if (d.startsWith('00')) d = d.slice(2);
  else if (d.startsWith('07') && d.length === 11) d = `964${d.slice(1)}`;
  return d.replace(/\D/g, '');
}

/** A WhatsApp link: to one number, or (no number) WhatsApp asks which chat. */
export const waLink = (phone: string | undefined, text: string) => {
  const n = waNumber(phone);
  return n ? `https://wa.me/${n}?text=${encodeURIComponent(text)}` : `https://wa.me/?text=${encodeURIComponent(text)}`;
};

/** What a message to zaereen needs besides the plan: who is in each tour, and who was crossed out. */
export interface ZaereenContext extends MessageContext { tours: Record<string, TourInfo>; edits: Pick<Edits, 'people'> }

/**
 * The arrival / departure (or Karbala, Atraf) list for one tour, to send to its zaereen or their leader: when to be ready,
 * where, the flight, their vehicle and driver, the hotel, and the names of those travelling. Zaereen crossed out as
 * not travelling, or travelling privately, are listed apart.
 */
export function zaereenMessage(tourId: number, waves: Wave[], ctx: ZaereenContext, lang: Lang): string {
  const t = W[lang];
  const s = ctx.settings;
  const byKey = new Map(ctx.legs.map((l) => [l.key, l]));
  const mine = waves.map((w) => ({ w, legs: w.legKeys.map((k) => byKey.get(k)).filter((l): l is Leg => Boolean(l && l.tourId === tourId)) }))
    .filter((x) => x.legs.length).sort((a, b) => (a.w.date + a.w.time).localeCompare(b.w.date + b.w.time));
  const tour = ctx.tours[String(tourId)];
  const first = mine[0]?.legs[0];
  if (!first) return '';
  const out = [`*${t.title} · ${[...new Set(mine.map((x) => t[x.w.kind as Kind]))].join(' / ')}*`,
    `${t.tour} ${first.short} · ${first.group}${first.leader ? ` · ${t.leader} ${first.leader}` : ''}`, '', t.salaam];
  const hotelId = ctx.hotels[first.short];
  const hotel = hotelId ? nm(s.hotels.find((h) => h.id === hotelId), lang) || hotelId : '';
  for (const { w, legs } of mine) {
    const leg = legs[0];
    const when = pickupTime(w, s);
    out.push('', `*${dayLabel(w.date, lang)} · ${t[w.kind as Kind]}*`);
    const where = [placeName(w.place, lang), leg.flight].filter(Boolean).join(' · ');
    if (w.kind === 'departure') {
      if (where) out.push(`✈️ ${t.flies}: ${where} · ${clock12(leg.time, lang)}`);
      out.push(`🕒 ${hotel ? `${t.ready} (${hotel})` : t.readyAt}: *${clock12(when ?? leg.time, lang)}*`);
    } else if (w.kind === 'arrival') {
      if (where) out.push(`✈️ ${t.lands}: ${where} · ${clock12(leg.time, lang)}`);
      if (when) out.push(`🤝 ${t.meetAt} ${clock12(when, lang)}`);
      if (hotel) out.push(`🏨 ${t.hotel}: ${hotel}`);
    } else {
      out.push(`🕒 ${t.leaves}: *${clock12(leg.time, lang)}*${hotel && w.kind !== 'fromKarbala' ? ` · ${hotel}` : ''}`);
      if (w.kind === 'fromKarbala' && hotel) out.push(`🏨 ${t.hotel}: ${hotel}`);
    }
    // the vehicles carrying this tour, with their drivers
    const rides: string[] = [];
    for (const v of w.vehicles) {
      const load = v.loads.filter((x) => legs.some((l) => l.key === x.legKey)).reduce((a, x) => a + x.count, 0);
      if (!load) continue;
      const drv = v.driver ? ` · ${t.driver} ${v.driver}${v.driverPhone ? ` ${v.driverPhone}` : ''}` : '';
      rides.push(`${nm(specOf(s, v.type), lang)} ${v.n} (${load} ${load === 1 ? t.seat : t.seats})${drv}`);
    }
    if (rides.length === 1) out.push(`🚌 ${t.yourVehicle}: ${rides[0]}`);
    else if (rides.length) out.push(`🚌 ${t.yourVehicles}:`, ...rides.map((r) => `   • ${r}`));
    if (w.vajba) out.push(t.vajbaGiven);
  }
  // names: who travels, who was crossed out, who goes privately (by the first movement's ticks)
  const people = tour?.people ?? [];
  if (people.length) {
    const kind = first.kind;
    const go = people.filter((p) => choiceOf(ctx.edits as Edits, p.id, kind) === 'general');
    const off = people.filter((p) => choiceOf(ctx.edits as Edits, p.id, kind) === 'none');
    const priv = people.filter((p) => choiceOf(ctx.edits as Edits, p.id, kind) === 'private');
    out.push('', `*${t.zaereen} (${go.length})*`, ...go.map((p, i) => `${i + 1}. ${p.name}`));
    if (priv.length) out.push('', `*${t.privately} (${priv.length})*`, ...priv.map((p) => `• ${p.name}`));
    if (off.length) out.push('', `*${t.notTravelling} (${off.length})*`, ...off.map((p) => `✕ ${p.name}`));
  }
  if (mine.some((x) => x.w.kind === 'departure')) out.push('', t.luggageNote);
  return out.join('\n');
}
