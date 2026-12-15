/**
 * The Google Sheet is the team's main view and an input. Each sync:
 *   1. reads the editable columns of every tab,
 *   2. compares them with what this app wrote last time: a difference is an edit someone made in the Sheet,
 *      and it becomes an app edit (the same as changing it in the app),
 *   3. rewrites the tabs whose content changed.
 * NKERP columns are always rewritten from NKERP; only the columns marked editable are read back.
 */
import { answerText } from '../shared/feedback.ts';
import { carMessage } from '../shared/messages.ts';
import { choiceOf, diffMin, flightKey, fromMin, liveTime, pickupTime, specOf } from '../shared/plan.ts';
import {
  CHOICE_LABEL, DEFAULT_FLEET, FEEDBACK_QUESTIONS, KIND_LABEL, KINDS, type BoardState, type CarBooking, type Choice, type Edits,
  type FeedbackResponse, type Kind, type StockItem, type VehicleType,
} from '../shared/types.ts';
import type { Sheets } from './google.ts';

type Cell = string | number | boolean | null;
interface Tab {
  name: string;
  color: [number, number, number];
  headers: string[];
  widths: number[];
  editable: string[];                 // header names read back from the Sheet
  dateCols?: string[];                // shown as dates
  isoDateCols?: string[];             // editable dates (yyyy-mm-dd so they read back unambiguously)
  timeCols?: string[];
  choices?: Record<string, string[]>; // dropdowns
}

const CHOICES = Object.values(CHOICE_LABEL);
const VEHICLES = Object.values(DEFAULT_FLEET).filter((f) => f.auto).map((f) => f.name);

export const TABS: Tab[] = [
  {
    name: 'Board', color: [0.06, 0.16, 0.33],
    headers: ['Key', 'Date', 'Movement', 'Time (NKERP)', 'Live time', 'Change (min)', 'Flight', 'Place', 'Tour ID', 'Group',
      'Office', 'Group leader', 'Pax', 'Private', 'Not going', 'Seats', 'Vehicle', 'Transport', 'Flight status', 'Notes', 'First seen'],
    widths: [40, 92, 104, 92, 80, 92, 84, 150, 70, 120, 200, 180, 50, 64, 76, 56, 140, 76, 150, 220, 120],
    editable: ['Private', 'Not going', 'Notes'],
    dateCols: ['Date'], timeCols: ['Time (NKERP)', 'Live time'],
  },
  {
    name: 'Vehicles', color: [0.78, 0.59, 0.18],
    headers: ['Key', 'Date', 'Movement', 'Time', 'Pickup', 'Place', 'Flights', 'Vehicle', 'Type', 'Seats in vehicle',
      'Seats for zaereen', 'Zaereen seated', 'Free seats', 'Vajba packets', 'Tours', 'Driver', 'Driver phone', 'Notes'],
    widths: [40, 92, 104, 64, 64, 150, 120, 90, 90, 110, 120, 110, 84, 104, 300, 150, 130, 220],
    editable: ['Type', 'Seats for zaereen', 'Driver', 'Driver phone', 'Notes'],
    dateCols: ['Date'], timeCols: ['Time', 'Pickup'], choices: { Type: VEHICLES },
  },
  {
    name: 'Zaereen', color: [0.06, 0.55, 0.55],
    headers: ['Key', 'Tour ID', 'Group', 'Name', 'ITS', 'Gender', 'Age', ...KINDS.map((k) => KIND_LABEL[k])],
    widths: [40, 70, 120, 220, 90, 70, 50, 100, 100, 100, 104, 100, 100],
    editable: KINDS.map((k) => KIND_LABEL[k]),
    choices: Object.fromEntries(KINDS.map((k) => [KIND_LABEL[k], CHOICES])),
  },
  {
    name: 'Car bookings', color: [0.55, 0.2, 0.25],
    headers: ['ID', 'Date', 'Time', 'Passenger', 'Phone', 'Pax', 'From', 'To', 'Trip', 'Car', 'Driver', 'Driver phone',
      'Musaid / staff', 'Tour ID', 'Status', 'Notes', 'Message for driver'],
    widths: [70, 96, 64, 180, 130, 50, 160, 160, 84, 120, 150, 130, 150, 70, 100, 200, 420],
    editable: ['Date', 'Time', 'Passenger', 'Phone', 'Pax', 'From', 'To', 'Trip', 'Car', 'Driver', 'Driver phone', 'Musaid / staff',
      'Tour ID', 'Status', 'Notes'],
    isoDateCols: ['Date'], timeCols: ['Time'],
    choices: { Trip: ['City', 'Intercity'], Status: ['Requested', 'Confirmed', 'Done', 'Cancelled'] },
  },
  {
    name: 'Vajba stock', color: [0.36, 0.45, 0.2],
    headers: ['ID', 'Item', 'Unit', 'Per packet', 'Stock on count date', 'Count date', 'Received since', 'Used since',
      'Remaining', 'Days to keep', 'Needed', 'To order'],
    widths: [70, 180, 80, 84, 140, 100, 120, 100, 100, 100, 90, 90],
    editable: ['Item', 'Unit', 'Per packet', 'Stock on count date', 'Count date', 'Received since', 'Days to keep'],
    isoDateCols: ['Count date'],
  },
  {
    name: 'Feedback', color: [0.75, 0.45, 0.1],
    headers: ['Time', 'Tour', 'Language', ...Array.from({ length: FEEDBACK_QUESTIONS }, (_, i) => `Question ${i + 1}`)],
    widths: [130, 70, 80, 160, 160, 160, 360, 160, 160], editable: [],
  },
  {
    name: 'Daily totals', color: [0.35, 0.35, 0.4],
    headers: ['Date', 'Arrivals', 'Departures', 'To Karbala', 'From Karbala', 'Atraf 1', 'Atraf 2', 'Private pax', 'Not going',
      'Buses', 'Coasters', 'Cars', 'Vajba packets'],
    widths: [100, 80, 90, 90, 100, 70, 70, 90, 84, 64, 76, 56, 110],
    editable: [], dateCols: ['Date'],
  },
  {
    name: 'Sync log', color: [0.5, 0.5, 0.5],
    headers: ['Time', 'Level', 'Message'], widths: [150, 70, 700], editable: [],
  },
];

