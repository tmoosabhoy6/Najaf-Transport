/// <reference types="@cloudflare/workers-types" />
/**
 * Najaf Transport Worker. Serves the web app behind a sign-in, its API, and a once-a-minute sync:
 * NKERP (arrivals, departures, Karbala transfers, Atraf) and NJF - 26 → live flight times → vehicle plan → (optional) Google Sheet.
 * Past days are kept as day records, so they can be opened, searched and billed after NKERP and the board move on.
 * All state lives in one SQLite-backed Durable Object.
 */
import { DurableObject } from 'cloudflare:workers';
import { accountRows, type AccountDay } from '../shared/accounts.ts';
import { cleanBarnamajDay } from '../shared/barnamaj.ts';
import {
  diffMin, fleetTypes, flightKey, flightNumber, groupName, legSeats, plan, rekeyTransfers, shortRef, specOf, withTransferTimes, type LegSeats,
} from '../shared/plan.ts';
import { searchTours, type Move, type TourDoc } from '../shared/search.ts';
import { cleanAnswers, cleanForm, tourOf } from '../shared/feedback.ts';
import { cleanPackets, packetsOf, stockUse } from '../shared/vajba.ts';
import {
  ACCOUNT_COLUMNS, DEFAULT_SETTINGS, EMPTY_EDITS, FILE_SECTIONS, KINDS, ROLES, VEHICLE_ICONS, type BoardState, type CarBooking, type DayRecord, type DayView,
  type Edits, type FeedbackForm, type FeedbackResponse, type FileSection, type FleetSpec, type FlightStatus, type Kind, type Leg, type LinkedFile, type Me,
  type Role, type Settings, type StockItem, type SyncEvent, type SyncState, type TourInfo, type User, type VajbaLedger, type Wave,
} from '../shared/types.ts';
import {
  allowed, appLogin, checkPassword, vajbaMay, clearCookie, hashPassword, hashToken, newToken, headerShape, parseLoginHeader, testKeyOk, readCookie, seal, SESSION_DAYS, setCookie, unseal,
  type Session, type StoredLogin, type StoredUser,
} from './auth.ts';
import { deskCar, deskDates, deskLegs, mergeLists, strayKinds, waveFor, type DeskAlloc, type DeskExport } from './desk.ts';
import { checkFlight } from './flights.ts';
import { Sheets } from './google.ts';
import { atrafFromDetail, legsFromList, Nkerp, NkerpError, type ListName } from './nkerp.ts';
import { NJF_RANGES, parseNjf, readNjfByLink, type TourRef } from './njf.ts';
import { EMPTY_SHEET, ensureLayout, readBack, TABS, writeAll, type SheetMemory } from './sheet.ts';
// @ts-expect-error: a Text module (wrangler rule), the built web app
import APP from '../dist/app.html';

interface Env {
  TRANSPORT: DurableObjectNamespace<Transport>;
  /** The Najaf desk app (najaf-desk Worker), read once to bring its lists, past days, bookings and logins here. */
  DESK?: DurableObjectNamespace;
  APP_SECRET?: string;
  APP_LOGINS?: string;
  /** "<sha256 of the test key>.<expires ms>": see testKeyOk. Unset = no test key. */
  TEST_KEY?: string;
  ALLOWED_LOGINS?: string;
  GOOGLE_SERVICE_ACCOUNT_JSON?: string;
  SHEET_ID: string;
  NJF_SHEET_ID: string;
  NJF_GID: string;
}

interface ListCache { legs: Leg[]; at: number }
interface NjfCache { legs: Leg[]; dates: string[]; problems: string[]; at: number }
interface TourRecord extends TourInfo {
  atraf: Leg[];
  najafFrom?: string;
  najafTo?: string;
  lastSeenOn: string;       // latest movement date seen in any list
}
interface DeskMaps { ids: Record<string, string>; drivers: Record<string, { name: string; phone?: string }> }

const DAY = 86_400_000;
const localNow = (t = Date.now()) => new Date(t + 3 * 3600_000).toISOString().slice(0, 16);
const today = (t = Date.now()) => localNow(t).slice(0, 10);
const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10);
const range = (from: string, to: string) => { const out: string[] = []; for (let d = from; d <= to && out.length < 800; d = addDays(d, 1)) out.push(d); return out; };
const isDate = (d: unknown): d is string => typeof d === 'string' && /^\d{4}-\d\d-\d\d$/.test(d);
const SYSTEM: Me = { user: 'sync', name: 'Sync', admin: true, role: 'admin' };
/** A user's role: kept on the user, or (users made before roles) admin / desk from the admin tick. */
const roleOf = (u: { role?: Role; admin: boolean }): Role => (u.role && ROLES.includes(u.role) ? u.role : u.admin ? 'admin' : 'desk');
const LIST_NAMES: ListName[] = ['arrival', 'departure', 'transfer'];

const SEED_STOCK = (on: string): StockItem[] => [
  ['Water bottle', 'bottles'], ['Juice', 'packs'], ['Biscuits', 'packs'], ['Dates', 'packs'], ['Cake', 'pieces'], ['Tissue pack', 'packs'],
].map(([name, unit], i) => ({ id: `V${i + 1}`, name, unit, perPacket: 1, counted: 0, countedOn: on, received: 0, reorderDays: 3 }));

async function pool<T>(items: T[], n: number, fn: (x: T) => Promise<void>) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) await fn(items[i++]); }));
}

const tourInfo = (r: TourRecord | undefined, l: Leg, people = true): TourInfo => r
  ? { tourId: r.tourId, ref: r.ref, short: r.short, office: r.office, group: r.group, leader: r.leader, pax: r.pax,
    ...(people ? { people: r.people, peopleAt: r.peopleAt } : {}), detailAt: r.detailAt }
  : { tourId: l.tourId, ref: l.ref, short: l.short, office: l.office, group: l.group, leader: l.leader, pax: l.pax };

/** Stored values the board's plan is worked out from: writing any of them plans the board again. */
const PLAN_INPUTS = new Set(['lists', 'njf', 'tours', 'edits', 'settings', 'stock']);

const daySettings = (s: Settings): DayRecord['settings'] => ({
  fleet: s.fleet, waveMinutes: s.waveMinutes, vajbaKinds: s.vajbaKinds, staffPerVehicle: s.staffPerVehicle,
  infantsTakeSeat: s.infantsTakeSeat, pickupLead: s.pickupLead, arrivalMeet: s.arrivalMeet, routes: s.routes,
});

