import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accountColumns, accountRows, accountsCsv } from './accounts.ts';
import { zaereenMessage } from './messages.ts';
import { dukhuliyaOf, plan, rekeyTransfers, withTransferTimes } from './plan.ts';
import { DEFAULT_SETTINGS, EMPTY_EDITS, type Edits, type Leg, type Settings, type TourInfo } from './types.ts';

const leg = (o: Partial<Leg>): Leg => ({ key: `${o.kind ?? 'arrival'}|2026-12-10|${o.tourId}|0`, kind: 'arrival', date: '2026-12-10',
  time: '03:20', tourId: 1, ref: 'NKERP/TOUR/2026/1', short: String(o.tourId ?? 1), office: 'X', group: 'G' + (o.tourId ?? 1), leader: 'L',
  pax: 10, place: 'Baghdad Airport', transport: true, ...o });
const transfer = (tourId: number, time: string, kind: 'toKarbala' | 'fromKarbala' = 'toKarbala', pax = 15) =>
  leg({ tourId, kind, time, pax, place: 'Karbala', flight: undefined });

/* ---------- 1. sub-venue transfer times ---------- */

test('Karbala transfers leave at the desk times: to Najaf 08:30, to Karbala 10:30', () => {
  assert.deepEqual(DEFAULT_SETTINGS.transferTimes, { fromKarbala: '08:30', toKarbala: '10:30' });
  const legs = [transfer(1, '14:00'), transfer(2, '06:15', 'fromKarbala'), leg({ tourId: 3 })];
  const out = withTransferTimes(legs, DEFAULT_SETTINGS.transferTimes);
  assert.equal(out[0].time, '10:30');
  assert.equal(out[0].nkerpTime, '14:00');
  assert.equal(out[1].time, '08:30');
  assert.equal(out[1].nkerpTime, '06:15');
  assert.equal(out[2], legs[2], 'arrivals are left alone');
  // applying twice changes nothing; a blank time gives NKERP's back
  assert.deepEqual(withTransferTimes(out, DEFAULT_SETTINGS.transferTimes), out);
  const back = withTransferTimes(out, { toKarbala: '', fromKarbala: '08:30' });
  assert.equal(back[0].time, '14:00');
  assert.equal(back[0].nkerpTime, undefined);
});

test('transfers at one time share vehicles', () => {
  const legs = withTransferTimes([transfer(1, '09:00'), transfer(2, '16:00')], DEFAULT_SETTINGS.transferTimes);
  const w = plan({ legs, tours: {}, edits: EMPTY_EDITS, settings: DEFAULT_SETTINGS }).waves;
  assert.equal(w.length, 1);
  assert.equal(w[0].time, '10:30');
  assert.equal(w[0].pax, 30);
});

test('vehicles, drivers and vouchers set on the old transfer pick-ups move to the new one', () => {
  const raw = [transfer(1, '09:00', 'toKarbala', 15), transfer(2, '16:00', 'toKarbala', 8)];
  const old = plan({ legs: raw, tours: {}, edits: EMPTY_EDITS, settings: DEFAULT_SETTINGS }).waves;
  assert.equal(old.length, 2);
  const [a, b] = old;
  const edits: Edits = {
    ...EMPTY_EDITS,
    waves: { [b.key]: { count: { coaster: 1 }, vajba: false } },
    vehicles: { [`${a.key}#1`]: { driver: 'Ali', driverPhone: '0780', voucher: '77' }, [`${b.key}#1`]: { driver: 'Hasan' } },
  };
  const before = plan({ legs: raw, tours: {}, edits, settings: DEFAULT_SETTINGS }).waves;
  const after = withTransferTimes(raw, DEFAULT_SETTINGS.transferTimes);
  const { edits: next, moved } = rekeyTransfers(raw, after, {}, edits, DEFAULT_SETTINGS);
  assert.equal(moved, 2);
  assert.deepEqual(Object.keys(next.waves), [after[0].key.replace(/.*/, '') + '2026-12-10|toKarbala|Karbala|10:30']);
  const w = plan({ legs: after, tours: {}, edits: next, settings: DEFAULT_SETTINGS }).waves;
  assert.equal(w.length, 1);
  // the same vehicles as before, all of them, with their drivers
  const was = before.flatMap((x) => x.vehicles.map((v) => v.type)).sort();
  assert.deepEqual(w[0].vehicles.map((v) => v.type).sort(), was);
  const drivers = w[0].vehicles.map((v) => v.driver).filter(Boolean).sort();
  assert.deepEqual(drivers, ['Ali', 'Hasan']);
  assert.equal(w[0].vehicles.find((v) => v.driver === 'Ali')!.voucher, '77');
  assert.equal(w[0].vajbaOn, false);
  // nothing is left on the old keys
  assert.ok(!Object.keys(next.vehicles).some((k) => k.startsWith(a.key + '#') || k.startsWith(b.key + '#')));
  // running it again moves nothing
  assert.equal(rekeyTransfers(after, after, {}, next, DEFAULT_SETTINGS).moved, 0);
});

