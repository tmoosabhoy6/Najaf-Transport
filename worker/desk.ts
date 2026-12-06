/**
 * The handover from the Najaf desk app (the `najaf-desk` Worker, repo Najaf-Transport-App): its lists (vehicles,
 * routes and prices, hotels, drivers, staff), the hotel of each tour, its past days (NKERP rows and Atraf lists),
 * the vehicles it booked, and its logins. Pure conversions; the Durable Object stores the results.
 */
import { groupName, routeCode } from '../shared/plan.ts';
import type { CarBooking, Contact, Driver, FleetSpec, Hotel, Kind, Leg, RoutePrice, Settings, VehicleIcon } from '../shared/types.ts';

/* ---------------- what najaf-desk sends (its own types, kept loose) ---------------- */

export interface DeskRow {
  tourId: number; code: string; ref: string; office: string; group: string; leader: string; pax: number;
  date: string; time: string; flight: string; port: 'BA' | 'NA' | 'SF' | 'OT'; transport: boolean; from?: string; to?: string;
}
export interface DeskAlloc {
  id: string; job: string; date: string; vehicle: string; qty: number; driver: string; route?: string; price: number | null;
  nida: boolean; bags?: boolean; tours?: string[]; pax?: number | null; group?: string; tourText?: string; time?: string;
  voucher?: string; note?: string; createdAt: number;
}
export interface DeskAtraf { key: string; type: 'atrafH' | 'atrafR'; date: string; time?: string; tours: { code: string; group: string; leader?: string; pax: number; notGoing: number; hotel?: string }[] }
export interface DeskExport {
  at: number;
  masters: {
    vehicles: { id: string; name: string; ar?: string; size?: string; seats: number; cost?: number | null; nida?: number | null }[];
    drivers: { id: string; name: string; ar?: string; phone?: string; car?: string }[];
    routes: { id: string; code: string; name?: string; ar?: string; prices?: Record<string, number> }[];
    hotels: { id: string; name: string; ar?: string; area?: string; phone?: string; map?: string }[];
    contacts: { id: string; name: string; role?: string; phone?: string }[];
    wajba: { id: string; name: string; ar?: string; unit?: string }[];
  };
  allocs: DeskAlloc[];
  atraf: Record<string, DeskAtraf>;
  tourHotels: Record<string, string>;
  lists: Record<string, { rows: { arrival?: DeskRow[]; departure?: DeskRow[]; transfer?: DeskRow[] }; at: number }>;
  logins: { id: string; password: string; at: number; failed: boolean }[];
  appLogins: { id: string; password: string; name: string }[];
}

/* ---------------- lists ---------------- */

const fold = (s?: string) => (s ?? '').toLowerCase().replace(/[\s\-_.()]+/g, '');

function iconFor(name: string, seats: number): VehicleIcon {
  if (/pick ?up|بيكب/i.test(name)) return 'pickup';
  if (/bus|باص/i.test(name) || seats >= 30) return 'bus';
  if (/coaster|كوستر/i.test(name) || seats >= 14) return 'coaster';
  if (seats >= 6 || /carnival|starex|van|hiace/i.test(name)) return 'van';
  return 'car';
}

/** A desk vehicle entry that is a vehicle: it has seats, or it is a pick-up (luggage only). */
export const isVehicle = (v: { name: string; seats?: number; size?: string }) =>
  (v.seats ?? 0) > 0 || /pick ?up|بيكب|truck|لوري/i.test(`${v.name} ${v.size ?? ''}`);

/**
 * Fleet kinds with no seats and no luggage that are not pick-ups, kept by an earlier import, and not used anywhere:
 * the ids to drop.
 */
export function strayKinds(s: Settings, used: Set<string>, keep: Set<string>): string[] {
  return Object.entries(s.fleet).filter(([id, f]) => !keep.has(id) && !used.has(id) && !f.seats && !f.luggageSeats && f.icon !== 'pickup'
    && !/pick ?up|بيكب/i.test(f.name)).map(([id]) => id);
}

