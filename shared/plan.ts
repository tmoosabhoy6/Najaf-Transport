/**
 * The transport planner: turns NKERP movements plus the team's edits into waves (one pick-up), vehicles,
 * seats and vajba packets. Pure functions, shared by the Worker (Sheet + API) and the web app (instant
 * feedback while someone edits).
 */
import {
  LUGGAGE_KINDS, type Choice, type Edits, type FleetSpec, type Kind, type Leg, type Settings, type TourInfo,
  type VehiclePlan, type VehicleType, type Wave,
} from './types.ts';

/* ---------------- names ---------------- */

const FH = /^\s*fa[iy]z[e]?\s*(?:e\s+|-e-\s*|-\s*e\s*)?hus[ae][iy]?n[iy]{1,2}\b/i;
const FILLER = new Set(['international', 'trust', 'travels', 'travel', 'tours', 'tour', 'llc', 'and', 'the', 'pvt', 'ltd', 'co', '&']);

/** Barnamaj group names: "Faiz E Husaini UAE Travels LLC" → "FH UAE", "Al Anwar Tours" → "Al Anwar", "Shahi International" → "Shahi". */
export function groupName(office: string): string {
  const clean = (office || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  if (FH.test(clean)) {
    const rest = clean.replace(FH, '').split(' ').filter((w) => w && !FILLER.has(w.toLowerCase()));
    return rest.length ? `FH ${rest.join(' ').toUpperCase()}` : 'FH';
  }
  const words = clean.split(' ');
  if (/^al$/i.test(words[0]) && words.length > 1) return `${words[0]} ${words[1]}`;
  if (words.length <= 2 && clean === clean.toUpperCase() && /[A-Z]/.test(clean)) return clean; // "KUN HR"
  return words[0];
}

export const shortRef = (ref: string) => (ref || '').split('/').pop() || ref;

/** "FZ 222 EVE" → "FZ222"; null for NA / blank. */
export function flightNumber(code?: string): string | null {
  const c = (code || '').trim();
  if (!c || /^N\s*[./]?\s*A\b/i.test(c) || /^[-–—]+$/.test(c)) return null;   // "NA", "N/A", "NA 7AM"
  const m = /^([A-Z][A-Z0-9]|[0-9][A-Z])\s*-?\s*(\d{1,4})\b/i.exec(c);
  if (!m) return null;
  return `${m[1].toUpperCase()}${m[2]}`;
}

/* ---------------- time ---------------- */

export const toMin = (hhmm: string) => {
  const [h, m] = (hhmm || '00:00').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
};
export const fromMin = (min: number) => {
  const m = ((Math.round(min) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};
/** Minutes between two local ISO stamps (b − a). */
export const diffMin = (a: string, b: string) => Math.round((Date.parse(b + 'Z') - Date.parse(a + 'Z')) / 60000);

/* ---------------- seats ---------------- */

export interface LegSeats {
  seats: number;          // general-transport seats needed
  privatePax: number;
  skipped: number;
  infants: number;        // not given a seat
  own: number;            // NKERP transport = No
  perPerson: boolean;     // counted from individual ticks
}

export function choiceOf(edits: Edits, personId: number, kind: Kind): Choice {
  return edits.people[String(personId)]?.[kind] ?? 'general';
}

export function legSeats(leg: Leg, tour: TourInfo | undefined, edits: Edits, settings: Settings): LegSeats {
  if (!leg.transport) return { seats: 0, privatePax: 0, skipped: 0, infants: 0, own: leg.pax, perPerson: false };
  const people = tour?.people;
  // Individual ticks apply when the whole tour moves together (a sub-group transfer can't say who is in it).
  if (people && people.length && people.length === leg.pax) {
    let privatePax = 0, skipped = 0, infants = 0;
    for (const p of people) {
      const c = choiceOf(edits, p.id, leg.kind);
      if (c === 'private') privatePax++;
      else if (c === 'none') skipped++;
      else if (p.infant && !settings.infantsTakeSeat) infants++;
    }
    return { seats: Math.max(0, leg.pax - privatePax - skipped - infants), privatePax, skipped, infants, own: 0, perPerson: true };
  }
  const e = edits.legs[leg.key] || {};
  const privatePax = clamp(e.privatePax ?? 0, 0, leg.pax);
  const skipped = clamp(e.skipPax ?? 0, 0, leg.pax - privatePax);
  return { seats: leg.pax - privatePax - skipped, privatePax, skipped, infants: 0, own: 0, perPerson: false };
}

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(Number(n) || 0)));

/* ---------------- vehicle mix ---------------- */

const NO_SPEC: FleetSpec = { name: 'Vehicle', icon: 'car', seats: 0, luggageSeats: 0, cost: 1, auto: false };

/** A vehicle kind from Settings, or a stand-in when the kind was deleted after it was used. */
export const specOf = (s: Pick<Settings, 'fleet'>, type: VehicleType): FleetSpec => s.fleet[type] ?? { ...NO_SPEC, name: type || 'Vehicle' };

/** The kinds in the order the desk keeps them in Settings. */
export const fleetTypes = (s: Pick<Settings, 'fleet'>) => Object.keys(s.fleet);

export function capacity(type: VehicleType, kind: Kind, s: Pick<Settings, 'fleet'>) {
  const f = specOf(s, type);
  return LUGGAGE_KINDS.includes(kind) ? f.luggageSeats : f.seats;
}

/** The accounts route code of a movement: N-BA-N, N-NA, N-K, K-N, HANNANA, RUSHAID … */
export function routeCode(kind: Kind, place: string): string {
  const port = /baghdad/i.test(place) ? 'BA' : /najaf/i.test(place) ? 'NA' : /basra/i.test(place) ? 'BS' : /saff?w?an/i.test(place) ? 'SF' : '';
  switch (kind) {
    case 'arrival': return port ? `N-${port}-N` : 'N';
    case 'departure': return port ? `N-${port}` : 'N';
    case 'toKarbala': return 'N-K';
    case 'fromKarbala': return 'K-N';
    case 'atraf1': return 'HANNANA';
    case 'atraf2': return 'RUSHAID';
  }
}

/** The list price of one vehicle on a route (Settings → Routes and prices), if the desk has one. */
export function listPrice(s: Pick<Settings, 'routes'>, route: string, type: VehicleType): number | undefined {
  const r = s.routes.find((x) => x.code.trim().toUpperCase() === route.trim().toUpperCase());
  const p = r?.prices?.[type];
  return typeof p === 'number' && p > 0 ? p : undefined;
}

/** Cheapest set of vehicles that seats `need` zaereen (ties: fewer empty seats, then fewer vehicles). */
export function cheapestMix(need: number, kind: Kind, s: Settings): VehicleType[] {
  if (need <= 0) return [];
  const types = fleetTypes(s).filter((t) => s.fleet[t].auto && capacity(t, kind, s) > 0);
  if (!types.length) return [];
  const best: { cost: number; seats: number; n: number; pick: VehicleType | null }[] = [{ cost: 0, seats: 0, n: 0, pick: null }];
  for (let x = 1; x <= need; x++) {
    let top: (typeof best)[number] | null = null;
    for (const t of types) {
      const cap = capacity(t, kind, s);
      const prev = best[Math.max(0, x - cap)];
      const cand = { cost: prev.cost + s.fleet[t].cost, seats: prev.seats + cap, n: prev.n + 1, pick: t };
      if (!top || cand.cost < top.cost - 1e-9 ||
        (Math.abs(cand.cost - top.cost) < 1e-9 && (cand.seats < top.seats || (cand.seats === top.seats && cand.n < top.n)))) top = cand;
    }
    best[x] = top!;
  }
  const out: VehicleType[] = [];
  for (let x = need; x > 0;) {
    const t = best[x].pick!;
    out.push(t);
    x -= capacity(t, kind, s);
  }
  const rank = (t: VehicleType) => -specOf(s, t).seats;
  return out.sort((a, b) => rank(a) - rank(b));
}

/* ---------------- waves ---------------- */

export interface PlanInput {
  legs: Leg[];
  tours: Record<string, TourInfo>;
  edits: Edits;
  settings: Settings;
  /** A past day's seats as they were counted then (its zaereen lists are no longer kept). */
  seats?: Record<string, LegSeats>;
}

export interface PlanOutput {
  waves: Wave[];
  seatsByLeg: Record<string, LegSeats>;
  vehicleOfLeg: Record<string, string[]>;   // leg key -> vehicle labels ("Bus 1", "Coaster 2")
  vajbaByDate: Record<string, number>;
}

const placeKey = (leg: Leg) => leg.place || '—';

export function plan({ legs, tours, edits, settings, seats }: PlanInput): PlanOutput {
  const seatsByLeg: Record<string, LegSeats> = {};
  for (const leg of legs) seatsByLeg[leg.key] = seats?.[leg.key] ?? legSeats(leg, tours[String(leg.tourId)], edits, settings);

  // 1. cluster legs of one date, kind and place: same flight, or within waveMinutes of the wave's first leg
  const buckets = new Map<string, Leg[]>();
  for (const leg of legs) {
    const b = `${leg.date}|${leg.kind}|${placeKey(leg)}`;
    (buckets.get(b) ?? buckets.set(b, []).get(b)!).push(leg);
  }
  const waves = new Map<string, { kind: Kind; date: string; place: string; legs: Leg[] }>();
  for (const [, group] of buckets) {
    group.sort((a, b) => a.time.localeCompare(b.time) || a.short.localeCompare(b.short));
    let current: { key: string; start: number; flights: Set<string>; legs: Leg[] } | null = null;
    for (const leg of group) {
      const fn = flightNumber(leg.flight);
      const t = toMin(leg.time);
      const joins = current && ((fn && current.flights.has(fn)) || t - current.start <= settings.waveMinutes);
      if (!joins) {
        const anchor: string = fn || leg.time;
        const key = `${leg.date}|${leg.kind}|${placeKey(leg)}|${anchor}`;
        // The same flight number can appear twice on a day, hours apart (a wrong time in NKERP, or two rotations). The later
        // pick-up keeps the plain key, where its edits already live; the earlier one moves aside so it is not overwritten.
        const earlier = waves.get(key);
        if (earlier) {
          waves.delete(key);
          waves.set(`${key}@${earlier.legs[0].time}`, earlier);
        }
        current = { key, start: t, flights: new Set(), legs: [] };
        waves.set(key, { kind: leg.kind, date: leg.date, place: leg.place, legs: current.legs });
      }
      if (fn) current!.flights.add(fn);
      current!.legs.push(leg);
    }
  }

  // 2. pins: move a tour into another wave of the same day and kind (merging groups across flights)
  for (const leg of legs) {
    const target = edits.pins[leg.key]?.wave;
    if (!target || !waves.has(target)) continue;
    const dest = waves.get(target)!;
    if (dest.date !== leg.date || dest.kind !== leg.kind) continue;
    for (const [k, w] of waves) {
      const i = w.legs.findIndex((l) => l.key === leg.key);
      if (i >= 0 && k !== target) {
        w.legs.splice(i, 1);
        dest.legs.push(leg);
      }
    }
  }

  // 3. vehicles per wave
  const out: Wave[] = [];
  const vehicleOfLeg: Record<string, string[]> = {};
  const vajbaByDate: Record<string, number> = {};
  for (const [key, w] of waves) {
    if (!w.legs.length) continue;
    const st = w.legs.map((l) => seatsByLeg[l.key]);
    const need = st.reduce((a, s) => a + s.seats, 0);
    const we = edits.waves[key] ?? {};
    const fixed = we.count;
    let types: VehicleType[];
    if (fixed) {
      const order = [...fleetTypes(settings), ...Object.keys(fixed).filter((t) => !settings.fleet[t])];
      types = order.flatMap((t) => Array(Math.max(0, Math.min(99, fixed[t] || 0))).fill(t));
    } else types = cheapestMix(need, w.kind, settings);

    const vehicles: VehiclePlan[] = types.map((type, i) => vehicle(key, i + 1, type, w.kind, settings, edits));
    let room = vehicles.reduce((a, v) => a + v.allotted, 0);
    if (room < need) { // manual mix too small (or seats reduced): add the cheapest vehicles for the rest
      for (const type of cheapestMix(need - room, w.kind, settings)) {
        vehicles.push(vehicle(key, vehicles.length + 1, type, w.kind, settings, edits));
      }
      room = vehicles.reduce((a, v) => a + v.allotted, 0);
    }

    const order = w.legs.map((l, i) => ({ leg: l, seats: st[i].seats })).filter((x) => x.seats > 0)
      .sort((a, b) => b.seats - a.seats || a.leg.short.localeCompare(b.leg.short));
    const free = vehicles.map((v) => v.allotted);
    const place = (v: number, leg: Leg, count: number) => {
      vehicles[v].loads.push({ legKey: leg.key, short: leg.short, group: leg.group, count });
      vehicles[v].seated += count;
      free[v] -= count;
      const label = `${specOf(settings, vehicles[v].type).name} ${vehicles[v].n}`;
      (vehicleOfLeg[leg.key] ??= []).includes(label) || vehicleOfLeg[leg.key].push(label);
    };
    for (const { leg, seats } of order) {
      let left = seats;
      const pinned = edits.pins[leg.key]?.vehicle;
      if (pinned && pinned >= 1 && pinned <= vehicles.length && free[pinned - 1] > 0) {
        const c = Math.min(left, free[pinned - 1]);
        place(pinned - 1, leg, c);
        left -= c;
      }
      while (left > 0) {
        // best fit keeps a group whole; otherwise fill the emptiest vehicle and carry on
        let v = -1;
        for (let i = 0; i < vehicles.length; i++) if (free[i] >= left && (v < 0 || free[i] < free[v])) v = i;
        if (v < 0) for (let i = 0; i < vehicles.length; i++) if (free[i] > 0 && (v < 0 || free[i] > free[v])) v = i;
        if (v < 0) break; // no room left anywhere (cannot happen after the top-up above)
        const c = Math.min(left, free[v]);
        place(v, leg, c);
        left -= c;
      }
    }
    const vajbaOn = we.vajba ?? settings.vajbaKinds.includes(w.kind);
    for (const v of vehicles) v.vajba = vajbaOn && v.seated ? v.seated + settings.staffPerVehicle : 0;
    const used = vehicles.filter((v) => v.seated > 0 || v.manual || fixed);
    const counted = used.reduce((a, v) => a + v.vajba, 0);
    const vajba = vajbaOn ? (we.vajbaCount != null ? Math.max(0, Math.round(we.vajbaCount)) : counted) : 0;
    vajbaByDate[w.date] = (vajbaByDate[w.date] || 0) + vajba;
    const times = w.legs.map((l) => l.time).sort();
    out.push({
      key, kind: w.kind, date: w.date, time: times[0], place: w.place,
      flights: [...new Set(w.legs.map((l) => l.flight).filter(Boolean) as string[])],
      legKeys: w.legs.map((l) => l.key),
      pax: w.legs.reduce((a, l) => a + l.pax, 0),
      seats: need,
      privatePax: st.reduce((a, s) => a + s.privatePax, 0),
      skipped: st.reduce((a, s) => a + s.skipped, 0),
      ownTransport: st.reduce((a, s) => a + s.own, 0),
      vehicles: used,
      vajba,
      vajbaOn,
      route: routeCode(w.kind, w.place),
      manual: Boolean(fixed) || w.legs.some((l) => edits.pins[l.key]) || used.some((v) => v.manual),
    });
  }
  out.sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time) || a.kind.localeCompare(b.kind));
  return { waves: out, seatsByLeg, vehicleOfLeg, vajbaByDate };
}

