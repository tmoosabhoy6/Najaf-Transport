/**
 * The accounts sheet (the Karbala accounts format: DATE, GROUP, TOUR ID, ROUTE, VEHICLE, PAX, QTY, PRICE, AMOUNT, NIDA,
 * VOUCHER NO., IQD), built from the vehicles the planner put on each pick-up and the private cars booked.
 * Prices come from Settings → Routes and prices unless one is typed on the vehicle.
 */
import { listPrice, specOf } from './plan.ts';
import type { CarBooking, Leg, Settings, VehiclePlan, Wave } from './types.ts';

export interface AccountRow {
  id: string;              // stable id of the line: first vehicle key, or the car booking id
  keys: string[];          // vehicle keys on this line (a voucher or price typed here goes to each), or ['car:<id>']
  car?: string;            // car booking id
  date: string;
  time: string;
  kind: Wave['kind'] | 'car';
  group: string;
  tourIds: string;
  route: string;
  vehicle: string;         // "COASTER"
  type: string;            // fleet id
  pax: number | null;
  qty: number;
  price: number | null;
  listed: boolean;         // the price is the route's list price
  amount: number;
  nida: number;            // nida amount (IQD)
  voucher: string;
  iqd: number;             // amount + nida
}

export interface AccountDay { date: string; waves: Wave[]; legs: Leg[]; settings: Pick<Settings, 'fleet' | 'routes'> }

const uniq = (xs: string[]) => [...new Set(xs.filter(Boolean))];

export function accountRows(days: AccountDay[], cars: CarBooking[], settings: Pick<Settings, 'fleet' | 'routes'>, from: string, to: string): AccountRow[] {
  const rows: AccountRow[] = [];
  for (const d of days) {
    if (d.date < from || d.date > to) continue;
    const legs = new Map(d.legs.map((l) => [l.key, l]));
    for (const w of d.waves) {
      // one line per vehicle kind, route, price, nida and voucher on a pick-up
      const lines = new Map<string, VehiclePlan[]>();
      for (const v of w.vehicles) {
        const route = (v.route || w.route).toUpperCase();
        const price = v.price ?? listPrice(d.settings, route, v.type) ?? null;
        const k = [v.type, route, price, v.nida ? 1 : 0, v.voucher ?? ''].join('|');
        (lines.get(k) ?? lines.set(k, []).get(k)!).push(v);
      }
      for (const vs of lines.values()) {
        const v = vs[0];
        const route = (v.route || w.route).toUpperCase();
        const typed = v.price;
        const listed = typed == null ? listPrice(d.settings, route, v.type) : undefined;
        const price = typed ?? listed ?? null;
        const loads = vs.flatMap((x) => x.loads);
        const carried = loads.length ? loads.map((l) => legs.get(l.legKey)).filter(Boolean) as Leg[] : w.legKeys.map((k) => legs.get(k)).filter(Boolean) as Leg[];
        const spec = specOf(d.settings, v.type);
        const nida = v.nida ? (spec.nida ?? 0) * vs.length : 0;
        const amount = (price ?? 0) * vs.length;
        rows.push({
          id: v.key, keys: vs.map((x) => x.key), date: w.date, time: w.time, kind: w.kind,
          group: uniq(carried.map((l) => l.group)).join('/') || '-', tourIds: uniq(carried.map((l) => l.short)).join('/'),
          route, vehicle: spec.name.toUpperCase() + (vs.every((x) => x.allotted === 0) ? ' (BAGS)' : ''), type: v.type,
          pax: vs.reduce((a, x) => a + x.seated, 0) || null, qty: vs.length, price, listed: listed != null, amount, nida,
          voucher: v.voucher ?? '', iqd: amount + nida,
        });
      }
    }
  }
  for (const c of cars) {
    if (c.date < from || c.date > to || c.status === 'Cancelled' || (!c.vehicle && c.price == null)) continue;
    const route = (c.route || (c.trip === 'Intercity' ? 'INTERCITY' : 'CITY')).toUpperCase();
    const listed = c.price == null && c.vehicle ? listPrice(settings, route, c.vehicle) : undefined;
    const price = c.price ?? listed ?? null;
    rows.push({
      id: `car:${c.id}`, keys: [`car:${c.id}`], car: c.id, date: c.date, time: c.time, kind: 'car', group: c.passenger || 'Private',
      tourIds: c.tour ?? '', route, vehicle: (c.vehicle ? specOf(settings, c.vehicle).name : c.car || 'Car').toUpperCase(), type: c.vehicle ?? '',
      pax: c.pax || null, qty: 1, price, listed: listed != null, amount: price ?? 0, nida: 0, voucher: c.voucher ?? '', iqd: price ?? 0,
    });
  }
  const order: Record<string, number> = { arrival: 0, departure: 1, toKarbala: 2, fromKarbala: 3, atraf1: 4, atraf2: 5, car: 6 };
  return rows.sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time) || order[a.kind] - order[b.kind] || a.id.localeCompare(b.id));
}

export const iqd = (n: number) => n.toLocaleString('en-US');

/** "08-Nov-26", as in the accounts workbook. */
export function sheetDate(d: string) {
  const mo = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(d.slice(5, 7)) - 1];
  return `${d.slice(8, 10)}-${mo}-${d.slice(2, 4)}`;
}

/** The accounts rows as CSV (opens in Excel), with a UTF-8 mark so Arabic shows correctly. */
export function accountsCsv(rows: AccountRow[]): string {
  const head = ['DATE', 'GROUP', 'TOUR ID', 'ROUTE', 'VEHICLE', 'PAX', 'QTY', 'PRICE', 'AMOUNT', 'NIDA', 'VOUCHER NO.', 'IQD', 'USD'];
  const q = (v: unknown) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const body = rows.map((r) => [sheetDate(r.date), r.group, r.tourIds, r.route, r.vehicle, r.pax ?? '', r.qty, r.price ?? '', r.amount,
    r.nida ? `din${iqd(r.nida)}` : '', r.voucher, r.iqd, ''].map(q).join(','));
  const total = rows.reduce((s, r) => s + r.iqd, 0);
  return '﻿' + [head.join(','), ...body, ['', '', '', '', '', '', '', '', '', '', 'TOTAL', total, ''].join(',')].join('\r\n');
}
