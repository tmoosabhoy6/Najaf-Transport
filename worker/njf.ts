/**
 * Atraf from the ziyarat team's NJF - 26 tab (MEMS - DB workbook), the live source for Atraf dates, clocks and
 * pax. Read only. Layout (resolved on every read, never assumed by row number):
 *   - each date block starts with the Gregorian date in column A ("27/11/2026");
 *   - Atraf 1 (Hannanah, Kumail, Kufa) is columns L:O and Atraf 2 (Moulana Rushaid) is Q:T,
 *     each Tour ID | Group | Group Leader | Pax;
 *   - the row with "Tour ID" in L / Q is the header; the row above it holds the outing clock in O / T;
 *   - entries run from the header to the next date block.
 */
import { fromMin } from '../shared/plan.ts';
import type { Kind, Leg } from '../shared/types.ts';

export const NJF_TAB = 'NJF - 26';
export const NJF_RANGES = [`'${NJF_TAB}'!A1:A6000`, `'${NJF_TAB}'!L1:T6000`];

const PROGRAMS: { kind: Kind; col: number; place: string; fallback: string }[] = [
  { kind: 'atraf1', col: 0, place: 'Hannanah, Kumail, Kufa', fallback: '13:30' },   // L:O within L:T
  { kind: 'atraf2', col: 5, place: 'Moulana Rushaid', fallback: '08:00' },          // Q:T within L:T
];

const text = (v: unknown) => (v === null || v === undefined ? '' : String(v).trim());

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const iso = (y: number, m: number, d: number) => {
  if (y < 2020 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const s = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return new Date(`${s}T12:00:00Z`).toISOString().slice(0, 10) === s ? s : null;
};

/** A date heading as the Sheet shows it: "4/12/2026" (day first), "Sat, 5 Dec 2026", "2026-12-05". */
export function isoDate(v: unknown): string | null {
  const s = text(v);
  let m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) return iso(Number(m[3]), Number(m[2]), Number(m[1]));
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return iso(Number(m[1]), Number(m[2]), Number(m[3]));
  m = s.match(/^(?:[A-Za-z]+,?\s+)?(\d{1,2})\s+([A-Za-z]{3,})\.?,?\s+(\d{4})$/);
  if (m) { const mo = MONTHS[m[2].slice(0, 3).toLowerCase()]; return mo ? iso(Number(m[3]), mo, Number(m[1])) : null; }
  return null;
}

/** "1:30 PM" → "13:30"; blank, #N/A or the 12:00 AM placeholder → null. */
function clock(v: unknown): string | null {
  const m = /^(\d{1,2}):(\d{2})(?::\d{2})?\s*([AP]M)?$/i.exec(text(v));
  if (!m) return null;
  let h = Number(m[1]);
  const ap = m[3]?.toUpperCase();
  if (ap === 'PM' && h < 12) h += 12;
  if (ap === 'AM' && h === 12) h = 0;
  if (h === 0 && Number(m[2]) === 0) return null;
  return fromMin(h * 60 + Number(m[2]));
}

export interface TourRef { tourId: number; ref: string; short: string; office: string; group: string; leader: string }

export interface NjfRead { legs: Leg[]; dates: string[]; problems: string[] }

/** colA: column A; grid: columns L:T (same rows). `tours` maps the 4-digit Tour ID to the NKERP tour when known. */
export function parseNjf(colA: unknown[][], grid: unknown[][], tours: Map<string, TourRef>, year = '2026'): NjfRead {
  const starts: { row: number; date: string }[] = [];
  for (let r = 0; r < colA.length; r++) {
    const d = isoDate(colA[r]?.[0]);
    if (d) starts.push({ row: r, date: d });
  }
  const legs: Leg[] = [];
  const problems: string[] = [];
  const seenDates = new Set<string>();
  starts.forEach(({ row, date }, i) => {
    const end = i + 1 < starts.length ? starts[i + 1].row : Math.max(grid.length, colA.length);
    seenDates.add(date);
    for (const p of PROGRAMS) {
      let header = -1;
      for (let r = row; r < Math.min(end, row + 15); r++) if (/^tour\s*id$/i.test(text(grid[r]?.[p.col]))) { header = r; break; }
      if (header < 0) { problems.push(`${date} ${p.kind === 'atraf1' ? 'Atraf 1' : 'Atraf 2'}: no Tour ID header`); continue; }
      const time = clock(grid[header - 1]?.[p.col + 3]) ?? p.fallback;
      const count = new Map<string, number>();
      for (let r = header + 1; r < end; r++) {
        const cells = grid[r] ?? [];
        const id = text(cells[p.col]).replace(/^'/, '');
        if (!/^\d{1,5}$/.test(id)) continue;
        const pax = Number(cells[p.col + 3]);
        if (!Number.isFinite(pax) || pax <= 0) continue;
        const t = tours.get(id);
        const sheetGroup = text(cells[p.col + 1]);
        const tourId = t?.tourId ?? -Number(id);
        const base = `${p.kind}|${date}|${tourId}`;
        const n = count.get(base) ?? 0;
        count.set(base, n + 1);
        legs.push({
          key: `${base}|${n}`, kind: p.kind, date, time, tourId,
          ref: t?.ref ?? `NKERP/TOUR/${year}/${id}`, short: id,
          office: t?.office ?? sheetGroup, group: t?.group ?? sheetGroup,
          leader: t?.leader || text(cells[p.col + 2]), pax, place: p.place, transport: true,
        });
      }
    }
  });
  return { legs, dates: [...seenDates].sort(), problems };
}

/** A CSV file (the Sheet's "download as CSV" link) as rows of cells: quoted cells, commas and line breaks inside them. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cellText = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') { if (text[i + 1] === '"') { cellText += '"'; i++; } else quoted = false; }
      else cellText += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cellText); cellText = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cellText); rows.push(row); row = []; cellText = '';
    } else cellText += ch;
  }
  if (cellText || row.length) { row.push(cellText); rows.push(row); }
  return rows;
}

/** The tab as shown, read through its share link (the workbook can be viewed by anyone with the link): no key needed. */
export async function readNjfByLink(sheetId: string, gid: string): Promise<{ colA: unknown[][]; grid: unknown[][] }> {
  const res = await fetch(`https://docs.google.com/spreadsheets/d/${encodeURIComponent(sheetId)}/export?format=csv&gid=${encodeURIComponent(gid)}`, {
    redirect: 'follow', signal: AbortSignal.timeout(30_000),
  });
  const body = await res.text();
  if (!res.ok || /^\s*<(!doctype|html)/i.test(body)) throw new Error(`could not read the Sheet by its link (${res.status}): is it still shared "anyone with the link"?`);
  const rows = parseCsv(body);
  return { colA: rows.map((r) => [r[0] ?? '']), grid: rows.map((r) => r.slice(11, 20)) };
}
