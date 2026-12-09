/**
 * Read-only NKERP client (https://to.najafkarbala.com/NKERPApi/). Same login as the Najaf accommodation app
 * (role 74, Tour and Accomodation Admin). Only the read endpoints below can be called: this app never writes
 * to NKERP. The session lives in the Durable Object's memory and logs in again once on HTTP 401.
 */
import { flightNumber, groupName, shortRef } from '../shared/plan.ts';
import type { Kind, Leg, Person } from '../shared/types.ts';

const BASE = 'https://to.najafkarbala.com/NKERPApi/';
const ORIGIN = 'https://to.najafkarbala.com';
/** Roles that can read the Transport lists, best first (74 Tour and Accomodation Admin, 73 Transport). */
const ROLES = ['74', '73', '67', '12'];
export const VENUE = 2;   // IRAQ
export const NAJAF = 3;   // NAJAF sub-venue

const LISTS = {
  arrival: { path: 'api/vehicle/getArrivals', field: 'arrivalRequest', sort: 'ArrivalTime' },
  departure: { path: 'api/vehicle/getDepartures', field: 'departureRequest', sort: 'DepartureTime' },
  transfer: { path: 'api/vehicle/getSubVenueTransfers', field: 'subVenueTransferRequest', sort: 'DepartureTime' },
} as const;
export type ListName = keyof typeof LISTS;

const READS = new Set<string>(['api/accounts/Login', ...Object.values(LISTS).map((l) => l.path)]);
const READ_PREFIX = ['api/tours/getTourDetail/', 'api/tours/getApplicants/'];

type Rec = Record<string, any>;

export class NkerpError extends Error {
  constructor(message: string, readonly status?: number, readonly badLogin = false) { super(message); }
}

export class Nkerp {
  private cookies = new Map<string, string>();
  private ready = false;
  private loggingIn: Promise<void> | null = null;
  calls = 0;
  user = '';
  name = '';

  constructor(private readonly login: () => { id: string; password: string } | null) {}

  /** Forget the session (the login changed). */
  reset() { this.ready = false; this.cookies.clear(); }

  private allowed(path: string) {
    return READS.has(path) || /^api\/user\/GetSectionIdByGroupId\/\d+$/.test(path)
      || READ_PREFIX.some((p) => path.startsWith(p) && /^\d+$/.test(path.slice(p.length)));
  }

  private async req(path: string, body?: unknown): Promise<Rec> {
    if (!this.allowed(path)) throw new NkerpError(`Blocked NKERP call ${path}`);
    this.calls++;
    const headers: Record<string, string> = {
      Accept: 'application/json', 'Content-Type': 'application/json', Origin: ORIGIN, Referer: `${ORIGIN}/`,
    };
    if (this.cookies.size) headers.Cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    const res = await fetch(BASE + path, {
      method: body === undefined ? 'GET' : 'POST', headers,
      body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(30_000),
    });
    for (const line of res.headers.getSetCookie?.() ?? []) {
      const pair = line.split(';')[0];
      const eq = pair.indexOf('=');
      if (eq > 0) this.cookies.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
    }
    if (res.status >= 400) throw new NkerpError(`NKERP HTTP ${res.status} on ${path}`, res.status);
    const obj = await res.json().catch(() => null) as Rec | null;
    if (!obj || typeof obj !== 'object' || obj.IsError) {
      throw new NkerpError(`NKERP refused ${path}: ${obj?.ReturnMessage ?? 'no answer'}`);
    }
    return obj;
  }

  private async signIn() {
    if (this.ready) return;
    this.loggingIn ??= (async () => {
      this.cookies.clear();
      const cred = this.login();
      if (!cred?.id || !cred.password) throw new NkerpError('Waiting for someone to sign in to the app with their NKERP login', undefined, true);
      const { id, password } = cred;
      let r: Rec;
      try { r = await this.req('api/accounts/Login', { LocalUTCTime: new Date().toISOString(), LoginId: id, Password: password }); }
      catch (e) { if (e instanceof NkerpError && (!e.status || e.status === 400 || e.status === 401)) throw new NkerpError('NKERP login failed: wrong user name or password', undefined, true); throw e; }
      const roles = String(r.Role ?? '').split(',').map((x) => x.trim());
      const role = ROLES.find((x) => roles.includes(x)) ?? roles[0];
      if (!(r.ReturnStatus && r.IsAuthenicated) || !role) throw new NkerpError('NKERP login failed: wrong user name or password', undefined, true);
      this.user = id;
      this.name = str(r.FullName ?? r.UserFullName ?? r.Name ?? r.UserName ?? '') || id;
      await this.req(`api/user/GetSectionIdByGroupId/${role}`);
      this.cookies.set('GroupId', role);
      this.cookies.set('UserId', String(r.UserId));
      this.ready = true;
    })().finally(() => { this.loggingIn = null; });
    return this.loggingIn;
  }