const col = (i: number) => { let s = ''; for (i++; i; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s; return s; };
const q = (name: string) => `'${name.replace(/'/g, "''")}'`;
const text = (v: unknown) => (v === null || v === undefined ? '' : String(v).trim());
const phone = (v?: string) => (v ? `'${v}` : '');
const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : undefined; };
const tourNo = (short: string) => (/^\d+$/.test(short) ? Number(short) : short);
const stamp = (ms?: number) => (ms ? new Date(ms + 3 * 3600_000).toISOString().slice(0, 16).replace('T', ' ') : '');

export interface SheetMemory {
  ready?: boolean;
  sheetIds?: Record<string, number>;
  snapshot: Record<string, Record<string, Record<string, string>>>; // tab -> row key -> editable col -> value
  hashes: Record<string, string>;
  rows: Record<string, number>;
  cols?: Record<string, number>;   // columns each tab was laid out with (a tab that gains columns is widened once)
}
export const EMPTY_SHEET: SheetMemory = { snapshot: {}, hashes: {}, rows: {} };

/* ---------------- layout ---------------- */

export async function ensureLayout(sheets: Sheets, mem: SheetMemory) {
  const meta = await sheets.meta();
  const existing = new Map<string, number>((meta.sheets ?? []).map((s: any) => [s.properties.title, s.properties.sheetId]));
  const requests: unknown[] = [];
  let nextId = 1000;
  const ids: Record<string, number> = {};
  const grid = new Map<string, number>((meta.sheets ?? []).map((s: any) => [s.properties.title, s.properties.gridProperties?.columnCount ?? 0]));
  for (const [i, tab] of TABS.entries()) {
    if (existing.has(tab.name)) {
      const sheetId = existing.get(tab.name)!;
      ids[tab.name] = sheetId;
      // a tab that gained columns in a later version (Feedback: questions 5 and 6): add them, with the header's look
      const have = grid.get(tab.name) ?? 0, n = tab.headers.length;
      if (have && have < n) {
        const [r, g, b] = tab.color;
        requests.push({ appendDimension: { sheetId, dimension: 'COLUMNS', length: n - have } });
        requests.push({ repeatCell: { range: { sheetId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: have, endColumnIndex: n },
          cell: { userEnteredFormat: { textFormat: { bold: true, foregroundColorStyle: { rgbColor: { red: 1, green: 1, blue: 1 } }, fontFamily: 'Arial' },
            backgroundColorStyle: { rgbColor: { red: r, green: g, blue: b } }, verticalAlignment: 'MIDDLE', wrapStrategy: 'WRAP' } },
          fields: 'userEnteredFormat.textFormat,userEnteredFormat.backgroundColorStyle,userEnteredFormat.verticalAlignment,userEnteredFormat.wrapStrategy' } });
        for (let c = have; c < n; c++) requests.push({ updateDimensionProperties: { range: { sheetId, dimension: 'COLUMNS', startIndex: c, endIndex: c + 1 }, properties: { pixelSize: tab.widths[c] ?? 160 }, fields: 'pixelSize' } });
      }
      continue;
    }
    const sheetId = nextId++;
    while ([...existing.values()].includes(sheetId)) nextId++;
    ids[tab.name] = sheetId;
    const [r, g, b] = tab.color;
    requests.push({ addSheet: { properties: { sheetId, title: tab.name, index: i, tabColorStyle: { rgbColor: { red: r, green: g, blue: b } },
      gridProperties: { rowCount: tab.name === 'Zaereen' ? 6000 : 3000, columnCount: tab.headers.length, frozenRowCount: 1, frozenColumnCount: tab.name === 'Board' ? 1 : 0 } } } });
    const n = tab.headers.length;
    requests.push({ updateCells: { start: { sheetId, rowIndex: 0, columnIndex: 0 }, fields: 'userEnteredValue',
      rows: [{ values: tab.headers.map((h) => ({ userEnteredValue: { stringValue: h } })) }] } });
    requests.push({ repeatCell: { range: { sheetId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: n },
      cell: { userEnteredFormat: { textFormat: { bold: true, foregroundColorStyle: { rgbColor: { red: 1, green: 1, blue: 1 } }, fontFamily: 'Arial' },
        backgroundColorStyle: { rgbColor: { red: r, green: g, blue: b } }, verticalAlignment: 'MIDDLE', wrapStrategy: 'WRAP' } },
      fields: 'userEnteredFormat.textFormat,userEnteredFormat.backgroundColorStyle,userEnteredFormat.verticalAlignment,userEnteredFormat.wrapStrategy' } });
    requests.push({ repeatCell: { range: { sheetId, startRowIndex: 1, startColumnIndex: 0, endColumnIndex: n },
      cell: { userEnteredFormat: { textFormat: { fontFamily: 'Arial', fontSize: 10 }, verticalAlignment: 'MIDDLE' } },
      fields: 'userEnteredFormat.textFormat,userEnteredFormat.verticalAlignment' } });
    requests.push({ updateDimensionProperties: { range: { sheetId, dimension: 'ROWS', startIndex: 0, endIndex: 1 }, properties: { pixelSize: 34 }, fields: 'pixelSize' } });
    tab.widths.forEach((w, c) => requests.push({ updateDimensionProperties: { range: { sheetId, dimension: 'COLUMNS', startIndex: c, endIndex: c + 1 }, properties: { pixelSize: w }, fields: 'pixelSize' } }));
    const idx = (h: string) => tab.headers.indexOf(h);
    const fmt = (h: string, pattern: string, type: string) => requests.push({ repeatCell: {
      range: { sheetId, startRowIndex: 1, startColumnIndex: idx(h), endColumnIndex: idx(h) + 1 },
      cell: { userEnteredFormat: { numberFormat: { type, pattern } } }, fields: 'userEnteredFormat.numberFormat' } });
    for (const h of tab.dateCols ?? []) fmt(h, 'ddd d mmm', 'DATE');
    for (const h of tab.isoDateCols ?? []) fmt(h, 'yyyy-mm-dd', 'DATE');
    for (const h of tab.timeCols ?? []) fmt(h, 'hh:mm', 'TIME');
    for (const [h, values] of Object.entries(tab.choices ?? {})) {
      requests.push({ setDataValidation: { range: { sheetId, startRowIndex: 1, startColumnIndex: idx(h), endColumnIndex: idx(h) + 1 },
        rule: { condition: { type: 'ONE_OF_LIST', values: values.map((v) => ({ userEnteredValue: v })) }, strict: true, showCustomUi: true } } });
    }
    // editable columns get a pale fill so the team can see where to type
    for (const h of tab.editable) {
      requests.push({ repeatCell: { range: { sheetId, startRowIndex: 1, startColumnIndex: idx(h), endColumnIndex: idx(h) + 1 },
        cell: { userEnteredFormat: { backgroundColorStyle: { rgbColor: { red: 1, green: 0.973, blue: 0.86 } } } }, fields: 'userEnteredFormat.backgroundColorStyle' } });
    }
    if (tab.name === 'Board') {
      const c = idx('Change (min)');
      const red = { backgroundColorStyle: { rgbColor: { red: 0.98, green: 0.84, blue: 0.82 } }, textFormat: { bold: true, foregroundColorStyle: { rgbColor: { red: 0.62, green: 0.1, blue: 0.08 } } } };
      requests.push({ addConditionalFormatRule: { index: 0, rule: { ranges: [{ sheetId, startRowIndex: 1, startColumnIndex: c, endColumnIndex: c + 1 }],
        booleanRule: { condition: { type: 'CUSTOM_FORMULA', values: [{ userEnteredValue: `=AND(ISNUMBER(${col(c)}2),ABS(${col(c)}2)>=15)` }] }, format: red } } } });
    }
    requests.push({ addBanding: { bandedRange: { range: { sheetId, startRowIndex: 0, startColumnIndex: 0, endColumnIndex: n },
      rowProperties: { headerColorStyle: { rgbColor: { red: r, green: g, blue: b } },
        firstBandColorStyle: { rgbColor: { red: 1, green: 1, blue: 1 } }, secondBandColorStyle: { rgbColor: { red: 0.965, green: 0.969, blue: 0.976 } } } } } });
  }
  const blank = existing.get('Sheet1');
  if (blank !== undefined) requests.push({ deleteSheet: { sheetId: blank } });
  if (requests.length) await sheets.batch(requests);
  mem.sheetIds = ids;
  mem.cols = Object.fromEntries(TABS.map((t) => [t.name, t.headers.length]));
  mem.ready = true;
}