export class Transport extends DurableObject<Env> {
  private sql: SqlStorage;
  private cache = new Map<string, unknown>();
  private nkerp: Nkerp;
  private cred: { id: string; password: string } | null = null;
  private sheets: Sheets | null = null;
  private njfSheets: Sheets | null = null;
  private running: Promise<unknown> | null = null;
  private sheetLock: Promise<unknown> = Promise.resolve();
  private fails = new Map<string, { n: number; until: number }>();
  /** Bumped by every write to a PLAN_INPUTS value; the board's plan is kept until it or the day changes. */
  private planRev = 0;
  private planned: { key: string; legs: Leg[]; info: Record<string, TourInfo>; derived: ReturnType<typeof plan> } | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS kv (key TEXT NOT NULL, part INTEGER NOT NULL, value TEXT NOT NULL, PRIMARY KEY (key, part))');
    // files uploaded to the app, in parts under SQLite's row limit
    this.sql.exec('CREATE TABLE IF NOT EXISTS blobs (id TEXT NOT NULL, part INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY (id, part))');
    this.nkerp = new Nkerp(() => this.cred);
  }

  /* ---------- storage (JSON values, chunked under SQLite's row limit) ---------- */

  private get<T>(key: string, fallback: T): T {
    if (this.cache.has(key)) return this.cache.get(key) as T;
    const parts = this.sql.exec<{ value: string }>('SELECT value FROM kv WHERE key = ? ORDER BY part', key).toArray();
    const v = parts.length ? JSON.parse(parts.map((p) => p.value).join('')) : fallback;
    this.cache.set(key, v);
    return v as T;
  }

  private put(key: string, value: unknown) {
    this.cache.set(key, value);
    if (PLAN_INPUTS.has(key)) this.planRev++;
    const s = JSON.stringify(value);
    this.ctx.storage.transactionSync(() => {
      this.sql.exec('DELETE FROM kv WHERE key = ?', key);
      for (let i = 0; i * 500_000 < s.length; i++) this.sql.exec('INSERT INTO kv (key, part, value) VALUES (?, ?, ?)', key, i, s.slice(i * 500_000, (i + 1) * 500_000));
    });
  }

  private log(level: SyncEvent['level'], text: string) {
    const log = this.get<SyncEvent[]>('log', []);
    log.unshift({ at: Date.now(), level, text });
    this.put('log', log.slice(0, 300));
  }

  private stock() { return this.get<StockItem[] | null>('stock', null) ?? SEED_STOCK(today()); }

  private settings(): Settings {
    const s = this.get<Partial<Settings>>('settings', {});
    return {
      ...DEFAULT_SETTINGS, ...s, fleet: s.fleet && Object.keys(s.fleet).length ? s.fleet : DEFAULT_SETTINGS.fleet,
      vajbaPackets: packetsOf(s, this.stock()), vajbaPacketByKind: s.vajbaPacketByKind ?? {},
      whatsapp: { ...DEFAULT_SETTINGS.whatsapp, ...(s.whatsapp ?? {}) },
      transferTimes: s.transferTimes ?? DEFAULT_SETTINGS.transferTimes,
      dukhuliya: s.dukhuliya ?? DEFAULT_SETTINGS.dukhuliya,
      columns: { hidden: s.columns?.hidden ?? DEFAULT_SETTINGS.columns.hidden, custom: s.columns?.custom ?? [] },
    };
  }

  private edits(): Edits {
    const e = this.get<Partial<Edits>>('edits', {});
    return { ...EMPTY_EDITS, ...e, hotels: e.hotels ?? {}, tourPhones: e.tourPhones ?? {} } as Edits;
  }

  private tours() { return this.get<Record<string, TourRecord>>('tours', {}); }
  private users() { return this.get<Record<string, StoredUser>>('users', {}); }
  private dayIndex() { return this.get<Record<string, { source: DayRecord['source']; savedAt: number }>>('dayIndex', {}); }

  private sheetClient() {
    if (!this.sheets && this.env.GOOGLE_SERVICE_ACCOUNT_JSON && this.env.SHEET_ID) {
      this.sheets = new Sheets(JSON.parse(this.env.GOOGLE_SERVICE_ACCOUNT_JSON), this.env.SHEET_ID);
    }
    return this.sheets;
  }

  /* ---------- sign-in ---------- */

  /** Header sign-in checked recently: hash of the header → who, until when (so each request needs no password hash). */
  private headerLogins = new Map<string, { user: string; name: string; role: Role; kind: NonNullable<Session['kind']>; until: number }>();

  /**
   * Sign-in by request header, for automated testing: X-Login-Token: "user:password", any login the sign-in
   * form takes (a user from Settings → Users, an APP_LOGINS entry, or an NKERP login), with the same access.
   * Checked like the form, wrong tries included; a login that passed is remembered for ten minutes.
   */
  /** Why a request's header sign-in was refused, told back in its 401 (never which part of the login was wrong). */
  private headerWhy = new WeakMap<Request, 'format' | 'wait' | 'refused' | 'nkerp'>();
  /** For a value that could not be read: its length and marks, never its letters or digits (see headerShape). */
  private headerLook = new WeakMap<Request, ReturnType<typeof headerShape>>();

  private async headerSession(req: Request): Promise<Session | null> {
    // the value as typed, without spaces around it or a word such as "Bearer" a secrets form may put first, or base64 as "Basic" sends it
    const testKey = req.headers.get('x-test-key');
    if (testKey?.trim()) return this.testKeySession(req, testKey);
    const header = req.headers.get('x-login-token');
    if (!header?.trim()) return null;
    const login = parseLoginHeader(header);
    if (!login) { this.headerWhy.set(req, 'format'); this.headerLook.set(req, headerShape(header)); return null; }
    const { id, password, raw } = login;
    const key = await hashToken(raw);
    const now = Date.now();
    let hit = this.headerLogins.get(key);
    if (!(hit && hit.until > now)) {
      const ip = req.headers.get('cf-connecting-ip') ?? 'local';
      const f = this.fails.get(ip);
      if (f && f.n >= 8 && f.until > now) { this.headerWhy.set(req, 'wait'); return null; }
      const who = await this.checkLogin(id, password);
      if (who === 'unreachable') { this.headerWhy.set(req, 'nkerp'); return null; }
      if (!who) {
        this.headerWhy.set(req, 'refused');
        const x = f && f.until > now ? f : { n: 0, until: now + 15 * 60_000 };
        x.n++; this.fails.set(ip, x);
        return null;
      }
      hit = { ...who, until: now + 10 * 60_000 };
      this.headerLogins.set(key, hit);
    }
    // a user taken out of Settings → Users is refused at once
    const u = hit.kind === 'user' ? this.users()[hit.user.toLowerCase()] : undefined;
    if (hit.kind === 'user' && !u) { this.headerWhy.set(req, 'refused'); return null; }
    const role = u ? roleOf(u) : hit.role;
    return { user: hit.user, name: hit.name, admin: role === 'admin', role, kind: hit.kind, at: now, exp: now + DAY };
  }

  /** Sign-in by the test key (X-Test-Key): an admin named "Claude (testing)", wrong tries counted like the form's. */
  private testKeyUsed = '';
  private async testKeySession(req: Request, key: string): Promise<Session | null> {
    const now = Date.now();
    const ip = req.headers.get('cf-connecting-ip') ?? 'local';
    const f = this.fails.get(ip);
    if (f && f.n >= 8 && f.until > now) { this.headerWhy.set(req, 'wait'); return null; }
    if (!(await testKeyOk(key, this.env.TEST_KEY, now))) {
      this.headerWhy.set(req, 'refused');
      const x = f && f.until > now ? f : { n: 0, until: now + 15 * 60_000 };
      x.n++; this.fails.set(ip, x);
      return null;
    }
    // said once in the sync log for each key, so the desk can see when the test key was used
    const stamp = (this.env.TEST_KEY ?? '').slice(0, 12);
    if (this.testKeyUsed !== stamp) { this.testKeyUsed = stamp; this.log('info', 'Claude signed in with the test key to check the app'); }
    return { user: 'claude-test', name: 'Claude (testing)', admin: true, role: 'admin', kind: 'app', at: now, exp: now + DAY };
  }

  /** Is this a login the sign-in form would take? Without starting a session or counting wrong tries. */
  private async checkLogin(id: string, password: string): Promise<{ user: string; name: string; role: Role; kind: NonNullable<Session['kind']> } | 'unreachable' | null> {
    const u = this.users()[id.toLowerCase()];
    if (u) return (await checkPassword(u, password)) ? { user: u.id, name: u.name, role: roleOf(u), kind: 'user' } : null;
    const appName = appLogin(id, password, this.env.APP_LOGINS);
    if (appName) return { user: id, name: appName, role: 'admin', kind: 'app' };
    if (!allowed(id, this.env.ALLOWED_LOGINS)) return null;
    // an NKERP login the app keeps (sealed) for the sync: compared here, so NKERP is not asked each time
    const kept = this.get<Record<string, StoredLogin>>('logins', {})[id.toLowerCase()];
    if (kept && !kept.failedAt && (await unseal(kept.secret, this.env.APP_SECRET)) === password) return { user: kept.id, name: kept.id, role: 'admin', kind: 'nkerp' };
    try {
      const who = await new Nkerp(() => ({ id, password })).verify();
      return { user: id, name: who.name || id, role: 'admin', kind: 'nkerp' };
    } catch (e) { return e instanceof NkerpError && e.badLogin ? null : 'unreachable'; }
  }

  private async session(req: Request): Promise<Session | null> {
    const token = readCookie(req);
    if (!token) return this.headerSession(req);
    const s = this.get<Record<string, Session>>('sessions', {})[await hashToken(token)];
    if (!s || s.exp < Date.now()) return null;
    // an app user removed in Settings is signed out at once
    const u = this.users()[s.user.toLowerCase()];
    if (s.kind === 'user' && !u) return null;
    // so is anyone whose APP_LOGINS entry was taken out
    if (s.kind === 'app' && !(this.env.APP_LOGINS ?? '').split(',').some((e) => e.split(':')[0]?.trim().toLowerCase() === s.user.toLowerCase())) return null;
    const role = u ? roleOf(u) : s.role ?? (s.admin ? 'admin' : 'desk');
    return { ...s, role, admin: role === 'admin' };
  }

  private async startSession(user: string, name: string, role: Role, kind: Session['kind']) {
    const token = newToken();
    const sessions = this.get<Record<string, Session>>('sessions', {});
    for (const [k, s] of Object.entries(sessions)) if (s.exp < Date.now()) delete sessions[k];
    const admin = role === 'admin';
    sessions[await hashToken(token)] = { user, name, admin, role, kind, at: Date.now(), exp: Date.now() + SESSION_DAYS * DAY };
    this.put('sessions', sessions);
    this.log('info', `${name} signed in`);
    return json({ user, name, admin, role } satisfies Me, 200, { 'Set-Cookie': setCookie(token) });
  }

  /** The NKERP login the sync uses: the most recent one that still works. */
  private async loadCred() {
    if (this.cred) return;
    const logins = Object.values(this.get<Record<string, StoredLogin>>('logins', {})).filter((l) => !l.failedAt).sort((a, b) => b.at - a.at);
    for (const l of logins) {
      const password = await unseal(l.secret, this.env.APP_SECRET);
      if (password) { this.cred = { id: l.id, password }; this.nkerp.reset(); return; }
    }
  }

  private async login(req: Request, body: { id?: unknown; password?: unknown }) {
    const ip = req.headers.get('cf-connecting-ip') ?? 'local';
    const f = this.fails.get(ip);
    if (f && f.n >= 8 && f.until > Date.now()) return json({ error: 'Too many wrong tries. Wait 15 minutes and try again.', code: 'wait' }, 429);
    const id = txt(body.id, 80), password = typeof body.password === 'string' ? body.password.slice(0, 200) : '';
    if (!id || !password) return json({ error: 'Type your user name and password', code: 'empty' }, 400);
    const wrong = () => {
      const x = f && f.until > Date.now() ? f : { n: 0, until: Date.now() + 15 * 60_000 };
      x.n++; this.fails.set(ip, x);
    };
    // 1. an app user (Settings → Users)
    const u = this.users()[id.toLowerCase()];
    if (u) {
      if (!(await checkPassword(u, password))) { wrong(); return json({ error: 'Wrong user name or password', code: 'wrong' }, 401); }
      this.fails.delete(ip);
      return this.startSession(u.id, u.name, roleOf(u), 'user');
    }
    // 2. an app-only login kept as a secret (APP_LOGINS)
    const appName = appLogin(id, password, this.env.APP_LOGINS);
    if (appName) { this.fails.delete(ip); return this.startSession(id, appName, 'admin', 'app'); }
    // 3. an NKERP login: checked against NKERP, then kept (sealed) for the once-a-minute sync
    if (!allowed(id, this.env.ALLOWED_LOGINS)) return json({ error: 'This user may not open Najaf Transport', code: 'denied' }, 403);
    let who: { user: string; name: string };
    try { who = await new Nkerp(() => ({ id, password })).verify(); }
    catch (e) {
      if (e instanceof NkerpError && e.badLogin) { wrong(); return json({ error: 'Wrong user name or password', code: 'wrong' }, 401); }
      return json({ error: `NKERP could not be reached: ${(e as Error).message}`, code: 'nkerp' }, 502);
    }
    this.fails.delete(ip);
    const logins = this.get<Record<string, StoredLogin>>('logins', {});
    logins[id.toLowerCase()] = { id, secret: await seal(password, this.env.APP_SECRET), at: Date.now() };
    this.put('logins', logins);
    this.cred = { id, password };
    this.nkerp.reset();
    if (!this.get<SyncState>('sync', {}).nkerpOk) this.ctx.waitUntil(this.tick(true));
    return this.startSession(id, who.name || id, 'admin', 'nkerp');
  }

  /* ---------- the board ---------- */

  /** Every movement NKERP and NJF - 26 have for these dates; Karbala transfers at the desk's fixed times (or NKERP's, with raw). */
  private liveLegs(from: string, to: string, times: Settings['transferTimes'] | null = this.settings().transferTimes): Leg[] {
    const lists = this.get<Record<string, ListCache>>('lists', {});
    const legs: Leg[] = [];
    for (const [k, v] of Object.entries(lists)) {
      const date = k.split('/')[0];
      if (date >= from && date <= to) legs.push(...(times ? withTransferTimes(v.legs, times) : v.legs));
    }
    // Atraf: NJF - 26 for every date it has a block for (live dates, clocks and pax); NKERP only beyond it
    const njf = this.get<NjfCache | null>('njf', null);
    const njfDates = new Set(njf?.dates ?? []);
    for (const l of njf?.legs ?? []) if (l.date >= from && l.date <= to) legs.push(l);
    for (const tour of Object.values(this.tours())) for (const l of tour.atraf) if (l.date >= from && l.date <= to && !njfDates.has(l.date)) legs.push(l);
    return legs.sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time) || a.kind.localeCompare(b.kind) || a.short.localeCompare(b.short));
  }

  /**
   * The Karbala transfer times changed (Settings, or this version's first run): move what the desk set on the old
   * pick-ups to the pick-ups at the new time, so vehicles, drivers and vouchers stay with their tours.
   */
  private applyTransferTimes() {
    const s = this.settings();
    const want = JSON.stringify(s.transferTimes ?? {});
    const was = this.get<string | null>('transferTimesApplied', null);
    if (was === want) return;
    const t = today();
    const raw = this.liveLegs(addDays(t, -1), addDays(t, s.daysAhead), null);
    const before = withTransferTimes(raw, was ? JSON.parse(was) : {});
    const after = withTransferTimes(raw, s.transferTimes);
    const { edits, moved } = rekeyTransfers(before, after, this.tours(), this.edits(), s);
    if (moved) {
      this.put('edits', edits);
      this.log('info', `Karbala transfers now at ${s.transferTimes.fromKarbala || 'NKERP time'} (to Najaf) and ${s.transferTimes.toKarbala || 'NKERP time'} (to Karbala); vehicles and drivers of ${moved} pick-ups moved with them`);
    }
    this.put('transferTimesApplied', want);
  }

  board(me: Me = SYSTEM): BoardState & { derived: ReturnType<typeof plan> } {
    this.applyTransferTimes();
    const s = this.settings();
    const t = today();
    const from = addDays(t, -1), to = addDays(t, s.daysAhead);
    const edits = this.edits();
    // planning is the costly part and every open board asks every 15 seconds: plan again only after its inputs change
    const key = `${t}|${this.planRev}`;
    if (this.planned?.key !== key) {
      const legs = this.liveLegs(from, to);
      const tours = this.tours();
      const info: Record<string, TourInfo> = {};
      for (const l of legs) info[String(l.tourId)] ??= tourInfo(tours[String(l.tourId)], l);
      this.planned = { key, legs, info, derived: plan({ legs, tours, edits, settings: s }) };
    }
    const { legs, info, derived } = this.planned;
    const ledger = this.get<Record<string, number>>('vajbaLedger', {});
    const sheet = Boolean(this.env.GOOGLE_SERVICE_ACCOUNT_JSON && this.env.SHEET_ID);
    return {
      now: Date.now(), today: t, legs, waves: derived.waves, tours: info, flights: this.get('flights', {}), edits, settings: s,
      cars: this.get<CarBooking[]>('cars', []), stock: this.stock(),
      vajbaByDate: { ...ledger, ...derived.vajbaByDate }, vajbaLedger: this.get<VajbaLedger>('vajbaKinds', {}),
      files: this.get<LinkedFile[]>('files', []), firstSeen: this.get('firstSeen', {}),
      sync: { ...this.get<SyncState>('sync', {}), running: Boolean(this.running), syncUser: this.cred?.id,
        importedAt: this.get<number>('imported', 0) || undefined,
        sheetUrl: sheet ? `https://docs.google.com/spreadsheets/d/${this.env.SHEET_ID}/edit` : undefined },
      log: this.get<SyncEvent[]>('log', []).slice(0, 80),
      history: Object.keys(this.dayIndex()).filter((d) => d < from).sort().reverse(),
      me,
      derived,
    };
  }

  /* ---------- past days ---------- */

  private saveDay(r: DayRecord) {
    const idx = this.dayIndex();
    this.put(`day:${r.date}`, r);
    idx[r.date] = { source: r.source, savedAt: r.savedAt };
    this.put('dayIndex', idx);
  }

  private dayRecord(date: string) { return this.dayIndex()[date] ? this.get<DayRecord | null>(`day:${date}`, null) : null; }

  /** A past day planned again from its record, with today's edits (so a voucher or price typed later shows) and lists. */
  dayView(date: string, edits = this.edits(), s = this.settings()): DayView | null {
    const rec = this.dayRecord(date);
    if (!rec) return null;
    const settings: Settings = { ...s, ...rec.settings, fleet: { ...rec.settings.fleet, ...s.fleet }, routes: s.routes };
    const seats: Record<string, LegSeats> = {};
    for (const [k, v] of Object.entries(rec.seats)) if (!edits.legs[k]) seats[k] = v;
    const p = plan({ legs: rec.legs, tours: rec.tours, edits, settings, seats });
    return { date, legs: rec.legs, waves: p.waves, tours: rec.tours, seatsByLeg: p.seatsByLeg, source: rec.source };
  }

  /** Keep yesterday (as the board last planned it) and older NKERP days the backfill read, so they outlive the lists. */
  private snapshot() {
    const t = today();
    const idx = this.dayIndex();
    const lists = this.get<Record<string, ListCache>>('lists', {});
    const s = this.settings();
    const edits = this.edits();
    const tours = this.tours();
    const dates = new Set([addDays(t, -1)]);
    for (const k of Object.keys(lists)) {
      const d = k.split('/')[0];
      if (d < addDays(t, -1) && !idx[d] && LIST_NAMES.every((x) => lists[`${d}/${x}`])) dates.add(d);
    }
    for (const d of dates) {
      if (idx[d]?.source === 'desk') continue;   // the desk app's own record of that day stays
      const legs = this.liveLegs(d, d);
      if (!legs.length) continue;
      const info: Record<string, TourInfo> = {};
      const seats: DayRecord['seats'] = {};
      for (const l of legs) {
        info[String(l.tourId)] ??= tourInfo(tours[String(l.tourId)], l, false);
        seats[l.key] = legSeats(l, tours[String(l.tourId)], edits, s);
      }
      const rec: DayRecord = { date: d, legs, tours: info, seats, settings: daySettings(s), source: 'plan', savedAt: Date.now() };
      const old = this.dayRecord(d);
      if (old && JSON.stringify([old.legs, old.seats]) === JSON.stringify([rec.legs, rec.seats])) continue;
      this.saveDay(rec);
    }
  }

  /* ---------- the desk app's data, brought over once ---------- */

  /** Once: take out fleet kinds the first import made from the desk's name boards (no seats, never used). */
  private dropStrayKinds() {
    if (this.get<number>('fleetFix', 0)) return;
    const s = this.settings(), e = this.edits();
    const used = new Set<string>([
      ...Object.values(e.vehicles).map((v) => v.type).filter(Boolean) as string[],
      ...Object.values(e.waves).flatMap((w) => Object.keys(w.count ?? {})),
      ...this.get<CarBooking[]>('cars', []).map((c) => c.vehicle).filter(Boolean) as string[],
    ]);
    const drop = strayKinds(s, used, new Set(Object.keys(DEFAULT_SETTINGS.fleet)));
    if (drop.length) {
      const fleet = { ...s.fleet };
      for (const id of drop) delete fleet[id];
      const routes = s.routes.map((r) => ({ ...r, prices: Object.fromEntries(Object.entries(r.prices).filter(([k]) => fleet[k])) }));
      this.put('settings', { ...s, fleet, routes });
      this.log('info', `Took out ${drop.length} entries brought over as vehicle kinds that are name boards, not vehicles`);
    }
    this.put('fleetFix', Date.now());
  }

  private async importFromDesk() {
    if (!this.env.DESK || this.get<number>('imported', 0)) return;
    const stub = this.env.DESK.getByName('najaf') as unknown as { exportForTransport(): Promise<DeskExport> };
    const d = await stub.exportForTransport();
    const t = today();
    const { settings, added, ids } = mergeLists(this.settings(), d.masters);
    this.put('settings', settings);
    const edits = this.edits();
    for (const [code, hotel] of Object.entries(d.tourHotels ?? {})) if (hotel && !edits.hotels[code]) edits.hotels[code] = hotel;
    this.put('edits', edits);

    // the same people sign in here: NKERP logins (also used by the sync) and the app-only logins
    const logins = this.get<Record<string, StoredLogin>>('logins', {});
    for (const l of d.logins ?? []) {
      if (logins[l.id.toLowerCase()]) continue;
      logins[l.id.toLowerCase()] = { id: l.id, secret: await seal(l.password, this.env.APP_SECRET), at: l.at, ...(l.failed ? { failedAt: Date.now() } : {}) };
    }
    this.put('logins', logins);
    const users = this.users();
    for (const a of d.appLogins ?? []) {
      if (users[a.id.toLowerCase()]) continue;
      users[a.id.toLowerCase()] = { id: a.id, name: a.name, admin: true, ...(await hashPassword(a.password)), createdAt: Date.now(), by: 'Najaf desk app' };
    }
    this.put('users', users);
    this.headerLogins.clear();

    // past days
    const codeToId = new Map<string, number>();
    for (const v of Object.values(d.lists ?? {})) for (const list of Object.values(v.rows)) for (const r of list ?? []) if (r.tourId) codeToId.set(r.code, r.tourId);
    for (const r of Object.values(this.tours())) if (!codeToId.has(r.short)) codeToId.set(r.short, r.tourId);
    let days = 0;
    for (const date of deskDates(d)) {
      if (date >= addDays(t, -1)) continue;
      const { legs, skip } = deskLegs(date, d, (c) => codeToId.get(c));
      if (!legs.length) continue;
      const tours: Record<string, TourInfo> = {};
      const seats: DayRecord['seats'] = {};
      for (const l of legs) {
        tours[String(l.tourId)] ??= tourInfo(undefined, l);
        const sk = skip[l.key] ?? 0;
        seats[l.key] = l.transport
          ? { seats: Math.max(0, l.pax - sk), privatePax: 0, skipped: sk, infants: 0, own: 0, perPerson: false }
          : { seats: 0, privatePax: 0, skipped: 0, infants: 0, own: l.pax, perPerson: false };
      }
      this.saveDay({ date, legs, tours, seats, settings: daySettings(settings), source: 'desk', savedAt: Date.now() });
      days++;
    }

    // vehicles it booked: private cars become car bookings; the rest go on their pick-ups
    const drivers: DeskMaps['drivers'] = {};
    for (const x of d.masters.drivers ?? []) drivers[x.id] = { name: x.name, phone: x.phone };
    this.put('deskMaps', { ids, drivers } satisfies DeskMaps);
    const cars = this.get<CarBooking[]>('cars', []);
    const pending: DeskAlloc[] = [];
    for (const a of d.allocs ?? []) {
      if (!a.job.startsWith('private|')) { pending.push(a); continue; }
      const c = deskCar(a, ids[a.vehicle] ?? a.vehicle, drivers[a.driver]);
      if (!cars.some((x) => x.id === c.id)) cars.push(c);
    }
    this.put('cars', cars);
    this.put('pendingAllocs', pending);
    this.put('imported', Date.now());
    this.log('info', `Brought over from the Najaf desk app: ${days} past days, ${d.allocs?.length ?? 0} booked vehicles, `
      + `${Object.keys(d.tourHotels ?? {}).length} tour hotels, ${added.length} list entries, ${(d.logins?.length ?? 0) + (d.appLogins?.length ?? 0)} logins`);
    this.placeAllocs();
  }

  /** Put the desk app's booked vehicles on this app's pick-ups (fixed vehicle mix, driver, price, voucher, nida). */
  private placeAllocs() {
    const pending = this.get<DeskAlloc[]>('pendingAllocs', []);
    if (!pending.length) return;
    const t = today();
    const s = this.settings();
    const edits = this.edits();
    const maps = this.get<DeskMaps>('deskMaps', { ids: {}, drivers: {} });
    const live = this.board().waves;
    const lists = this.get<Record<string, ListCache>>('lists', {});
    const byWave = new Map<string, DeskAlloc[]>();
    const left: DeskAlloc[] = [];
    let dropped = 0;
    const views = new Map<string, Wave[]>();
    for (const a of pending) {
      const date = isDate(a.job.split('|')[1]) ? a.job.split('|')[1] : a.date;
      let waves: Wave[];
      if (date < addDays(t, -1)) {
        if (!views.has(date)) views.set(date, this.dayView(date, edits, s)?.waves ?? []);
        waves = views.get(date)!;
      } else waves = live.filter((w) => w.date === date);
      const key = waveFor(a, waves);
      if (key) (byWave.get(key) ?? byWave.set(key, []).get(key)!).push(a);
      else if (date >= addDays(t, -1) && !LIST_NAMES.every((x) => lists[`${date}/${x}`])) left.push(a);   // its day is not read yet
      else dropped++;
    }
    for (const [key, allocs] of byWave) {
      const count: Record<string, number> = { ...(edits.waves[key]?.count ?? {}) };
      for (const a of allocs) { const ty = maps.ids[a.vehicle] ?? a.vehicle; count[ty] = (count[ty] || 0) + Math.max(1, a.qty || 1); }
      edits.waves[key] = { ...edits.waves[key], count };
      const slots: Record<string, number[]> = {};
      let n = 0;
      for (const ty of [...fleetTypes(s), ...Object.keys(count).filter((x) => !s.fleet[x])]) for (let i = 0; i < (count[ty] || 0); i++) (slots[ty] ??= []).push(++n);
      for (const a of allocs) {
        const ty = maps.ids[a.vehicle] ?? a.vehicle;
        for (let q = 0; q < Math.max(1, a.qty || 1); q++) {
          const slot = (slots[ty] ?? []).find((x) => !edits.vehicles[`${key}#${x}`]);
          if (!slot) break;
          const drv = maps.drivers[a.driver];
          edits.vehicles[`${key}#${slot}`] = clean({
            driver: drv?.name, driverPhone: drv?.phone, price: a.price ?? undefined, voucher: a.voucher, route: a.route,
            nida: a.nida || undefined, allotted: a.bags ? 0 : undefined, notes: a.note,
          });
        }
      }
    }
    this.put('edits', edits);
    this.put('pendingAllocs', left);
    if (byWave.size || dropped) this.log('info', `Desk app bookings placed on ${byWave.size} pick-ups${dropped ? `, ${dropped} had no matching pick-up` : ''}`);
  }

  /* ---------- sync ---------- */

  tick(force = false) {
    if (this.running) return this.running;
    this.running = this.sync(force).finally(() => { this.running = null; });
    return this.running;
  }

  private async sync(force: boolean) {
    const started = Date.now();
    const status = this.get<SyncState>('sync', {});
    status.lastRun = started;
    const problems: string[] = [];
    try { await this.importFromDesk(); this.dropStrayKinds(); }
    catch (e) { problems.push(`Desk app import: ${(e as Error).message}`); }
    await this.loadCred();
    try { await this.pullNkerp(force); status.nkerpOk = Date.now(); }
    catch (e) {
      if (e instanceof NkerpError && e.badLogin && this.cred) {
        const logins = this.get<Record<string, StoredLogin>>('logins', {});
        const l = logins[this.cred.id.toLowerCase()];
        if (l) { l.failedAt = Date.now(); this.put('logins', logins); }
        this.log('warn', `NKERP no longer accepts the login of ${this.cred.id}; the sync uses the next sign-in`);
        this.cred = null;
      }
      problems.push(`NKERP: ${(e as Error).message}`);
    }
    try { await this.pullNjf(); status.njfOk = Date.now(); }
    catch (e) { problems.push(`NJF - 26: ${(e as Error).message}`); }
    try { await this.pullFlights(force); status.flightsOk = Date.now(); }
    catch (e) { problems.push(`Flights: ${(e as Error).message}`); }
    try { this.placeAllocs(); this.snapshot(); }
    catch (e) { problems.push(`Past days: ${(e as Error).message}`); }
    this.recordVajba();
    if (this.sheetClient()) {
      try { await this.syncSheet(force); status.sheetOk = Date.now(); }
      catch (e) { problems.push(`Sheet: ${(e as Error).message}`); }
    }
    status.error = problems.join(' · ') || undefined;
    if (!problems.length) status.lastOk = Date.now();
    status.ms = Date.now() - started;
    this.put('sync', status);
    const lastErr = this.get<string>('lastError', '');
    if (problems.length && problems.join() !== lastErr) this.log('error', problems.join(' · '));
    if (!problems.length && lastErr) this.log('info', 'Sync recovered');
    this.put('lastError', problems.join());
  }

  private async pullNkerp(force: boolean) {
    const s = this.settings();
    const t = today();
    const lists = this.get<Record<string, ListCache>>('lists', {});
    const now = Date.now();
    const future = range(addDays(t, -1), addDays(t, s.daysAhead));
    const backfill = range(addDays(t, -30), addDays(t, -2));
    type Job = { date: string; list: ListName; due: number; first?: boolean };
    const jobs: Job[] = [];
    for (const date of future) for (const list of LIST_NAMES) {
      const age = now - (lists[`${date}/${list}`]?.at ?? 0);
      const every = date === t || date === addDays(t, 1) ? 0 : date <= addDays(t, 3) ? 4 * 60_000 : 15 * 60_000;
      if (force || age >= every) jobs.push({ date, list, due: age - every, first: every === 0 });
    }
    const idx = this.dayIndex();
    for (const date of backfill) for (const list of LIST_NAMES) {
      if (idx[date]?.source === 'desk') continue;   // the desk app's record of the day is kept as it is
      const age = now - (lists[`${date}/${list}`]?.at ?? 0);
      if (age >= 12 * 3600_000) jobs.push({ date, list, due: age - 12 * 3600_000 - 1e12 }); // after the window's own lists
    }
    jobs.sort((a, b) => Number(Boolean(b.first)) - Number(Boolean(a.first)) || b.due - a.due); // today and tomorrow every minute
    const picked = jobs.slice(0, force ? 60 : 24);
    const known = new Set(Object.keys(lists));
    const firstSeen = this.get<Record<string, number>>('firstSeen', {});
    const booted = Object.keys(firstSeen).length > 0;
    const fresh: Leg[] = [];
    await pool(picked, 6, async (j) => {
      const rows = await this.nkerp.list(j.list, j.date);
      const legs = legsFromList(j.list, j.date, rows);
      lists[`${j.date}/${j.list}`] = { legs, at: Date.now() };
    });
    // forget old days (their records stay)
    for (const k of Object.keys(lists)) if (k.split('/')[0] < addDays(t, -31)) delete lists[k];
    this.put('lists', lists);

    // tour registry from every list
    const tours = this.tours();
    for (const [k, v] of Object.entries(lists)) {
      const date = k.split('/')[0];
      const wasRead = known.has(k);
      for (const l of v.legs) {
        const r = (tours[String(l.tourId)] ??= { tourId: l.tourId, ref: l.ref, short: l.short, office: l.office, group: l.group,
          leader: l.leader, pax: l.pax, atraf: [], lastSeenOn: date });
        if (date > r.lastSeenOn) r.lastSeenOn = date;
        if (l.kind === 'arrival' || l.kind === 'fromKarbala') r.pax = Math.max(r.pax, l.pax);
        if (date >= addDays(t, -1) && !firstSeen[l.key]) {
          firstSeen[l.key] = Date.now();
          if (booted && wasRead && date >= t) fresh.push(l);
        }
      }
    }

    // tour details (Atraf schedule, Najaf stay) for tours that may be in Najaf in the window
    const end = addDays(t, s.daysAhead);
    const njfDates = new Set(this.get<NjfCache | null>('njf', null)?.dates ?? []);
    const want = Object.values(tours).filter((r) => {
      if (r.najafTo && r.najafTo.slice(0, 10) < addDays(t, -1)) return false;
      if (r.najafFrom && r.najafFrom.slice(0, 10) > end) return false;
      return r.lastSeenOn >= addDays(t, -30);
    });
    const detailDue = want.filter((r) => force || now - (r.detailAt ?? 0) > 20 * 60_000)
      .sort((a, b) => (a.detailAt ?? 0) - (b.detailAt ?? 0)).slice(0, force ? 40 : 14);
    await pool(detailDue, 4, async (r) => {
      try {
        const { legs, info } = atrafFromDetail(await this.nkerp.tourDetail(r.tourId));
        r.atraf = legs.map((l) => ({ ...l, pax: info.pax || r.pax || l.pax, office: info.office || r.office,
          group: groupName(info.office || r.office), leader: info.leader || r.leader }));
        r.najafFrom = info.najafFrom; r.najafTo = info.najafTo;
        if (info.office) { r.office = info.office; r.group = groupName(info.office); }
        if (info.leader) r.leader = info.leader;
        if (info.pax) r.pax = info.pax;
        if (info.ref) { r.ref = info.ref; r.short = shortRef(info.ref); }
        const readBefore = Boolean(r.detailAt);
        r.detailAt = Date.now();
        for (const l of r.atraf) if (l.date >= t && !firstSeen[l.key]) { firstSeen[l.key] = Date.now(); if (booted && readBefore && !njfDates.has(l.date)) fresh.push(l); }
      } catch (e) { r.detailAt = Date.now() - 15 * 60_000; throw e; }
    }).catch((e) => this.log('warn', `Tour details: ${(e as Error).message}`));

    // the zaereen of tours moving in the window (for per-person General / Private / Not going, and search by name or ITS)
    const moving = new Set<number>();
    for (const [k, v] of Object.entries(lists)) if (k.split('/')[0] >= t && k.split('/')[0] <= end) v.legs.forEach((l) => moving.add(l.tourId));
    for (const r of Object.values(tours)) if (r.atraf.some((l) => l.date >= t && l.date <= end)) moving.add(r.tourId);
    for (const l of this.get<NjfCache | null>('njf', null)?.legs ?? []) if (l.tourId > 0 && l.date >= t && l.date <= end) moving.add(l.tourId);
    const peopleDue = [...moving].map((id) => tours[String(id)]).filter((r) => r && (force || now - (r.peopleAt ?? 0) > 60 * 60_000))
      .sort((a, b) => (a.peopleAt ?? 0) - (b.peopleAt ?? 0)).slice(0, force ? 40 : 20);
    await pool(peopleDue, 4, async (r) => {
      r.people = await this.nkerp.people(r.tourId);
      r.peopleAt = Date.now();
    }).catch((e) => this.log('warn', `Zaereen lists: ${(e as Error).message}`));

    // tours are kept 4 months after their last movement, so a search still finds them and their zaereen
    for (const [id, r] of Object.entries(tours)) if (r.lastSeenOn < addDays(t, -120) && !(r.najafTo && r.najafTo >= t)) delete tours[id];
    for (const [k, v] of Object.entries(firstSeen)) if (now - v > 40 * DAY) delete firstSeen[k];
    this.put('tours', tours);
    this.put('firstSeen', firstSeen);
    if (fresh.length) {
      const byTour = new Map<string, Leg[]>();
      for (const l of fresh) (byTour.get(l.short) ?? byTour.set(l.short, []).get(l.short)!).push(l);
      for (const [short, ls] of byTour) {
        this.log('info', `New in NKERP: tour ${short} ${ls[0].group}, ${ls.map((l) => `${l.kind === 'atraf1' ? 'Atraf 1' : l.kind === 'atraf2' ? 'Atraf 2' : l.kind} ${l.date.slice(5)} ${l.time} (${l.pax} pax)`).join(', ')}`);
      }
    }
  }

  /** NJF - 26 (MEMS - DB): Atraf 1 and Atraf 2 dates, clocks and pax, read in full every minute (Sheets API, or the share link). */
  private async pullNjf() {
    if (!this.env.NJF_SHEET_ID) return;
    let colA: unknown[][], grid: unknown[][];
    if (this.env.GOOGLE_SERVICE_ACCOUNT_JSON) {
      this.njfSheets ??= new Sheets(JSON.parse(this.env.GOOGLE_SERVICE_ACCOUNT_JSON), this.env.NJF_SHEET_ID);
      [colA, grid] = await this.njfSheets.read(NJF_RANGES);
    } else ({ colA, grid } = await readNjfByLink(this.env.NJF_SHEET_ID, this.env.NJF_GID || '679172695'));
    const tours = this.tours();
    const byShort = new Map<string, TourRef>();
    for (const r of Object.values(tours)) {
      if (!/\/2026\//.test(r.ref)) continue;
      const prev = byShort.get(r.short);
      if (!prev || r.lastSeenOn > (tours[String(prev.tourId)]?.lastSeenOn ?? '')) byShort.set(r.short, r);
    }
    const read = parseNjf(colA, grid, byShort);
    if (!read.dates.length) throw new Error('no date blocks found; the tab layout may have changed');
    const before = this.get<NjfCache | null>('njf', null);
    const t = today();
    if (before) {
      // log what the ziyarat team changed today and tomorrow
      const was = new Map(before.legs.map((l) => [l.key, l]));
      const now = new Map(read.legs.map((l) => [l.key, l]));
      const lines: string[] = [];
      const name = (l: Leg) => `${l.kind === 'atraf1' ? 'Atraf 1' : 'Atraf 2'} ${l.date === t ? 'today' : 'tomorrow'}`;
      for (const [k, l] of now) {
        if (l.date !== t && l.date !== addDays(t, 1)) continue;
        const o = was.get(k);
        if (!o) lines.push(`${name(l)}: tour ${l.short} added (${l.pax} pax)`);
        else if (o.pax !== l.pax) lines.push(`${name(l)}: tour ${l.short} ${o.pax} → ${l.pax} pax`);
        else if (o.time !== l.time) lines.push(`${name(l)}: ${o.time} → ${l.time}`);
      }
      for (const [k, o] of was) if ((o.date === t || o.date === addDays(t, 1)) && !now.has(k)) lines.push(`${name(o)}: tour ${o.short} removed`);
      for (const line of [...new Set(lines)].slice(0, 12)) this.log('info', `NJF - 26 ${line}`);
    }
    // a placement first seen on a later read is new; everything on the very first read is not
    const seen = this.get<Record<string, number>>('firstSeen', {});
    for (const l of read.legs) if (!seen[l.key]) seen[l.key] = before ? Date.now() : Date.now() - 13 * 3600_000;
    this.put('firstSeen', seen);
    if (read.problems.join() !== (before?.problems ?? []).join() && read.problems.length) this.log('warn', `NJF - 26: ${read.problems.slice(0, 5).join('; ')}`);
    this.put('njf', { legs: read.legs, dates: read.dates, problems: read.problems, at: Date.now() } satisfies NjfCache);
  }

  private async pullFlights(force: boolean) {
    const t = today();
    const flights = this.get<Record<string, FlightStatus>>('flights', {});
    const now = Date.now();
    const lists = this.get<Record<string, ListCache>>('lists', {});
    const wanted = new Map<string, Leg>();
    for (const [k, v] of Object.entries(lists)) {
      const date = k.split('/')[0];
      if (date < addDays(t, -1) || date > addDays(t, 3)) continue;
      for (const l of v.legs) if (l.flight && flightNumber(l.flight) && (l.kind === 'arrival' || l.kind === 'departure')) wanted.set(flightKey(l.flight, l.date, l.kind), l);
    }
    const due: [string, Leg][] = [];
    const nowLocal = localNow();
    for (const [key, l] of wanted) {
      const f = flights[key];
      const at = `${l.date}T${l.time}`;
      const hoursAway = Math.abs(diffMin(nowLocal, f?.estimated || f?.scheduled || at)) / 60;
      if (f?.actual && diffMin(f.actual, nowLocal) > 120) continue;          // landed / left long ago
      const every = hoursAway < 4 ? 4 : hoursAway < 12 ? 10 : hoursAway < 36 ? 30 : 120;
      if (force || !f || f.nkerp !== at || now - f.checkedAt > every * 60_000) due.push([key, l]);
    }
    due.sort((a, b) => (flights[a[0]]?.checkedAt ?? 0) - (flights[b[0]]?.checkedAt ?? 0));
    // Flightradar24 limits bursts: a few lookups a minute, one at a time, and a 5-minute pause after HTTP 429.
    const pauseUntil = this.get<number>('flightsPause', 0);
    if (now < pauseUntil && !force) { this.put('flights', flights); return; }
    let failed = 0, tried = 0;
    for (const [key, l] of due.slice(0, force ? 8 : 5)) {
      tried++;
      try {
        const before = flights[key];
        const f = await checkFlight(l.flight!, l.kind === 'arrival' ? 'arrival' : 'departure', `${l.date}T${l.time}`, l.place);
        if (f.error?.includes('HTTP 429')) { this.put('flightsPause', Date.now() + 5 * 60_000); break; }
        flights[key] = before && f.error && !f.error.includes('not found') ? { ...before, checkedAt: f.checkedAt } : f;
        const live = f.actual || f.estimated || f.scheduled;
        const prev = before && (before.actual || before.estimated || before.scheduled);
        if (live && prev && live !== prev && Math.abs(diffMin(prev, live)) >= 10) {
          this.log('warn', `${l.flight} ${l.kind === 'arrival' ? 'arrives' : 'leaves'} ${live.slice(11, 16)} (was ${prev.slice(11, 16)}, NKERP ${l.time})`);
        }
      } catch { failed++; }
      await new Promise((r) => setTimeout(r, 700));
    }
    for (const [k, f] of Object.entries(flights)) if (f.date < addDays(t, -2)) delete flights[k];
    this.put('flights', flights);
    if (failed && failed === tried) throw new Error('flight lookups did not answer');
  }

  /**
   * Packets handed out per day, kept after the day leaves the Board so stock stays right: the total (vajbaLedger)
   * and by packet kind (vajbaKinds). Days from before packet kinds have only the total, counted as full packets.
   */
  private recordVajba() {
    const b = this.board();
    const ledger = this.get<Record<string, number>>('vajbaLedger', {});
    const kinds = this.get<VajbaLedger>('vajbaKinds', {});
    const nowLocal = localNow();
    const issued: Record<string, number> = {};
    const byKind: VajbaLedger = {};
    for (const w of b.waves) {
      if (`${w.date}T${w.time}` > nowLocal || !w.vajba) continue;
      issued[w.date] = (issued[w.date] || 0) + w.vajba;
      const d = (byKind[w.date] ??= {});
      d[w.vajbaPacket] = (d[w.vajbaPacket] || 0) + w.vajba;
    }
    let changed = false;
    for (const date of new Set([...Object.keys(issued), today()])) {
      if (date > today() || date < addDays(today(), -1)) continue;
      const v = issued[date] || 0;
      if (ledger[date] !== v) { ledger[date] = v; changed = true; }
      if (JSON.stringify(kinds[date] ?? null) !== JSON.stringify(byKind[date] ?? {})) { kinds[date] = byKind[date] ?? {}; changed = true; }
    }
    if (changed) { this.put('vajbaLedger', ledger); this.put('vajbaKinds', kinds); }
  }

  private stockMath(b: BoardState) {
    return stockUse({
      stock: b.stock, kinds: b.settings.vajbaPackets, ledger: this.get<VajbaLedger>('vajbaKinds', {}),
      totals: this.get<Record<string, number>>('vajbaLedger', {}), waves: b.waves, today: b.today, nowLocal: localNow(),
    });
  }

  private async syncSheet(force: boolean) {
    const sheets = this.sheetClient();
    if (!sheets) return;
    const job = this.sheetLock.then(async () => {
      const mem = this.get<SheetMemory>('sheet', EMPTY_SHEET);
      if (!mem.ready) { await ensureLayout(sheets, mem); force = true; this.log('info', 'Sheet tabs created'); }
      else {
        const before = this.board();
        const got = await readBack(sheets, mem, { edits: before.edits, cars: before.cars, stock: before.stock, fleet: before.settings.fleet });
        if (got.changed.length) {
          this.put('edits', got.edits);
          this.put('cars', got.cars);
          this.put('stock', got.stock);
          for (const c of got.changed.slice(0, 20)) this.log('info', c);
        }
        // a tab added in a later version (Feedback)
        const missing = TABS.filter((x) => mem.sheetIds?.[x.name] === undefined).map((x) => x.name);
        if (missing.length) { await ensureLayout(sheets, mem); force = true; this.log('info', `Sheet tab added: ${missing.join(', ')}`); }
        // a tab with more columns than when it was laid out (Feedback: six questions)
        else if (TABS.some((x) => (mem.cols?.[x.name] ?? 0) < x.headers.length)) {
          const wider = TABS.filter((x) => mem.cols?.[x.name] !== undefined && mem.cols[x.name] < x.headers.length).map((x) => x.name);
          await ensureLayout(sheets, mem); force = true;
          if (wider.length) this.log('info', `Sheet columns added: ${wider.join(', ')}`);
        }
      }
      const b = this.board();
      const { usedSince, neededFor } = this.stockMath(b);
      await writeAll(sheets, mem, {
        board: b, vehicleOfLeg: b.derived.vehicleOfLeg, seatsByLeg: b.derived.seatsByLeg, usedSince, neededFor,
        feedback: this.get<FeedbackResponse[]>('feedback', []),
      }, force);
      this.put('sheet', mem);
    });
    this.sheetLock = job.catch(() => undefined);
    return job;
  }

  /* ---------- search and accounts ---------- */

  private search(q: string) {
    const s = this.settings();
    const edits = this.edits();
    const t = today();
    const from = addDays(t, -1);
    const b = this.board();
    const legs = new Map<string, Leg>();
    const tourOf = new Map<number, TourInfo>();
    const at = new Map<string, { wave: string; vehicles: string[]; extra: string[] }>();
    const note = (waves: Wave[]) => {
      for (const w of waves) {
        for (const k of w.legKeys) at.set(k, { wave: w.key, vehicles: [], extra: [] });
        for (const v of w.vehicles) {
          const label = `${specOf(s, v.type).name} ${v.n}${v.driver ? ` · ${v.driver}` : ''}`;
          const extra = [v.driver, v.driverPhone, v.voucher].filter(Boolean) as string[];
          for (const ld of v.loads) { const x = at.get(ld.legKey); if (x) { x.vehicles.push(label); x.extra.push(...extra); } }
        }
      }
    };
    for (const d of Object.keys(this.dayIndex())) {
      if (d >= from) continue;
      const v = this.dayView(d, edits, s);
      if (!v) continue;
      for (const l of v.legs) legs.set(l.key, l);
      for (const [id, info] of Object.entries(v.tours)) if (!tourOf.has(Number(id))) tourOf.set(Number(id), info);
      note(v.waves);
    }
    for (const l of b.legs) legs.set(l.key, l);
    note(b.waves);
    const registry = this.tours();
    const byTour = new Map<number, Leg[]>();
    for (const l of legs.values()) (byTour.get(l.tourId) ?? byTour.set(l.tourId, []).get(l.tourId)!).push(l);
    const docs: TourDoc[] = [];
    for (const [id, ls] of byTour) {
      const r = registry[String(id)] ?? b.tours[String(id)] ?? tourOf.get(id);
      const l0 = ls[0];
      const short = r?.short ?? l0.short;
      const hotel = s.hotels.find((h) => h.id === edits.hotels[short]);
      docs.push({
        tourId: id, short, ref: r?.ref ?? l0.ref, group: r?.group ?? l0.group, leader: r?.leader ?? l0.leader, office: r?.office ?? l0.office,
        pax: r?.pax ?? l0.pax, hotel: hotel ? [hotel.name, hotel.ar].filter(Boolean).join(' ') : undefined,
        people: (registry[String(id)]?.people ?? []).map((p) => ({ name: p.name, its: p.its })),
        legs: ls, extra: [...new Set(ls.flatMap((l) => at.get(l.key)?.extra ?? []))].join(' '),
      });
    }
    const movesOf = (ls: Leg[]): Move[] => ls.map((l) => {
      const x = at.get(l.key);
      return { legKey: l.key, waveKey: x?.wave, kind: l.kind, date: l.date, time: l.time, place: l.place, flight: l.flight, pax: l.pax,
        vehicles: [...new Set(x?.vehicles ?? [])], past: false };
    });
    return searchTours(q, docs, b.cars, t, localNow(), movesOf);
  }

  private accounts(from: string, to: string) {
    const s = this.settings();
    const edits = this.edits();
    const b = this.board();
    const liveFrom = addDays(today(), -1);
    const days: AccountDay[] = [];
    for (const date of range(from, to)) {
      if (date >= liveFrom) days.push({ date, waves: b.waves.filter((w) => w.date === date), legs: b.legs.filter((l) => l.date === date), settings: s });
      else {
        const v = this.dayView(date, edits, s);
        if (v) days.push({ date, waves: v.waves, legs: v.legs, settings: s });
      }
    }
    return accountRows(days, b.cars, s, from, to);
  }

  /* ---------- feedback and files ---------- */

  private feedbackForm(): FeedbackForm { return cleanForm(this.get<Partial<FeedbackForm>>('feedbackForm', {})); }
  private answerHits = new Map<string, { n: number; until: number }>();

  /** A zair sends the feedback form (no sign-in): a few a minute from one phone, and a few hundred an hour in all. */
  private answer(req: Request, body: Record<string, unknown>) {
    const form = this.feedbackForm();
    if (!form.open) return json({ error: 'The form is closed', code: 'closed' }, 403);
    const now = Date.now();
    const ip = req.headers.get('cf-connecting-ip') ?? 'local';
    for (const key of [ip, '*']) {
      const h = this.answerHits.get(key);
      const x = h && h.until > now ? h : { n: 0, until: now + (key === '*' ? 3600_000 : 10 * 60_000) };
      if (x.n >= (key === '*' ? 400 : 8)) return json({ error: 'Too many answers sent. Try again later.', code: 'wait' }, 429);
      x.n++; this.answerHits.set(key, x);
    }
    const answers = cleanAnswers(form, body);
    if (!answers) return json({ error: 'Answer at least one question', code: 'empty' }, 400);
    const list = this.get<FeedbackResponse[]>('feedback', []);
    list.unshift({ id: id('R'), at: now, tour: tourOf(body.tour), lang: body.lang === 'ar' ? 'ar' : 'en', answers });
    this.put('feedback', list.slice(0, 5000));
    if (this.sheetClient()) this.ctx.waitUntil(this.syncSheet(false).catch((e) => this.log('error', `Sheet: ${(e as Error).message}`)));
    return json({ ok: true });
  }

  /** A file uploaded to the app (the body is the file): kept in parts, up to 15 MB each and 500 MB in all. */
  private async upload(req: Request, url: URL, me: Me) {
    const section = url.searchParams.get('section') as FileSection;
    if (!FILE_SECTIONS.includes(section)) return json({ error: 'Pick where the file belongs' }, 400);
    if (me.role === 'vajba' && section !== 'vajba') return json({ error: 'This login can only add vajba', code: 'vajba' }, 403);
    const fileName = txt(url.searchParams.get('file'), 120) || 'file';
    const name = txt(url.searchParams.get('name'), 80) || fileName.replace(/\.[^.]+$/, '');
    const MAX = 15 * 1024 * 1024;
    if (Number(req.headers.get('content-length') || 0) > MAX) return json({ error: 'Files up to 15 MB can be kept here; link bigger ones instead' }, 413);
    const data = new Uint8Array(await req.arrayBuffer());
    if (!data.byteLength) return json({ error: 'The file is empty' }, 400);
    if (data.byteLength > MAX) return json({ error: 'Files up to 15 MB can be kept here; link bigger ones instead' }, 413);
    const files = this.get<LinkedFile[]>('files', []);
    if (files.reduce((a, f) => a + (f.size ?? 0), 0) + data.byteLength > 500 * 1024 * 1024) return json({ error: 'The app keeps 500 MB of files; remove some first' }, 413);
    const f: LinkedFile = clean({ id: id('F'), section, name, fileName, size: data.byteLength, type: txt(req.headers.get('content-type'), 120) || undefined,
      note: txt(url.searchParams.get('note'), 200) || undefined, by: me.name, at: Date.now() }) as LinkedFile;
    const PART = 1_000_000;
    this.ctx.storage.transactionSync(() => {
      for (let i = 0; i * PART < data.byteLength; i++) this.sql.exec('INSERT INTO blobs (id, part, data) VALUES (?, ?, ?)', f.id, i, data.slice(i * PART, (i + 1) * PART).buffer);
    });
    files.push(f);
    this.put('files', files);
    this.log('info', `${me.name} uploaded the file ${name}`);
    const b = this.board(me);
    const { usedSince, neededFor } = this.stockMath(b);
    const { derived, ...rest } = b;
    return json(me.role === 'vajba' ? vajbaOnly({ ...rest, usedSince, neededFor }) : { ...rest, usedSince, neededFor });
  }

  /* ---------- API ---------- */

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const path = url.pathname.replace(/^\/api\//, '');
    if (path === 'login' && req.method === 'POST') return this.login(req, await req.json().catch(() => ({})) as Record<string, unknown>);
    if (path === 'logout' && req.method === 'POST') {
      const token = readCookie(req);
      if (token) { const s = this.get<Record<string, Session>>('sessions', {}); delete s[await hashToken(token)]; this.put('sessions', s); }
      return json({ ok: true }, 200, { 'Set-Cookie': clearCookie() });
    }
    // the zaereen's feedback form opens from a QR code, without signing in
    if (path === 'feedback/form' && req.method === 'GET') {
      const f = this.feedbackForm();
      return json({ title: f.title, titleAr: f.titleAr, open: f.open, questions: f.questions });
    }
    if (path === 'feedback/answer' && req.method === 'POST') return this.answer(req, await req.json().catch(() => ({})) as Record<string, unknown>);

    const session = await this.session(req);
    if (!session) {
      const why = this.headerWhy.get(req);
      const look = this.headerLook.get(req);
      return json({ error: 'Sign in to open Najaf Transport', auth: true, ...(why ? { header: why } : {}), ...(look ? { headerLooks: look } : {}) }, why === 'wait' ? 429 : 401);
    }
    const me: Me = { user: session.user, name: session.name, admin: session.admin, role: session.role ?? (session.admin ? 'admin' : 'desk') };
    if (path === 'session') return json(me);

    if (path === 'files/upload' && req.method === 'POST') return this.upload(req, url, me);
    const body = req.method === 'POST' ? await req.json().catch(() => ({})) as any : {};
    // A vajba login sees the vajba stock and each pick-up's vajba packets, and can change only those.
    if (me.role === 'vajba' && !vajbaMay(path, req.method, body)) return json({ error: 'This login can only add vajba', code: 'vajba' }, 403);
    const reply = () => {
      const b = this.board(me);
      const { usedSince, neededFor } = this.stockMath(b);
      const { derived, ...rest } = b;
      return json(me.role === 'vajba' ? vajbaOnly({ ...rest, usedSince, neededFor }) : { ...rest, usedSince, neededFor });
    };
    const after = () => { if (this.sheetClient()) this.ctx.waitUntil(this.syncSheet(false).catch((e) => this.log('error', `Sheet: ${(e as Error).message}`))); };

    if (path === 'board' && req.method === 'GET') {
      if (!this.get<SyncState>('sync', {}).lastRun) this.ctx.waitUntil(this.tick(true));
      return reply();
    }
    if (path === 'sync' && req.method === 'POST') { await this.tick(true); return reply(); }
    if (path === 'health') return json({ sync: this.get('sync', {}), running: Boolean(this.running), days: Object.keys(this.dayIndex()).length, imported: this.get('imported', 0) });

    if (path === 'day' && req.method === 'GET') {
      const date = url.searchParams.get('date');
      if (!isDate(date)) return json({ error: 'Pick a date' }, 400);
      const v = this.dayView(date);
      return v ? json(v) : json({ error: 'Nothing is kept for this day', empty: true }, 404);
    }
    if (path === 'search' && req.method === 'GET') {
      const q = (url.searchParams.get('q') ?? '').slice(0, 120);
      return json(this.search(q));
    }
    if (path === 'accounts' && req.method === 'GET') {
      const from = url.searchParams.get('from'), to = url.searchParams.get('to');
      if (!isDate(from) || !isDate(to) || from > to) return json({ error: 'Pick a date range' }, 400);
      return json({ from, to, rows: this.accounts(from, to) });
    }
    if (path === 'account' && req.method === 'POST') {
      // a voucher, price, route or nida typed on an accounts line goes to each vehicle (or car) on it
      const keys: string[] = Array.isArray(body.keys) ? body.keys.filter((k: unknown) => typeof k === 'string').slice(0, 60) : [];
      if (!keys.length) return json({ error: 'Missing line' }, 400);
      const v: Record<string, unknown> = {};
      if ('voucher' in body) v.voucher = txt(body.voucher, 40);
      if ('price' in body) v.price = body.price === null || body.price === '' ? undefined : num(body.price, 0, 100_000_000);
      if ('route' in body) v.route = txt(body.route, 20).toUpperCase() || undefined;
      if ('nida' in body) v.nida = Boolean(body.nida) || undefined;
      if ('dukhuliya' in body) v.dukhuliya = body.dukhuliya === false ? false : undefined;
      const extra = body.extra && typeof body.extra === 'object' ? cleanExtra(body.extra) : null;
      const e = this.edits();
      const cars = this.get<CarBooking[]>('cars', []);
      for (const k of keys) {
        if (k.startsWith('car:')) {
          const c = cars.find((x) => x.id === k.slice(4));
          if (c) Object.assign(c, v, { price: 'price' in v ? v.price : c.price }, extra ? { extra: mergeExtra(c.extra, extra) } : {});
        } else e.vehicles[k] = clean({ ...e.vehicles[k], ...v, ...(extra ? { extra: mergeExtra(e.vehicles[k]?.extra, extra) } : {}) });
      }
      this.put('edits', e);
      this.put('cars', cars.map((c) => clean(c as unknown as Record<string, unknown>) as unknown as CarBooking));
      after();
      return json({ ok: true });
    }

    if (path === 'edit' && req.method === 'POST') {
      const e = this.edits();
      const { type, key } = body as { type: string; key: string };
      const v = body.value;
      if (!key || typeof key !== 'string') return json({ error: 'Missing key' }, 400);
      if (type === 'leg') e.legs[key] = clean({ ...e.legs[key], ...v });
      else if (type === 'person') e.people[key] = clean({ ...e.people[key], ...v });
      else if (type === 'pin') { if (v) e.pins[key] = v; else delete e.pins[key]; }
      else if (type === 'wave') {
        if (!v) delete e.waves[key];
        else {
          const w = { ...e.waves[key], ...v };
          for (const k of Object.keys(w) as (keyof typeof w)[]) if (w[k] === null || w[k] === undefined) delete w[k];
          if (Object.keys(w).length) e.waves[key] = w; else delete e.waves[key];
        }
      } else if (type === 'vehicle') e.vehicles[key] = clean({ ...e.vehicles[key], ...v });
      else if (type === 'tourPhone') {
        const phone = txt(v, 30);
        if (phone) e.tourPhones[key] = phone; else delete e.tourPhones[key];
      }
      else if (type === 'barnamaj') {
        // key: the departure date; value: the whole day as typed (null clears it). Days over two weeks old are dropped.
        if (!isDate(key)) return json({ error: 'Bad date' }, 400);
        const b = e.barnamaj ?? {};
        const day = cleanBarnamajDay(v);
        if (day) b[key] = day; else delete b[key];
        const keepFrom = new Date(Date.parse(today() + 'T00:00:00Z') - 14 * 86_400_000).toISOString().slice(0, 10);
        for (const d of Object.keys(b)) if (d < keepFrom) delete b[d];
        e.barnamaj = b;
      }
      else if (type === 'hotel') {
        // key: one tour (3556) or several, comma separated (every tour on a pick-up)
        for (const short of key.split(',').map((x) => x.trim()).filter(Boolean).slice(0, 80)) {
          if (v) e.hotels[short] = String(v); else delete e.hotels[short];
        }
      } else if (type === 'reset-wave') {
        delete e.waves[key];
        for (const k of Object.keys(e.vehicles)) if (k.startsWith(key + '#')) delete e.vehicles[k];
        for (const l of body.legKeys ?? []) delete e.pins[l];
      } else return json({ error: 'Unknown edit' }, 400);
      this.put('edits', e);
      after();
      return reply();
    }
    if (path === 'people' && req.method === 'POST') {
      const tours = this.tours();
      const r = tours[String(body.tourId)];
      if (!r) return json({ error: 'Tour not found' }, 404);
      await this.loadCred();
      r.people = await this.nkerp.people(r.tourId);
      r.peopleAt = Date.now();
      this.put('tours', tours);
      after();
      return reply();
    }
    if (path === 'cars' && req.method === 'POST') {
      const cars = this.get<CarBooking[]>('cars', []);
      const c = body as CarBooking & { remove?: boolean };
      const i = cars.findIndex((x) => x.id === c.id);
      if (c.remove) { if (i >= 0) cars.splice(i, 1); }
      else {
        if (!c.passenger || !isDate(c.date)) return json({ error: 'Passenger and date are needed' }, 400);
        if (i >= 0) cars[i] = { ...cars[i], ...c };
        else cars.push({ ...c, id: `C${Date.now().toString(36).toUpperCase().slice(-6)}`, createdAt: Date.now(), status: c.status || 'Requested' });
      }
      this.put('cars', cars);
      after();
      return reply();
    }
    if (path === 'stock' && req.method === 'POST') {
      const stock = this.get<StockItem[] | null>('stock', null) ?? SEED_STOCK(today());
      const item = body as StockItem & { remove?: boolean };
      const i = stock.findIndex((x) => x.id === item.id);
      if (item.remove) { if (i >= 0) stock.splice(i, 1); }
      else if (i >= 0) stock[i] = { ...stock[i], ...item };
      else stock.push({ ...item, id: `V${Date.now().toString(36).toUpperCase().slice(-5)}` });
      this.put('stock', stock);
      after();
      return reply();
    }
    if (path === 'settings' && req.method === 'POST') {
      const next = cleanSettings({ ...this.settings(), ...body });
      if (typeof next === 'string') return json({ error: next }, 400);
      // the packet kinds are set on the Vajba page (vajba-packets), never from a Settings page that may hold an older copy
      const kept = this.get<Partial<Settings>>('settings', {});
      this.put('settings', { ...next, vajbaPackets: kept.vajbaPackets ?? [], vajbaPacketByKind: kept.vajbaPacketByKind ?? {} });
      after();
      return reply();
    }
    if (path === 'vajba-packets' && req.method === 'POST') {
      const s = this.settings();
      const packets = body.packets !== undefined ? cleanPackets(body.packets, this.stock()) : s.vajbaPackets;
      if (!packets.length) return json({ error: 'Keep at least one kind of packet' }, 400);
      const want = (body.byKind && typeof body.byKind === 'object' ? body.byKind : s.vajbaPacketByKind) as Record<string, unknown>;
      const byKind = Object.fromEntries(Object.entries(want).filter(([k, v]) => KINDS.includes(k as Kind) && packets.some((p) => p.id === v)));
      this.put('settings', { ...this.get<Partial<Settings>>('settings', {}), vajbaPackets: packets, vajbaPacketByKind: byKind });
      after();
      return reply();
    }
    if (path === 'files' && req.method === 'POST') {
      const files = this.get<LinkedFile[]>('files', []);
      const i = body.id ? files.findIndex((f) => f.id === body.id) : -1;
      if (body.id && i < 0) return json({ error: 'File not found' }, 404);
      if (i >= 0 && me.role === 'vajba' && files[i].section !== 'vajba') return json({ error: 'This login can only add vajba', code: 'vajba' }, 403);
      if (body.remove) {
        const [f] = files.splice(i, 1);
        if (f.fileName) this.sql.exec('DELETE FROM blobs WHERE id = ?', f.id);
        this.log('info', `${me.name} removed the file ${f.name}`);
      } else {
        const name = txt(body.name, 80), link = txt(body.url, 1000), note = txt(body.note, 200);
        if (link && !/^https?:\/\/\S+$/i.test(link)) return json({ error: 'A link starts with https://' }, 400);
        if (i >= 0) files[i] = clean({ ...files[i], name: name || files[i].name, note: note || undefined, ...(files[i].fileName ? {} : { url: link || files[i].url }) });
        else {
          if (!FILE_SECTIONS.includes(body.section)) return json({ error: 'Pick where the file belongs' }, 400);
          if (!name || !link) return json({ error: 'Give the file a name and its link' }, 400);
          files.push(clean({ id: id('F'), section: body.section as FileSection, name, url: link, note: note || undefined, by: me.name, at: Date.now() }) as LinkedFile);
          this.log('info', `${me.name} linked the file ${name}`);
        }
      }
      this.put('files', files);
      return reply();
    }
    if (path.startsWith('files/') && req.method === 'GET') {
      const f = this.get<LinkedFile[]>('files', []).find((x) => x.id === path.slice(6));
      if (!f?.fileName) return json({ error: 'File not found' }, 404);
      if (me.role === 'vajba' && f.section !== 'vajba') return json({ error: 'This login can only add vajba', code: 'vajba' }, 403);
      const parts = this.sql.exec<{ data: ArrayBuffer }>('SELECT data FROM blobs WHERE id = ? ORDER BY part', f.id).toArray();
      const out = new Uint8Array(parts.reduce((a, p) => a + p.data.byteLength, 0));
      let at = 0;
      for (const p of parts) { out.set(new Uint8Array(p.data), at); at += p.data.byteLength; }
      return new Response(out, { headers: {
        'Content-Type': f.type || 'application/octet-stream', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
        'Content-Disposition': `attachment; filename="${f.fileName.replace(/[^\w.-]+/g, '_')}"; filename*=UTF-8''${encodeURIComponent(f.fileName)}`,
      } });
    }
    if (path === 'feedback/admin') {
      if (req.method === 'POST') {
        if (body.form) {
          const form = cleanForm(body.form);
          this.put('feedbackForm', form);
          this.log('info', `${me.name} changed the feedback form`);
        }
        if (typeof body.remove === 'string') this.put('feedback', this.get<FeedbackResponse[]>('feedback', []).filter((r) => r.id !== body.remove));
        after();
      }
      return json({ form: this.feedbackForm(), responses: this.get<FeedbackResponse[]>('feedback', []) });
    }
    if (path === 'users') {
      if (!me.admin) return json({ error: 'Only an admin can change who signs in' }, 403);
      const users = this.users();
      if (req.method === 'POST') {
        const id = txt(body.id, 40);
        if (!/^[\w.@-]{2,40}$/.test(id)) return json({ error: 'User names are 2–40 letters, digits, dots or dashes' }, 400);
        const k = id.toLowerCase();
        if (body.remove) {
          if (k === me.user.toLowerCase()) return json({ error: 'You cannot remove yourself' }, 400);
          if (users[k]?.admin && Object.values(users).filter((u) => u.admin).length <= 1 && !this.env.APP_LOGINS) return json({ error: 'Keep at least one admin' }, 400);
          delete users[k];
        } else {
          const u = users[k];
          const password = typeof body.password === 'string' ? body.password : '';
          if (!u && password.length < 6) return json({ error: 'Give the new user a password of 6 characters or more' }, 400);
          if (password && password.length < 6) return json({ error: 'Passwords are 6 characters or more' }, 400);
          const role: Role = ROLES.includes(body.role) ? body.role
            : body.admin !== undefined ? (body.admin ? 'admin' : 'desk') : u ? roleOf(u) : 'desk';
          if (k === me.user.toLowerCase() && role !== 'admin' && u && roleOf(u) === 'admin') return json({ error: 'You cannot take away your own admin' }, 400);
          users[k] = {
            ...(u ?? { createdAt: Date.now(), by: me.name }), id: u?.id ?? id, name: txt(body.name, 60) || u?.name || id,
            admin: role === 'admin', role,
            ...(password ? await hashPassword(password) : { salt: u!.salt, hash: u!.hash }),
          } as StoredUser;
        }
        this.put('users', users);
        this.headerLogins.clear();
        this.log('info', `${me.name} ${body.remove ? 'removed' : 'saved'} the user ${id}`);
      }
      const list: User[] = Object.values(users).map((u) => ({ id: u.id, name: u.name, admin: roleOf(u) === 'admin', role: roleOf(u), createdAt: u.createdAt, by: u.by }))
        .sort((a, b) => a.name.localeCompare(b.name));
      const nkerp = Object.values(this.get<Record<string, StoredLogin>>('logins', {})).map((l) => ({ id: l.id, at: l.at, failed: Boolean(l.failedAt), sync: this.cred?.id === l.id }));
      return json({ users: list, nkerp, appLogins: (this.env.APP_LOGINS ?? '').split(',').map((x) => x.split(':')[0].trim()).filter(Boolean) });
    }
    return json({ error: 'Not found' }, 404);
  }
}

