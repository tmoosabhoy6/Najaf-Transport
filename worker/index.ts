/// <reference types="@cloudflare/workers-types" />
/**
 * Najaf Transport Worker. Serves the web app, its API, and a once-a-minute sync:
 * NKERP (arrivals, departures, Karbala transfers, Atraf) → live flight times → vehicle plan → Google Sheet.
 * All state lives in one SQLite-backed Durable Object.
 */
import { DurableObject } from 'cloudflare:workers';
import { diffMin, flightKey, flightNumber, groupName, plan, shortRef } from '../shared/plan.ts';
import {
  DEFAULT_SETTINGS, EMPTY_EDITS, type BoardState, type CarBooking, type Edits, type FlightStatus, type Leg,
  type Settings, type StockItem, type SyncEvent, type TourInfo,
} from '../shared/types.ts';
import { checkFlight } from './flights.ts';
import { Sheets } from './google.ts';
import { atrafFromDetail, legsFromList, Nkerp, type ListName } from './nkerp.ts';
import { NJF_RANGES, parseNjf, type TourRef } from './njf.ts';
import { EMPTY_SHEET, ensureLayout, readBack, writeAll, type SheetMemory } from './sheet.ts';
// @ts-expect-error: a Text module (wrangler rule), the built web app
import APP from '../dist/app.html';

interface Env {
  TRANSPORT: DurableObjectNamespace<Transport>;
  NKERP_LOGIN_ID: string;
  NKERP_PASSWORD: string;
  GOOGLE_SERVICE_ACCOUNT_JSON: string;
  SHEET_ID: string;
  NJF_SHEET_ID: string;
}

interface ListCache { legs: Leg[]; at: number }
interface NjfCache { legs: Leg[]; dates: string[]; problems: string[]; at: number }
interface TourRecord extends TourInfo {
  atraf: Leg[];
  najafFrom?: string;
  najafTo?: string;
  lastSeenOn: string;       // latest movement date seen in any list
}

const DAY = 86_400_000;
const localNow = (t = Date.now()) => new Date(t + 3 * 3600_000).toISOString().slice(0, 16);
const today = (t = Date.now()) => localNow(t).slice(0, 10);
const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10);
const range = (from: string, to: string) => { const out: string[] = []; for (let d = from; d <= to; d = addDays(d, 1)) out.push(d); return out; };

const SEED_STOCK = (on: string): StockItem[] => [
  ['Water bottle', 'bottles'], ['Juice', 'packs'], ['Biscuits', 'packs'], ['Dates', 'packs'], ['Cake', 'pieces'], ['Tissue pack', 'packs'],
].map(([name, unit], i) => ({ id: `V${i + 1}`, name, unit, perPacket: 1, counted: 0, countedOn: on, received: 0, reorderDays: 3 }));

async function pool<T>(items: T[], n: number, fn: (x: T) => Promise<void>) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) await fn(items[i++]); }));
}

export class Transport extends DurableObject<Env> {
  private sql: SqlStorage;
  private cache = new Map<string, unknown>();
  private nkerp: Nkerp;
  private sheets: Sheets | null = null;
  private njfSheets: Sheets | null = null;
  private running: Promise<unknown> | null = null;
  private sheetLock: Promise<unknown> = Promise.resolve();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS kv (key TEXT NOT NULL, part INTEGER NOT NULL, value TEXT NOT NULL, PRIMARY KEY (key, part))');
    this.nkerp = new Nkerp(() => ({ id: env.NKERP_LOGIN_ID, password: env.NKERP_PASSWORD }));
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

  private settings(): Settings {
    const s = this.get<Partial<Settings>>('settings', {});
    return { ...DEFAULT_SETTINGS, ...s, fleet: { ...DEFAULT_SETTINGS.fleet, ...(s.fleet ?? {}) } };
  }

  private edits(): Edits { return { ...EMPTY_EDITS, ...this.get<Partial<Edits>>('edits', {}) } as Edits; }

  private sheetClient() {
    if (!this.sheets && this.env.GOOGLE_SERVICE_ACCOUNT_JSON && this.env.SHEET_ID) {
      this.sheets = new Sheets(JSON.parse(this.env.GOOGLE_SERVICE_ACCOUNT_JSON), this.env.SHEET_ID);
    }
    return this.sheets;
  }