/* ---------------- rows ---------------- */

export interface Derived {
  board: BoardState;
  vehicleOfLeg: Record<string, string[]>;
  seatsByLeg: Record<string, { seats: number; privatePax: number; skipped: number; perPerson: boolean }>;
  usedSince: Record<string, number>;
  neededFor: Record<string, number>;
  feedback?: FeedbackResponse[];
}

function rows(tab: Tab, d: Derived): { key: string; cells: Cell[] }[] {
  const b = d.board;
  switch (tab.name) {
    case 'Board': return b.legs.map((l) => {
      const s = d.seatsByLeg[l.key];
      const f = l.flight ? b.flights[flightKey(l.flight, l.date, l.kind)] : undefined;
      const live = liveTime(f);
      const change = live ? diffMin(`${l.date}T${l.time}`, live) : '';
      return { key: l.key, cells: [l.key, l.date, KIND_LABEL[l.kind], l.time, live ? live.slice(11, 16) : '', change, l.flight ?? '',
        l.place, tourNo(l.short), l.group, l.office, l.leader, l.pax, s.privatePax, s.skipped, s.seats,
        (d.vehicleOfLeg[l.key] ?? []).join(', ') || (l.transport ? '' : 'Own transport'), l.transport ? 'Yes' : 'No',
        f ? (f.error ?? [f.status, f.route].filter(Boolean).join(' · ')) : '', b.edits.legs[l.key]?.notes ?? '', stamp(b.firstSeen[l.key])] };
    });
    case 'Vehicles': return b.waves.flatMap((w) => w.vehicles.map((v) => {
      const live = w.flights.map((fl) => liveTime(b.flights[flightKey(fl, w.date, w.kind)])).find(Boolean);
      return { key: v.key, cells: [v.key, w.date, KIND_LABEL[w.kind], w.time, pickupTime(w, b.settings, live?.slice(11, 16)) ?? '', w.place,
        w.flights.join(', '), `${specOf(b.settings, v.type).name} ${v.n}`, specOf(b.settings, v.type).name, v.seats, v.allotted, v.seated, v.seats - v.seated, v.vajba,
        v.loads.map((x) => `${x.short} ${x.group} (${x.count})`).join(', '), v.driver ?? '', phone(v.driverPhone), v.notes ?? ''] };
    }));
    case 'Zaereen': {
      const out: { key: string; cells: Cell[] }[] = [];
      const kindsOf = new Map<number, Set<Kind>>();
      for (const l of b.legs) if (l.date >= b.today) (kindsOf.get(l.tourId) ?? kindsOf.set(l.tourId, new Set()).get(l.tourId)!).add(l.kind);
      const tours = Object.values(b.tours).filter((t) => t.people?.length && kindsOf.has(t.tourId)).sort((a, z) => a.short.localeCompare(z.short));
      for (const t of tours) for (const p of t.people!) {
        const kinds = kindsOf.get(t.tourId)!;
        out.push({ key: String(p.id), cells: [String(p.id), tourNo(t.short), t.group, p.name, p.its ? Number(p.its) || p.its : '', p.gender, p.age ?? '',
          ...KINDS.map((k) => (kinds.has(k) ? CHOICE_LABEL[choiceOf(b.edits, p.id, k)] : ''))] });
      }
      return out;
    }
    case 'Car bookings': return [...b.cars].sort((a, z) => (a.date + a.time).localeCompare(z.date + z.time)).map((c) => ({ key: c.id, cells: [
      c.id, c.date, c.time, c.passenger, phone(c.phone), c.pax, c.from, c.to, c.trip, c.car ?? '', c.driver ?? '', phone(c.driverPhone),
      c.staff ?? '', c.tour ?? '', c.status, c.notes ?? '', carMessage(c)] }));
    case 'Vajba stock': return b.stock.map((s, i) => {
      const r = i + 2;
      return { key: s.id, cells: [s.id, s.name, s.unit, s.perPacket, s.counted, s.countedOn, s.received, d.usedSince[s.id] ?? 0,
        `=E${r}+G${r}-H${r}`, s.reorderDays, d.neededFor[s.id] ?? 0, `=MAX(0,K${r}-I${r})`] };
    });
    case 'Daily totals': {
      const days = [...new Set(b.legs.map((l) => l.date))].sort();
      return days.map((day) => {
        const legs = b.legs.filter((l) => l.date === day);
        const pax = (k: Kind) => legs.filter((l) => l.kind === k).reduce((a, l) => a + l.pax, 0);
        const ws = b.waves.filter((w) => w.date === day);
        const count = (t: VehicleType) => ws.reduce((a, w) => a + w.vehicles.filter((v) => v.type === t).length, 0);
        return { key: day, cells: [day, pax('arrival'), pax('departure'), pax('toKarbala'), pax('fromKarbala'), pax('atraf1'), pax('atraf2'),
          ws.reduce((a, w) => a + w.privatePax, 0), ws.reduce((a, w) => a + w.skipped, 0), count('bus'), count('coaster'), count('taxi'),
          ws.reduce((a, w) => a + w.vajba, 0)] };
      });
    }
    case 'Feedback': return (d.feedback ?? []).slice(0, 2000).map((r) => ({ key: r.id, cells: [stamp(r.at), r.tour ? tourNo(r.tour) : '', r.lang === 'ar' ? 'Arabic' : 'English',
      ...Array.from({ length: FEEDBACK_QUESTIONS }, (_, i) => `q${i + 1}`).map((q) => { const a = r.answers.find((x) => x.id === q); return a ? `${answerText(a)}${a.type === 'rating' ? ' / 5' : ''}` : ''; })] }));
    case 'Sync log': return b.log.slice(0, 150).map((e, i) => ({ key: String(i), cells: [stamp(e.at), e.level, e.text] }));
  }
  return [];
}