test('pick-ups falling together are planned afresh for their pax, and keep their drivers', () => {
  const raw = [transfer(1, '14:00', 'toKarbala', 12), transfer(2, '17:30', 'toKarbala', 7)];
  const old = plan({ legs: raw, tours: {}, edits: EMPTY_EDITS, settings: DEFAULT_SETTINGS }).waves;
  const edits: Edits = { ...EMPTY_EDITS, vehicles: { [`${old[0].key}#1`]: { driver: 'Abbas', voucher: 'V-118' } } };
  const after = withTransferTimes(raw, DEFAULT_SETTINGS.transferTimes);
  const { edits: next } = rekeyTransfers(raw, after, {}, edits, DEFAULT_SETTINGS);
  const fresh = plan({ legs: after, tours: {}, edits: EMPTY_EDITS, settings: DEFAULT_SETTINGS }).waves[0];
  const w = plan({ legs: after, tours: {}, edits: next, settings: DEFAULT_SETTINGS }).waves[0];
  // the planner sends one bus for 19; Abbas was booked with a coaster, so his coaster stays and the rest is topped up
  assert.deepEqual(fresh.vehicles.map((v) => v.type), ['bus']);
  assert.deepEqual(next.waves[w.key]?.count, { coaster: 1 }, 'only the booked vehicle is fixed');
  const abbas = w.vehicles.filter((v) => v.driver === 'Abbas' && v.voucher === 'V-118');
  assert.equal(abbas.length, 1);
  assert.equal(abbas[0].type, 'coaster');
  assert.ok(w.vehicles.reduce((a, v) => a + v.allotted, 0) >= w.seats, 'everyone has a seat');
  assert.ok(w.vehicles.length < old.flatMap((o) => o.vehicles).length + 1, `no more vehicles than before: ${w.vehicles.map((v) => v.type)}`);
  // a driver on a kind the planner would send anyway: nothing is fixed
  const e2: Edits = { ...EMPTY_EDITS, vehicles: { [`${old[1].key}#1`]: { driver: 'Kazim' } } };
  const r2 = rekeyTransfers(raw, after, {}, { ...e2, vehicles: { ...e2.vehicles } }, DEFAULT_SETTINGS).edits;
  const w2 = plan({ legs: after, tours: {}, edits: r2, settings: DEFAULT_SETTINGS }).waves[0];
  if (old[1].vehicles[0].type === 'bus') {
    assert.equal(r2.waves[w2.key]?.count, undefined);
    assert.deepEqual(w2.vehicles.map((v) => v.type), ['bus']);
  }
  assert.equal(w2.vehicles.filter((v) => v.driver === 'Kazim').length, 1);
});

/* ---------- 3. dukhuliya ---------- */

const withDuk: Settings = {
  ...DEFAULT_SETTINGS,
  dukhuliya: [{ place: 'Najaf Airport', prices: { coaster: 10_000, bus: 25_000 } }, { place: 'Baghdad Airport', prices: { coaster: 15_000 } }],
};

test('dukhuliya is paid on departures to an airport only', () => {
  const coaster = { type: 'coaster' };
  assert.equal(dukhuliyaOf(withDuk, { kind: 'departure', place: 'Najaf Airport' }, coaster), 10_000);
  assert.equal(dukhuliyaOf(withDuk, { kind: 'departure', place: 'Baghdad Airport' }, coaster), 15_000);
  assert.equal(dukhuliyaOf(withDuk, { kind: 'arrival', place: 'Najaf Airport' }, coaster), 0, 'not on arrivals');
  assert.equal(dukhuliyaOf(withDuk, { kind: 'departure', place: 'Basra Airport' }, coaster), 0, 'no rate');
  assert.equal(dukhuliyaOf(withDuk, { kind: 'departure', place: 'Najaf Airport' }, { type: 'taxi' }), 0, 'no rate for the kind');
  assert.equal(dukhuliyaOf(withDuk, { kind: 'departure', place: 'Najaf Airport' }, { type: 'coaster', dukhuliya: false }), 0, 'switched off');
});