/** Add the desk's vehicles, routes, hotels, drivers and staff to Settings. Nothing already in Settings is changed. */
export function mergeLists(s: Settings, m: DeskExport['masters']): { settings: Settings; added: string[]; ids: Record<string, string> } {
  const fleet: Record<string, FleetSpec> = { ...s.fleet };
  const added: string[] = [];
  const idFor = new Map<string, string>();
  for (const v of m.vehicles ?? []) {
    // the desk's vehicle list also held name boards and tags (airlines, airports) with no seats: those are not vehicles
    if (!isVehicle(v)) continue;
    const have = Object.entries(fleet).find(([id, f]) => id === v.id || fold(f.name) === fold(v.name) || (v.ar && f.ar && fold(f.ar) === fold(v.ar)));
    if (have) { idFor.set(v.id, have[0]); if (!have[1].nida && v.nida) fleet[have[0]] = { ...have[1], nida: v.nida }; continue; }
    const seats = Math.max(0, Math.round(v.seats || 0));
    fleet[v.id] = {
      name: v.name, ar: v.ar, icon: iconFor(`${v.name} ${v.size ?? ''}`, seats), seats, luggageSeats: Math.max(0, Math.round(seats * 0.8)),
      cost: Math.round((0.3 + seats / 40) * 100) / 100, auto: false, own: /faiz|فيض/i.test(`${v.name} ${v.size ?? ''}`) || undefined,
      nida: v.nida ?? undefined,
    };
    idFor.set(v.id, v.id);
    added.push(`vehicle ${v.name}`);
  }
  const routes: RoutePrice[] = s.routes.map((r) => ({ ...r, prices: { ...r.prices } }));
  for (const r of m.routes ?? []) {
    const code = r.code.trim().toUpperCase();
    if (!code) continue;
    let mine = routes.find((x) => x.code.toUpperCase() === code);
    if (!mine) { mine = { code, name: r.name, ar: r.ar, prices: {} }; routes.push(mine); added.push(`route ${code}`); }
    for (const [vid, price] of Object.entries(r.prices ?? {})) {
      const id = idFor.get(vid) ?? vid;
      if (price > 0 && !(mine.prices[id] > 0)) mine.prices[id] = price;
    }
  }
  const byName = <T extends { name: string }>(have: T[], more: T[], what: string) => {
    const out = [...have];
    for (const x of more ?? []) if (x.name?.trim() && !out.some((y) => fold(y.name) === fold(x.name) && JSON.stringify(y) === JSON.stringify(x))) {
      if (out.some((y) => (y as unknown as { id: string }).id === (x as unknown as { id: string }).id)) continue;
      out.push(x); added.push(`${what} ${x.name}`);
    }
    return out;
  };
  const hotels = byName<Hotel>(s.hotels, (m.hotels ?? []).map((h) => ({ id: h.id, name: h.name.trim(), ar: h.ar, area: h.area, phone: h.phone, map: h.map })), 'hotel');
  const drivers = byName<Driver>(s.drivers, (m.drivers ?? []).map((d) => ({ id: d.id, name: d.name, ar: d.ar, phone: d.phone, car: d.car })), 'driver');
  const contacts = byName<Contact>(s.contacts, (m.contacts ?? []).map((c) => ({ id: c.id, name: c.name, role: c.role, phone: c.phone })), 'contact');
  return { settings: { ...s, fleet, routes, hotels, drivers, contacts }, added, ids: Object.fromEntries(idFor) };
}

/* ---------------- past days ---------------- */

const PORT_PLACE: Record<string, string> = { BA: 'Baghdad Airport', NA: 'Najaf Airport', SF: 'Saffan', OT: 'Other' };
export const ATRAF_PLACE: Record<'atraf1' | 'atraf2', string> = { atraf1: 'Hannanah, Kumail, Kufa', atraf2: 'Moulana Rushaid' };
const ATRAF_TIME: Record<'atraf1' | 'atraf2', string> = { atraf1: '13:30', atraf2: '08:00' };