/* ---------------- read back + merge ---------------- */

const LABEL_TO_CHOICE = Object.fromEntries(Object.entries(CHOICE_LABEL).map(([k, v]) => [v.toLowerCase(), k as Choice]));


export interface SheetChanges {
  edits: Edits;
  cars: CarBooking[];
  stock: StockItem[];
  changed: string[];   // human summary
}

/** Read the editable columns; anything that differs from what we last wrote is a Sheet edit. */
export async function readBack(sheets: Sheets, mem: SheetMemory, base: { edits: Edits; cars: CarBooking[]; stock: StockItem[]; fleet?: Record<string, import('../shared/types.ts').FleetSpec> }): Promise<SheetChanges> {
  const tabs = TABS.filter((t) => t.editable.length);
  const values = await sheets.read(tabs.map((t) => `${q(t.name)}!A1:${col(t.headers.length - 1)}${(mem.rows[t.name] ?? 0) + 200}`));
  const edits: Edits = structuredClone(base.edits);
  const cars = structuredClone(base.cars);
  const stock = structuredClone(base.stock);
  const changed: string[] = [];
  tabs.forEach((tab, ti) => {
    const grid = values[ti] ?? [];
    const head = (grid[0] ?? []).map(text);
    if (head.join('|') !== tab.headers.join('|')) { changed.push(`${tab.name}: header changed, edits not read`); return; }
    const snap = mem.snapshot[tab.name] ?? {};
    for (let r = 1; r < grid.length; r++) {
      const row = grid[r] ?? [];
      const get = (h: string) => text(row[head.indexOf(h)]);
      const key = get(head[0]);
      if (!key) {
        // new rows typed into the Sheet
        if (tab.name === 'Car bookings' && get('Passenger')) {
          const c = carFrom(row, head, `C${Date.now().toString(36).slice(-4)}${r}`.toUpperCase());
          cars.push(c);
          changed.push(`Car booking added in the Sheet for ${c.passenger}`);
        }
        if (tab.name === 'Vajba stock' && get('Item')) {
          stock.push(stockFrom(row, head, `V${Date.now().toString(36).slice(-4)}${r}`.toUpperCase()));
          changed.push(`Vajba item added in the Sheet: ${get('Item')}`);
        }
        continue;
      }
      const before = snap[key];
      if (!before) continue;
      const diff = tab.editable.filter((h) => norm(get(h)) !== norm(before[h] ?? ''));
      if (!diff.length) continue;
      for (const h of diff) {
        const v = get(h);
        switch (tab.name) {
          case 'Board': {
            const e = (edits.legs[key] ??= {});
            if (h === 'Private') e.privatePax = num(v) ?? 0;
            if (h === 'Not going') e.skipPax = num(v) ?? 0;
            if (h === 'Notes') e.notes = v || undefined;
            break;
          }
          case 'Vehicles': {
            const e = (edits.vehicles[key] ??= {});
            if (h === 'Type') e.type = Object.entries(base.fleet ?? DEFAULT_FLEET).find(([, f]) => f.name.toLowerCase() === v.toLowerCase())?.[0] ?? e.type;
            if (h === 'Seats for zaereen') e.allotted = num(v);
            if (h === 'Driver') e.driver = v || undefined;
            if (h === 'Driver phone') e.driverPhone = v || undefined;
            if (h === 'Notes') e.notes = v || undefined;
            break;
          }
          case 'Zaereen': {
            const kind = KINDS.find((k) => KIND_LABEL[k] === h);
            const choice = LABEL_TO_CHOICE[v.toLowerCase()];
            if (kind && choice) (edits.people[key] ??= {})[kind] = choice;
            break;
          }
          case 'Car bookings': {
            const i = cars.findIndex((c) => c.id === key);
            if (i >= 0) cars[i] = { ...carFrom(row, head, key), createdAt: cars[i].createdAt };
            break;
          }
          case 'Vajba stock': {
            const i = stock.findIndex((s) => s.id === key);
            if (i >= 0) stock[i] = stockFrom(row, head, key);
            break;
          }
        }
      }
      changed.push(`${tab.name} row ${r + 1}: ${diff.join(', ')} changed in the Sheet`);
    }
  });
  return { edits, cars, stock, changed };
}