/* ---------------- the vajba login ---------------- */

/** The board as a vajba login sees it: pick-ups with their packets, and the stock; no names, phones, drivers or prices. */
function vajbaOnly<T extends BoardState>(b: T): T {
  const s = b.settings;
  return {
    ...b,
    legs: [], tours: {}, flights: {}, cars: [], log: [], firstSeen: {}, history: [], files: b.files.filter((f) => f.section === 'vajba'),
    edits: { ...EMPTY_EDITS, waves: Object.fromEntries(Object.entries(b.edits.waves).map(([k, w]) => [k, { vajba: w.vajba, vajbaCount: w.vajbaCount, vajbaPacket: w.vajbaPacket }])) },
    settings: { ...s, routes: [], hotels: [], drivers: [], contacts: [], dukhuliya: [] },
    waves: b.waves.map((w) => ({ ...w, vehicles: w.vehicles.map((v) => ({ key: v.key, n: v.n, type: v.type, seats: v.seats, allotted: v.allotted,
      seated: v.seated, vajba: v.vajba, loads: [], manual: v.manual })) })),
    sync: { lastRun: b.sync.lastRun, lastOk: b.sync.lastOk, nkerpOk: b.sync.nkerpOk, running: b.sync.running },
  };
}

/* ---------------- input checks ---------------- */