  async read(path: string, body?: unknown): Promise<Rec> {
    for (let attempt = 0; ; attempt++) {
      await this.signIn();
      try {
        return await this.req(path, body);
      } catch (err) {
        if (err instanceof NkerpError && err.status === 401 && attempt === 0) { this.ready = false; continue; }
        if (attempt < 1 && !(err instanceof NkerpError)) { await new Promise((r) => setTimeout(r, 1500)); continue; }
        throw err;
      }
    }
  }

  /** Sign in now (the app's lock screen): throws when NKERP refuses the login. */
  async verify() { this.ready = false; await this.signIn(); return { user: this.user, name: this.name }; }

  /** One day of one Transport list (Arrivals / Departures / Sub-venue transfers) for Najaf. */
  async list(list: ListName, date: string): Promise<Rec[]> {
    const l = LISTS[list];
    const r = await this.read(l.path, {
      Date: `${date}T00:00:00.000Z`, VenueId: VENUE, SubVenueId: NAJAF, TimeZone: null, Timezone: 3,
      itemsPerPage: 500, maxSize: 10, totalItems: 0, currentPage: 1, reverse: false,
      IsForRoomAccomDashboard: false, EntryPort: null, ExitPort: null, sortBy: l.sort,
      ...(list === 'transfer' ? {} : { TransportCode: null }),
    });
    const rows = r[l.field];
    if (r.ReturnStatus !== true || !Array.isArray(rows)) throw new NkerpError(`Unexpected NKERP ${list} list for ${date}`);
    return rows;
  }

  tourDetail(tourId: number) {
    return this.read(`api/tours/getTourDetail/${tourId}`);
  }

  async people(tourId: number): Promise<Person[]> {
    const r = await this.read(`api/tours/getApplicants/${tourId}`);
    const rows: Rec[] = Array.isArray(r.Applicants) ? r.Applicants : [];
    return rows.filter((a) => a.IsActive !== false && !a.IsCancellation).map((a) => ({
      id: Number(a.Id),
      its: String(a.User?.ITSId ?? a.ITSId ?? ''),
      name: [a.First_name || a.FirstName, a.Surname || a.LastName].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim()
        || String(a.fullname ?? '').trim(),
      gender: String(a.GenderName ?? ''),
      age: Number.isFinite(Number(a.Age)) ? Number(a.Age) : undefined,
      infant: Boolean(a.IsInfant),
      lead: Boolean(a.IsLead),
      family: a.FamilyName ? String(a.FamilyName) : undefined,
      phone: phoneOf(a),
    }));
  }
}

/**
 * An applicant's mobile / WhatsApp number. NKERP's field name is not fixed across its screens, so any field named like a
 * mobile, phone, contact or WhatsApp number that holds 7 or more digits is taken (on the applicant, then on its user).
 */
export function phoneOf(a: Rec): string | undefined {
  for (const rec of [a, a?.User]) {
    if (!rec || typeof rec !== 'object') continue;
    const keys = Object.keys(rec).filter((k) => /mobile|whats\s*app|phone|contact\s*no|contactnumber/i.test(k) && !/code|country|emergency|verif/i.test(k) && !/^Is[A-Z]/.test(k))
      .sort((x, y) => Number(/whats|mobile/i.test(y)) - Number(/whats|mobile/i.test(x)));
    for (const k of keys) {
      const v = rec[k];
      if ((typeof v === 'string' || typeof v === 'number') && String(v).replace(/\D/g, '').length >= 7) return String(v).replace(/\s+/g, ' ').trim();
    }
  }
  return undefined;
}

/* ---------------- mapping NKERP rows to legs ---------------- */

const str = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : v == null ? '' : String(v));
const local = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(v) ? v.slice(0, 16) : '');
const norm = (v: unknown) => str(v).toUpperCase();

function base(row: Rec) {
  const ref = str(row.TourReferenceNo);
  const office = str(row.OfficeName);
  return {
    tourId: Number(row.TourId), ref, short: shortRef(ref), office, group: groupName(office),
    leader: str(row.GroupLeaderName ?? row.GroupLeadName), pax: Number(row.NoOfPax) || 0,
    transport: row.Transport !== false,
  };
}