test('the accounts sheet has a DUKHULIYA column that adds to IQD', () => {
  const legs = [leg({ tourId: 1, kind: 'departure', place: 'Najaf Airport', pax: 10, time: '14:00', flight: 'IA 123' }),
    leg({ tourId: 2, kind: 'arrival', place: 'Najaf Airport', pax: 10, time: '05:00', flight: 'IA 124' })];
  const p = plan({ legs, tours: {}, edits: EMPTY_EDITS, settings: withDuk });
  const rows = accountRows([{ date: '2026-12-10', waves: p.waves, legs, settings: withDuk }], [], withDuk, '2026-12-10', '2026-12-10');
  const dep = rows.find((r) => r.kind === 'departure')!;
  const arr = rows.find((r) => r.kind === 'arrival')!;
  assert.equal(dep.dukhuliya, 10_000);
  assert.equal(dep.iqd, dep.amount + 10_000);
  assert.equal(arr.dukhuliya, 0);
  const csv = accountsCsv(rows, DEFAULT_SETTINGS.columns);
  const [head, ...lines] = csv.replace(/^﻿/, '').split('\r\n');
  const depLine = lines.find((l) => l.includes(',G1,'))!;
  const arrLine = lines.find((l) => l.includes(',G2,'))!;
  assert.equal(head, 'DATE,GROUP,TOUR ID,ROUTE,VEHICLE,PAX,QTY,PRICE,AMOUNT,NIDA,DUKHULIYA,VOUCHER NO.,IQD');
  assert.ok(depLine.includes(',10000,'), depLine);
  assert.ok(!arrLine.includes('10000'), arrLine);
});

/* ---------- 5. columns ---------- */

test('columns can be hidden and added from Settings', () => {
  const cols = { hidden: ['NIDA', 'USD', 'PAX'], custom: [{ id: 'X1', name: 'Bill no' }] };
  const shown = accountColumns(cols).map((c) => c.head);
  assert.deepEqual(shown, ['DATE', 'GROUP', 'TOUR ID', 'ROUTE', 'VEHICLE', 'QTY', 'PRICE', 'AMOUNT', 'DUKHULIYA', 'BILL NO', 'VOUCHER NO.', 'IQD']);
  const legs = [leg({ tourId: 1, kind: 'departure', place: 'Najaf Airport', time: '14:00', flight: 'IA 1' })];
  const edits: Edits = { ...EMPTY_EDITS };
  const p0 = plan({ legs, tours: {}, edits, settings: withDuk });
  edits.vehicles = { [p0.waves[0].vehicles[0].key]: { extra: { X1: 'B-9' } } };
  const p = plan({ legs, tours: {}, edits, settings: withDuk });
  const rows = accountRows([{ date: '2026-12-10', waves: p.waves, legs, settings: withDuk }], [], withDuk, '2026-12-10', '2026-12-10');
  const csv = accountsCsv(rows, cols).replace(/^﻿/, '').split('\r\n');
  assert.equal(csv[0].split(',').length, shown.length);
  assert.ok(csv[1].split(',').includes('B-9'));
  assert.ok(csv[2].endsWith(`TOTAL,${rows[0].iqd}`));
});

/* ---------- 2 and 4. not travelling, and the list sent to zaereen ---------- */

test('the zaereen list names who travels and who was crossed out', () => {
  const dep = leg({ tourId: 7, kind: 'departure', place: 'Najaf Airport', pax: 3, time: '14:30', flight: 'IA 123', group: 'FH TANZANIA', leader: 'Mustafa' });
  const tours: Record<string, TourInfo> = { '7': { tourId: 7, ref: 'r', short: '7', office: 'o', group: 'FH TANZANIA', leader: 'Mustafa', pax: 3,
    people: [{ id: 1, its: '1', name: 'Mustafa Bhai', gender: 'M', infant: false, lead: true }, { id: 2, its: '2', name: 'Fatema Ben', gender: 'F', infant: false, lead: false },
      { id: 3, its: '3', name: 'Husain Bhai', gender: 'M', infant: false, lead: false }] } };
  const edits: Edits = { ...EMPTY_EDITS, people: { '3': { departure: 'none' } }, hotels: { '7': 'H1' } };
  const settings: Settings = { ...DEFAULT_SETTINGS, hotels: [{ id: 'H1', name: 'Qasr Al Dur' }] };
  const p = plan({ legs: [dep], tours, edits, settings });
  assert.equal(p.waves[0].seats, 2, 'the crossed-out zair has no seat');
  assert.equal(p.waves[0].vajba, 2);
  const msg = zaereenMessage(7, p.waves, { legs: [dep], settings, hotels: edits.hotels, tours, edits }, 'en');
  assert.match(msg, /Tour 7 · FH TANZANIA/);
  assert.match(msg, /IA 123/);
  assert.match(msg, /Be ready at the hotel \(Qasr Al Dur\): \*11:00 AM\*/);   // 14:30 less 210 minutes before a Najaf flight
  assert.match(msg, /Zaereen \(2\)\*\n1\. Mustafa Bhai\n2\. Fatema Ben/);
  assert.match(msg, /Not travelling \(1\)\*\n✕ Husain Bhai/);
  assert.match(msg, /Your vehicle: Car 1 \(2 seats\)/);
  const ar = zaereenMessage(7, p.waves, { legs: [dep], settings, hotels: edits.hotels, tours, edits }, 'ar');
  assert.match(ar, /لا يسافرون/);
});