  /* ---------- the board ---------- */

  board(): BoardState & { derived: ReturnType<typeof plan> } {
    const s = this.settings();
    const t = today();
    const from = addDays(t, -1), to = addDays(t, s.daysAhead);
    const lists = this.get<Record<string, ListCache>>('lists', {});
    const tours = this.get<Record<string, TourRecord>>('tours', {});
    const legs: Leg[] = [];
    for (const [k, v] of Object.entries(lists)) {
      const date = k.split('/')[0];
      if (date >= from && date <= to) legs.push(...v.legs);
    }
    // Atraf: NJF - 26 for every date it has a block for (live dates, clocks and pax); NKERP only beyond it
    const njf = this.get<NjfCache | null>('njf', null);
    const njfDates = new Set(njf?.dates ?? []);
    for (const l of njf?.legs ?? []) if (l.date >= from && l.date <= to) legs.push(l);
    for (const tour of Object.values(tours)) for (const l of tour.atraf) if (l.date >= from && l.date <= to && !njfDates.has(l.date)) legs.push(l);
    legs.sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time) || a.kind.localeCompare(b.kind) || a.short.localeCompare(b.short));
    const edits = this.edits();
    const derived = plan({ legs, tours, edits, settings: s });
    const tourInfo: Record<string, TourInfo> = {};
    for (const l of legs) {
      const r = tours[String(l.tourId)];
      tourInfo[String(l.tourId)] ??= r
        ? { tourId: r.tourId, ref: r.ref, short: r.short, office: r.office, group: r.group, leader: r.leader, pax: r.pax, people: r.people, peopleAt: r.peopleAt, detailAt: r.detailAt }
        : { tourId: l.tourId, ref: l.ref, short: l.short, office: l.office, group: l.group, leader: l.leader, pax: l.pax };
    }
    const ledger = this.get<Record<string, number>>('vajbaLedger', {});
    return {
      now: Date.now(), today: t, legs, waves: derived.waves, tours: tourInfo, flights: this.get('flights', {}), edits, settings: s,
      cars: this.get<CarBooking[]>('cars', []), stock: this.get<StockItem[] | null>('stock', null) ?? SEED_STOCK(t),
      vajbaByDate: { ...ledger, ...derived.vajbaByDate }, firstSeen: this.get('firstSeen', {}),
      sync: { ...this.get('sync', {}), running: Boolean(this.running), sheetUrl: this.env.SHEET_ID ? `https://docs.google.com/spreadsheets/d/${this.env.SHEET_ID}/edit` : undefined },
      log: this.get<SyncEvent[]>('log', []).slice(0, 80),
      derived,
    };
  }

  /* ---------- sync ---------- */

  tick(force = false) {
    if (this.running) return this.running;
    this.running = this.sync(force).finally(() => { this.running = null; });
    return this.running;
  }

  private async sync(force: boolean) {
    const started = Date.now();
    if (this.get<number>('schema', 0) < 3) {
      // first-week bootstrap flagged every tour as new; start "new" tracking clean
      const seen = this.get<Record<string, number>>('firstSeen', {});
      for (const k of Object.keys(seen)) seen[k] = started - 13 * 3600_000;
      this.put('firstSeen', seen);
      this.put('log', this.get<SyncEvent[]>('log', []).filter((e) => !e.text.startsWith('New in NKERP')));
      this.put('schema', 3);
    }
    const status = this.get<Record<string, unknown>>('sync', {});
    status.lastRun = started;
    const problems: string[] = [];
    try { await this.pullNkerp(force); status.nkerpOk = Date.now(); }
    catch (e) { problems.push(`NKERP: ${(e as Error).message}`); }
    try { await this.pullNjf(); status.njfOk = Date.now(); }
    catch (e) { problems.push(`NJF - 26: ${(e as Error).message}`); }
    try { await this.pullFlights(force); status.flightsOk = Date.now(); }
    catch (e) { problems.push(`Flights: ${(e as Error).message}`); }
    this.recordVajba();
    try { await this.syncSheet(force); status.sheetOk = Date.now(); }
    catch (e) { problems.push(`Sheet: ${(e as Error).message}`); }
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
    for (const date of future) for (const list of ['arrival', 'departure', 'transfer'] as ListName[]) {
      const age = now - (lists[`${date}/${list}`]?.at ?? 0);
      const every = date === t || date === addDays(t, 1) ? 0 : date <= addDays(t, 3) ? 4 * 60_000 : 15 * 60_000;
      if (force || age >= every) jobs.push({ date, list, due: age - every, first: every === 0 });
    }
    for (const date of backfill) for (const list of ['arrival', 'transfer'] as ListName[]) {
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
    // forget old days
    for (const k of Object.keys(lists)) if (k.split('/')[0] < addDays(t, -31)) delete lists[k];
    this.put('lists', lists);

    // tour registry from every list
    const tours = this.get<Record<string, TourRecord>>('tours', {});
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

    // the zaereen of tours moving in the window (for per-person General / Private / Not going)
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

    // drop tours long gone
    for (const [id, r] of Object.entries(tours)) if (r.lastSeenOn < addDays(t, -35) && !(r.najafTo && r.najafTo >= t)) delete tours[id];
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

  /** NJF - 26 (MEMS - DB): Atraf 1 and Atraf 2 dates, clocks and pax, read in full every minute. */
  private async pullNjf() {
    if (!this.env.NJF_SHEET_ID || !this.env.GOOGLE_SERVICE_ACCOUNT_JSON) throw new Error('NJF - 26 workbook is not configured');
    this.njfSheets ??= new Sheets(JSON.parse(this.env.GOOGLE_SERVICE_ACCOUNT_JSON), this.env.NJF_SHEET_ID);
    const [colA, grid] = await this.njfSheets.read(NJF_RANGES);
    const byShort = new Map<string, TourRef>();
    for (const r of Object.values(this.get<Record<string, TourRecord>>('tours', {}))) {
      if (!/\/2026\//.test(r.ref)) continue;
      const prev = byShort.get(r.short);
      if (!prev || r.lastSeenOn > (this.get<Record<string, TourRecord>>('tours', {})[String(prev.tourId)]?.lastSeenOn ?? '')) byShort.set(r.short, r);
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

  /** Packets handed out per day, kept after the day leaves the Board so stock stays right. */
  private recordVajba() {
    const b = this.board();
    const ledger = this.get<Record<string, number>>('vajbaLedger', {});
    const nowLocal = localNow();
    const issued: Record<string, number> = {};
    for (const w of b.waves) if (`${w.date}T${w.time}` <= nowLocal) issued[w.date] = (issued[w.date] || 0) + w.vajba;
    let changed = false;
    for (const date of new Set([...Object.keys(issued), today()])) {
      if (date > today()) continue;
      const v = issued[date] || 0;
      if (ledger[date] !== v && (date >= addDays(today(), -1))) { ledger[date] = v; changed = true; }
    }
    if (changed) this.put('vajbaLedger', ledger);
  }

  private stockMath(b: BoardState) {
    const ledger = this.get<Record<string, number>>('vajbaLedger', {});
    const usedSince: Record<string, number> = {}, neededFor: Record<string, number> = {};
    const nowLocal = localNow();
    for (const item of b.stock) {
      let packets = 0;
      for (const [d, n] of Object.entries(ledger)) if (d >= item.countedOn) packets += n;
      usedSince[item.id] = packets * item.perPacket;
      const until = addDays(b.today, item.reorderDays);
      let need = 0;
      for (const w of b.waves) if (`${w.date}T${w.time}` > nowLocal && w.date <= until) need += w.vajba;
      neededFor[item.id] = need * item.perPacket;
    }
    return { usedSince, neededFor };
  }

  private async syncSheet(force: boolean) {
    const sheets = this.sheetClient();
    if (!sheets) throw new Error('Sheet is not configured');
    const job = this.sheetLock.then(async () => {
      const mem = this.get<SheetMemory>('sheet', EMPTY_SHEET);
      if (!mem.ready) { await ensureLayout(sheets, mem); force = true; this.log('info', 'Sheet tabs created'); }
      else {
        const before = this.board();
        const got = await readBack(sheets, mem, { edits: before.edits, cars: before.cars, stock: before.stock });
        if (got.changed.length) {
          this.put('edits', got.edits);
          this.put('cars', got.cars);
          this.put('stock', got.stock);
          for (const c of got.changed.slice(0, 20)) this.log('info', c);
        }
      }
      const b = this.board();
      const { usedSince, neededFor } = this.stockMath(b);
      await writeAll(sheets, mem, { board: b, vehicleOfLeg: b.derived.vehicleOfLeg, seatsByLeg: b.derived.seatsByLeg, usedSince, neededFor }, force);
      this.put('sheet', mem);
    });
    this.sheetLock = job.catch(() => undefined);
    return job;
  }

  /* ---------- API ---------- */

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const path = url.pathname.replace(/^\/api\//, '');
    const body = req.method === 'POST' ? await req.json().catch(() => ({})) as any : {};
    const reply = () => {
      const b = this.board();
      const { usedSince, neededFor } = this.stockMath(b);
      const { derived, ...rest } = b;
      return json({ ...rest, usedSince, neededFor });
    };
    const after = () => this.ctx.waitUntil(this.syncSheet(false).catch((e) => this.log('error', `Sheet: ${(e as Error).message}`)));

    if (path === 'board' && req.method === 'GET') {
      if (!this.get('sync', {} as any).lastRun) this.ctx.waitUntil(this.tick(true));
      return reply();
    }
    if (path === 'sync' && req.method === 'POST') { await this.tick(true); return reply(); }
    if (path === 'health') {
      const seen = this.get<Record<string, number>>('firstSeen', {});
      const v = Object.values(seen);
      return json({ schema: this.get('schema', 0), firstSeen: v.length, recent: v.filter((x) => Date.now() - x < 12 * 3600_000).length,
        min: Math.min(...v), max: Math.max(...v), now: Date.now(), sync: this.get('sync', {}), running: Boolean(this.running) });
    }

    if (path === 'edit' && req.method === 'POST') {
      const e = this.edits();
      const { type, key } = body as { type: string; key: string };
      const v = body.value;
      if (!key) return json({ error: 'Missing key' }, 400);
      if (type === 'leg') e.legs[key] = clean({ ...e.legs[key], ...v });
      else if (type === 'person') e.people[key] = clean({ ...e.people[key], ...v });
      else if (type === 'pin') { if (v) e.pins[key] = v; else delete e.pins[key]; }
      else if (type === 'wave') { if (v) e.waves[key] = v; else delete e.waves[key]; }
      else if (type === 'vehicle') e.vehicles[key] = clean({ ...e.vehicles[key], ...v });
      else if (type === 'reset-wave') {
        delete e.waves[key];
        for (const k of Object.keys(e.vehicles)) if (k.startsWith(key + '#')) delete e.vehicles[k];
        for (const l of body.legKeys ?? []) delete e.pins[l];
      } else return json({ error: 'Unknown edit' }, 400);
      this.put('edits', e);
      after();
      return reply();
    }
    if (path === 'people' && req.method === 'POST') {
      const tours = this.get<Record<string, TourRecord>>('tours', {});
      const r = tours[String(body.tourId)];
      if (!r) return json({ error: 'Tour not found' }, 404);
      r.people = await this.nkerp.people(r.tourId);
      r.peopleAt = Date.now();
      this.put('tours', tours);
      after();
      return reply();
    }
    if (path === 'cars' && req.method === 'POST') {
      const cars = this.get<CarBooking[]>('cars', []);
      const c = body as CarBooking;
      if (!c.passenger || !c.date) return json({ error: 'Passenger and date are needed' }, 400);
      const i = cars.findIndex((x) => x.id === c.id);
      if (i >= 0) cars[i] = { ...cars[i], ...c };
      else cars.push({ ...c, id: `C${Date.now().toString(36).toUpperCase().slice(-6)}`, createdAt: Date.now(), status: c.status || 'Requested' });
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
      this.put('settings', { ...this.get('settings', {}), ...body });
      after();
      return reply();
    }
    return json({ error: 'Not found' }, 404);
  }
}

function clean<T extends Record<string, unknown>>(o: T): T {
  for (const k of Object.keys(o)) if (o[k] === undefined || o[k] === null || o[k] === '') delete o[k];
  return o;
}

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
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
    return new Response(APP as string, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' } });
  },
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(env.TRANSPORT.getByName('najaf').tick());
  },
};