/** The desk's own accounts columns: column id -> text, blank values dropped. */
function cleanExtra(x: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(x).slice(0, 30)) { const key = txt(k, 40); if (key) out[key] = txt(v, 120); }
  return out;
}
function mergeExtra(was: Record<string, string> | undefined, x: Record<string, string>) {
  const m = { ...(was ?? {}), ...x };
  for (const k of Object.keys(m)) if (!m[k]) delete m[k];
  return Object.keys(m).length ? m : undefined;
}

function clean<T extends Record<string, unknown>>(o: T): T {
  for (const k of Object.keys(o)) if (o[k] === undefined || o[k] === null || o[k] === '') delete o[k];
  return o;
}

const txt = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const num = (v: unknown, lo: number, hi: number) => { const n = Number(v); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : lo; };
const id = (prefix: string) => `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

/** Settings as typed in the app, made safe: names trimmed, numbers in range, every list entry with an id. */
function cleanSettings(s: Settings): Settings | string {
  const fleet: Record<string, FleetSpec> = {};
  for (const [k, f] of Object.entries(s.fleet ?? {})) {
    const key = txt(k, 40);
    if (!key || !f || !txt(f.name, 40)) continue;
    fleet[key] = clean({
      name: txt(f.name, 40), ar: txt(f.ar, 40) || undefined, icon: VEHICLE_ICONS.includes(f.icon) ? f.icon : 'car',
      seats: Math.round(num(f.seats, 0, 120)), luggageSeats: Math.round(num(f.luggageSeats ?? f.seats, 0, 120)),
      cost: num(f.cost, 0.01, 100), auto: Boolean(f.auto), own: Boolean(f.own) || undefined, nida: f.nida ? Math.round(num(f.nida, 0, 10_000_000)) : undefined,
    }) as FleetSpec;
    if (fleet[key].luggageSeats > fleet[key].seats) fleet[key].luggageSeats = fleet[key].seats;
  }
  if (!Object.keys(fleet).length) return 'Keep at least one vehicle kind';
  if (!Object.values(fleet).some((f) => f.auto && f.seats > 0)) return 'Let the planner pick at least one vehicle kind with seats';
  const seen = new Set<string>();
  const routes = (s.routes ?? []).map((r) => ({
    code: txt(r.code, 20).toUpperCase(), name: txt(r.name, 80) || undefined, ar: txt(r.ar, 80) || undefined,
    prices: Object.fromEntries(Object.entries(r.prices ?? {}).filter(([k, p]) => fleet[k] && Number(p) > 0).map(([k, p]) => [k, Math.round(num(p, 0, 100_000_000))])),
  })).filter((r) => r.code && !seen.has(r.code) && seen.add(r.code));
  const list = <T extends { id: string; name: string }>(xs: T[] | undefined, prefix: string, fields: (x: T) => Partial<T>) =>
    (xs ?? []).filter((x) => txt(x?.name, 80)).slice(0, 500).map((x) => clean({ ...fields(x), id: txt(x.id, 40) || id(prefix), name: txt(x.name, 80) }) as T);
  return {
    fleet, routes,
    waveMinutes: Math.round(num(s.waveMinutes, 0, 240)),
    vajbaKinds: (s.vajbaKinds ?? []).filter((k) => KINDS.includes(k)),
    vajbaPackets: s.vajbaPackets ?? [], vajbaPacketByKind: s.vajbaPacketByKind ?? {},
    staffPerVehicle: Math.round(num(s.staffPerVehicle, 0, 10)),
    infantsTakeSeat: Boolean(s.infantsTakeSeat),
    pickupLead: Object.fromEntries(Object.entries(s.pickupLead ?? {}).map(([k, v]) => [k, Math.round(num(v, 0, 1440))])),
    arrivalMeet: Object.fromEntries(Object.entries(s.arrivalMeet ?? {}).map(([k, v]) => [k, Math.round(num(v, 0, 600))])),
    daysAhead: Math.round(num(s.daysAhead, 2, 30)),
    hotels: list(s.hotels, 'H', (h) => ({ ar: txt(h.ar, 80), area: txt(h.area, 60), phone: txt(h.phone, 30), map: txt(h.map, 300) })),
    drivers: list(s.drivers, 'D', (d) => ({ ar: txt(d.ar, 80), phone: txt(d.phone, 30), car: txt(d.car, 60) })),
    contacts: list(s.contacts, 'P', (c) => ({ role: txt(c.role, 60), phone: txt(c.phone, 30) })),
    whatsapp: { lang: s.whatsapp?.lang === 'ar' ? 'ar' : 'en' },
    transferTimes: Object.fromEntries((['toKarbala', 'fromKarbala'] as const).map((k) => [k, /^([01]\d|2[0-3]):[0-5]\d$/.test(String(s.transferTimes?.[k] ?? '')) ? s.transferTimes[k] : ''])),
    dukhuliya: (s.dukhuliya ?? []).map((d) => ({
      place: txt(d?.place, 60),
      prices: Object.fromEntries(Object.entries(d?.prices ?? {}).filter(([k, p]) => fleet[k] && Number(p) > 0).map(([k, p]) => [k, Math.round(num(p, 0, 100_000_000))])),
    })).filter((d) => d.place).slice(0, 20),
    columns: {
      hidden: [...new Set((s.columns?.hidden ?? []).filter((c) => (ACCOUNT_COLUMNS as readonly string[]).includes(c)))],
      custom: (s.columns?.custom ?? []).map((c) => ({ id: txt(c?.id, 40) || id('X'), name: txt(c?.name, 40) })).filter((c) => c.name).slice(0, 12),
    },
  };
}

const json = (data: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(data), {
  status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers },
});

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname.startsWith('/api/')) {
      const origin = req.headers.get('origin');
      if (req.method !== 'GET' && origin && origin !== url.origin) return json({ error: 'Invalid origin' }, 403);
      return env.TRANSPORT.getByName('najaf').fetch(req);
    }
    if (url.pathname === '/favicon.ico') return new Response(null, { status: 204 });
    return new Response(APP as string, {
      headers: {
        'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache', 'X-Frame-Options': 'DENY',
        'Referrer-Policy': 'same-origin', 'X-Content-Type-Options': 'nosniff',
      },
    });
  },
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(env.TRANSPORT.getByName('najaf').tick());
  },
};