const norm = (v: string) => v.replace(/^'/, '').trim().toLowerCase();

function carFrom(row: unknown[], head: string[], id: string): CarBooking {
  const g = (h: string) => text(row[head.indexOf(h)]).replace(/^'/, '');
  const trip = /inter/i.test(g('Trip')) ? 'Intercity' : 'City';
  const status = (['Requested', 'Confirmed', 'Done', 'Cancelled'] as const).find((s) => s.toLowerCase() === g('Status').toLowerCase()) ?? 'Requested';
  return {
    id, date: isoDate(g('Date')), time: hhmm(g('Time')), passenger: g('Passenger'), phone: g('Phone') || undefined,
    pax: num(g('Pax')) || 1, from: g('From'), to: g('To'), trip, car: g('Car') || undefined, driver: g('Driver') || undefined,
    driverPhone: g('Driver phone') || undefined, staff: g('Musaid / staff') || undefined, tour: g('Tour ID') || undefined,
    status, notes: g('Notes') || undefined, createdAt: Date.now(),
  };
}

function stockFrom(row: unknown[], head: string[], id: string): StockItem {
  const g = (h: string) => text(row[head.indexOf(h)]);
  return {
    id, name: g('Item'), unit: g('Unit') || 'pcs', perPacket: num(g('Per packet')) ?? 1, counted: num(g('Stock on count date')) ?? 0,
    countedOn: isoDate(g('Count date')), received: num(g('Received since')) ?? 0, reorderDays: num(g('Days to keep')) ?? 3,
  };
}

function isoDate(v: string) {
  if (/^\d{4}-\d\d-\d\d/.test(v)) return v.slice(0, 10);
  const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(v);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  const t = Date.parse(v);
  return Number.isFinite(t) ? new Date(t + 3 * 3600_000).toISOString().slice(0, 10) : new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);
}
function hhmm(v: string) {
  const m = /(\d{1,2})[:.](\d{2})\s*(am|pm)?/i.exec(v);
  if (!m) return '09:00';
  let h = Number(m[1]);
  if (m[3]?.toLowerCase() === 'pm' && h < 12) h += 12;
  if (m[3]?.toLowerCase() === 'am' && h === 12) h = 0;
  return fromMin(h * 60 + Number(m[2]));
}

/* ---------------- write ---------------- */

export async function writeAll(sheets: Sheets, mem: SheetMemory, d: Derived, force = false) {
  const data: { range: string; values: Cell[][] }[] = [];
  const clears: string[] = [];
  let wrote = 0;
  for (const tab of TABS) {
    const list = rows(tab, d);
    const hash = await digest(JSON.stringify(list.map((r) => r.cells)));
    if (!force && mem.hashes[tab.name] === hash) continue;
    const last = col(tab.headers.length - 1);
    data.push({ range: `${q(tab.name)}!A1:${last}${list.length + 1}`, values: [tab.headers, ...list.map((r) => r.cells)] });
    const prev = mem.rows[tab.name] ?? 0;
    if (prev > list.length) clears.push(`${q(tab.name)}!A${list.length + 2}:${last}${prev + 1}`);
    mem.hashes[tab.name] = hash;
    mem.rows[tab.name] = list.length;
    const snap: Record<string, Record<string, string>> = {};
    for (const r of list) snap[r.key] = Object.fromEntries(tab.editable.map((h) => [h, text(r.cells[tab.headers.indexOf(h)]).replace(/^'/, '')]));
    mem.snapshot[tab.name] = snap;
    wrote++;
  }
  if (clears.length) await sheets.clear(clears);
  if (data.length) await sheets.write(data);
  return wrote;
}

async function digest(s: string) {
  const buf = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