const port = (p: string) => (/saff?wan|saff?an/i.test(p) ? 'Saffan' : p);

/** Rows of one list and date → legs. Index n keeps two same-day legs of one tour apart. */
export function legsFromList(list: ListName, date: string, rows: Rec[]): Leg[] {
  const out: Leg[] = [];
  const count = new Map<string, number>();
  const push = (kind: Kind, l: Omit<Leg, 'key' | 'kind' | 'date'>) => {
    const id = `${kind}|${date}|${l.tourId}`;
    const n = count.get(id) ?? 0;
    count.set(id, n + 1);
    out.push({ key: `${id}|${n}`, kind, date, ...l });
  };
  for (const row of rows) {
    if (!row.TourId) continue;
    if (list === 'transfer') {
      const from = norm(row.SubVenueFrom), to = norm(row.SubVenueTo);
      const kind: Kind | null = to === 'NAJAF' && from !== 'NAJAF' ? 'fromKarbala' : from === 'NAJAF' && to !== 'NAJAF' ? 'toKarbala' : null;
      if (!kind) continue;
      const at = local(row.ArrivalDepartureTime) || local(row.DepartureTime);
      if (at.slice(0, 10) !== date && local(row.DepartureTime).slice(0, 10) !== date) continue;
      const other = kind === 'toKarbala' ? str(row.SubVenueTo) : str(row.SubVenueFrom);
      push(kind, { ...base(row), time: at.slice(11, 16) || '08:00', place: titleCase(other) });
      continue;
    }
    if (norm(row.SubVenue) !== 'NAJAF') continue;
    const arriving = list === 'arrival';
    const at = local(arriving ? row.ArrivalTimeWithTimeZone : row.DepartureTimeWithTimeZone);
    if (at.slice(0, 10) !== date) continue;
    const place = port(str(arriving ? row.ArrivalPort : row.DeparturePort));
    const code = str(row.FlightCode);
    push(list, {
      ...base(row), time: at.slice(11, 16), place,
      flight: flightNumber(code) ? code.replace(/\s+/g, ' ') : undefined,
    });
  }
  return out;
}

const titleCase = (s: string) => s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());

export const ATRAF_ROUTES: Record<number, { kind: Kind; place: string }> = {
  6: { kind: 'atraf1', place: 'Hannanah, Kumail, Kufa' },
  7: { kind: 'atraf2', place: 'Moulana Rushaid' },
};

/** Atraf outings in Najaf from a tour's ziyarat schedule (Atraf 1 route 6, Atraf 2 route 7). */
export function atrafFromDetail(detail: Rec): { legs: Leg[]; info: { ref: string; office: string; leader: string; pax: number; najafFrom?: string; najafTo?: string } } {
  const t: Rec = detail.TourDetailForAddApplicant ?? {};
  const ref = str(t.ReferenceNo);
  const office = str(t.OfficeName);
  const info = { ref, office, leader: str(t.GroupLeadName), pax: Number(t.PaxCount) || 0 } as ReturnType<typeof atrafFromDetail>['info'];
  const legs: Leg[] = [];
  for (const plan of (t.TourSubvenuePlan ?? []) as Rec[]) {
    if (plan.SubvenueId !== NAJAF || plan.IsRemoved) continue;
    info.najafFrom = local(plan.StartDateTimeZone) || info.najafFrom;
    info.najafTo = local(plan.EndDateTimeZone) || info.najafTo;
    for (const z of (plan.ZiyaratSchedules ?? []) as Rec[]) {
      const route = ATRAF_ROUTES[Number(z.RouteId)];
      if (!route || z.IsActive === false || z.SubVenueId !== NAJAF) continue;
      const at = local(z.DepartureTime) || local(z.ScheduledDate);
      if (!at) continue;
      const date = at.slice(0, 10);
      legs.push({
        key: `${route.kind}|${date}|${z.TourId}|${legs.filter((l) => l.kind === route.kind && l.date === date).length}`,
        kind: route.kind, date, time: at.slice(11, 16), tourId: Number(z.TourId), ref, short: shortRef(ref), office,
        group: groupName(office), leader: info.leader, pax: info.pax, place: route.place,
        transport: z.IsTransportRequired !== false,
      });
    }
  }
  return { legs, info };
}