/** The desk app's NKERP rows and Atraf lists of one date, as this app's legs; `skip` gives each Atraf tour's "not going". */
export function deskLegs(date: string, d: DeskExport, tourIdOf: (short: string) => number | undefined): { legs: Leg[]; skip: Record<string, number> } {
  const legs: Leg[] = [];
  const skip: Record<string, number> = {};
  const count = new Map<string, number>();
  const push = (l: Omit<Leg, 'key'>) => {
    const id = `${l.kind}|${l.date}|${l.tourId}`;
    const n = count.get(id) ?? 0;
    count.set(id, n + 1);
    const leg = { key: `${id}|${n}`, ...l };
    legs.push(leg);
    return leg;
  };
  const seen = new Set<string>();
  for (const [k, v] of Object.entries(d.lists ?? {})) {
    for (const list of ['arrival', 'departure', 'transfer'] as const) {
      for (const r of v.rows[list] ?? []) {
        if (r.date !== date || !r.tourId) continue;
        let kind: Kind;
        let place: string;
        if (list === 'transfer') {
          const from = (r.from ?? '').toUpperCase(), to = (r.to ?? '').toUpperCase();
          if (from.includes('NAJAF') && !to.includes('NAJAF')) kind = 'toKarbala';
          else if (to.includes('NAJAF') && !from.includes('NAJAF')) kind = 'fromKarbala';
          else continue;
          place = 'Karbala';
        } else { kind = list; place = PORT_PLACE[r.port] ?? 'Other'; }
        const id = `${kind}|${r.tourId}|${r.time}|${r.pax}|${r.flight}`;
        if (seen.has(id)) continue;   // the same row can be on two cached pages (k is date/list)
        seen.add(id);
        void k;
        const flight = r.flight && !/^NA\b/i.test(r.flight) ? r.flight : undefined;
        push({ kind, date, time: r.time || '08:00', tourId: r.tourId, ref: r.ref, short: r.code, office: r.office, group: groupName(r.office) || r.group,
          leader: r.leader, pax: r.pax, place, flight, transport: list === 'transfer' ? r.transport : true });
      }
    }
  }
  for (const a of Object.values(d.atraf ?? {})) {
    if (a.date !== date) continue;
    const kind = a.type === 'atrafH' ? 'atraf1' : 'atraf2';
    for (const t of a.tours) {
      if (!t.pax) continue;
      const leg = push({ kind, date, time: a.time || ATRAF_TIME[kind], tourId: tourIdOf(t.code) ?? -Number(t.code.replace(/\D/g, '') || 0),
        ref: `NKERP/TOUR/2026/${t.code}`, short: t.code, office: t.group, group: t.group, leader: t.leader ?? '', pax: t.pax,
        place: ATRAF_PLACE[kind], transport: true });
      if (t.notGoing) skip[leg.key] = Math.min(t.pax, t.notGoing);
    }
  }
  legs.sort((a, b) => a.time.localeCompare(b.time) || a.short.localeCompare(b.short));
  return { legs, skip };
}

/** Dates the desk app knows anything about. */
export function deskDates(d: DeskExport): string[] {
  const out = new Set<string>();
  for (const v of Object.values(d.lists ?? {})) for (const list of Object.values(v.rows)) for (const r of list ?? []) if (r.date) out.add(r.date);
  for (const a of Object.values(d.atraf ?? {})) out.add(a.date);
  for (const a of d.allocs ?? []) out.add(a.date);
  return [...out].sort();
}

/* ---------------- booked vehicles ---------------- */

/** Which of this app's pick-ups a desk-app booking was for. */
export function waveFor(a: DeskAlloc, waves: { key: string; kind: Kind; date: string; place: string; flights: string[]; pax: number }[]): string | null {
  const [type, date, port, ...rest] = a.job.split('|');
  const flight = rest.join('|').replace(/\s+/g, '').toUpperCase();
  const pick = (ws: typeof waves) => ws.sort((x, y) => y.pax - x.pax)[0]?.key ?? null;
  if (type === 'arrival' || type === 'departure') {
    const ws = waves.filter((w) => w.kind === type && w.date === date);
    const byFlight = ws.filter((w) => w.flights.some((f) => f.replace(/\s+/g, '').toUpperCase() === flight));
    if (byFlight.length) return pick(byFlight);
    return pick(ws.filter((w) => routeCode(w.kind, w.place) === routeCode(type, PORT_PLACE[port] ?? '')));
  }
  const kind: Kind | null = type === 'nk' ? 'toKarbala' : type === 'kn' ? 'fromKarbala' : type === 'atrafH' ? 'atraf1' : type === 'atrafR' ? 'atraf2' : null;
  if (!kind) return null;
  return pick(waves.filter((w) => w.kind === kind && w.date === date));
}

/** A private booking of the desk app becomes a car booking here (with its price and voucher, for the accounts). */
export function deskCar(a: DeskAlloc, fleetId: string, driver?: { name: string; phone?: string }): CarBooking {
  return {
    id: `D${a.id.slice(-8)}`, date: a.date, time: a.time || '09:00', passenger: a.group || 'Private', pax: Math.max(1, a.pax ?? 1),
    from: '', to: a.route || '', trip: /K/.test(a.route ?? '') ? 'Intercity' : 'City', vehicle: fleetId, driver: driver?.name, driverPhone: driver?.phone,
    tour: a.tourText || undefined, status: 'Done', notes: a.note, price: a.price ?? undefined, route: a.route, voucher: a.voucher, createdAt: a.createdAt,
  };
}