function vehicle(waveKey: string, n: number, auto: VehicleType, kind: Kind, s: Settings, edits: Edits): VehiclePlan {
  const key = `${waveKey}#${n}`;
  const e = edits.vehicles[key] || {};
  const type = e.type || auto;
  const full = capacity(type, kind, s);
  const seats = specOf(s, type).seats;
  const allotted = e.allotted != null ? clamp(e.allotted, 0, seats) : full;
  return {
    key, n, type, seats, allotted, seated: 0, vajba: 0, loads: [],
    manual: e.type != null || e.allotted != null,
    driver: e.driver, driverPhone: e.driverPhone, notes: e.notes, price: e.price, voucher: e.voucher, route: e.route, nida: e.nida,
  };
}

/** When the vehicle should leave Najaf (departures) or meet the zaereen (arrivals). */
export function pickupTime(w: Pick<Wave, 'kind' | 'place' | 'time'>, s: Settings, liveTime?: string): string | undefined {
  const t = toMin(liveTime || w.time);
  if (w.kind === 'departure') {
    const lead = s.pickupLead[w.place];
    return lead ? fromMin(t - lead) : undefined;
  }
  if (w.kind === 'arrival') {
    const meet = s.arrivalMeet[w.place];
    return meet ? fromMin(t + meet) : undefined;
  }
  return undefined;
}

/** The best current time for a flight: actual, then estimated, then the airline schedule (local ISO). */
export const liveTime = (f?: { actual?: string; estimated?: string; scheduled?: string }) => f?.actual || f?.estimated || f?.scheduled;

/** The Board key of a flight check. */
export const flightKey = (flight: string, date: string, kind: string) =>
  `${flightNumber(flight) ?? flight.replace(/\s+/g, '').toUpperCase()}|${date}|${kind === 'arrival' ? 'arrival' : 'departure'}`;
