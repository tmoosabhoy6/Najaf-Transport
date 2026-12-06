import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accountRows, accountsCsv, sheetDate } from './accounts.ts';
import { listPrice, plan, routeCode } from './plan.ts';
import { fold, parseDate, searchTours, type TourDoc } from './search.ts';
import { DEFAULT_SETTINGS, EMPTY_EDITS, type Leg, type Settings } from './types.ts';

const leg = (o: Partial<Leg>): Leg => ({ key: o.key || `arrival|2026-12-06|${o.tourId}|0`, kind: 'arrival', date: '2026-12-06',
  time: '03:20', tourId: 1, ref: 'NKERP/TOUR/2026/1', short: '1', office: 'X', group: 'X', leader: '', pax: 10,
  place: 'Baghdad Airport', flight: 'MS 627', transport: true, ...o });

test('route codes follow the accounts workbook', () => {
  assert.equal(routeCode('arrival', 'Baghdad Airport'), 'N-BA-N');
  assert.equal(routeCode('arrival', 'Najaf Airport'), 'N-NA-N');
  assert.equal(routeCode('departure', 'Najaf Airport'), 'N-NA');
  assert.equal(routeCode('toKarbala', ''), 'N-K');
  assert.equal(routeCode('fromKarbala', ''), 'K-N');
  assert.equal(routeCode('atraf1', 'Hannanah'), 'HANNANA');
});

test('list prices are found by route code, whatever the case', () => {
  const s = { routes: [{ code: 'N-BA-N', prices: { bus: 350000, coaster: 0 } }] };
  assert.equal(listPrice(s, 'n-ba-n', 'bus'), 350000);
  assert.equal(listPrice(s, 'N-BA-N', 'coaster'), undefined);
  assert.equal(listPrice(s, 'N-K', 'bus'), undefined);
});

test('dates typed in search, day first', () => {
  const today = '2026-12-06';
  assert.equal(parseDate('2026-12-06', today), '2026-12-06');
  assert.equal(parseDate('6/12', today), '2026-12-06');
  assert.equal(parseDate('06/12/2026', today), '2026-12-06');
  assert.equal(parseDate('6 dec', today), '2026-12-06');
  assert.equal(parseDate('Dec 6', today), '2026-12-06');
  assert.equal(parseDate('2/1', today), '2027-01-02');     // the nearest year
  assert.equal(parseDate('31/2', today), null);
  assert.equal(parseDate('3556', today), null);
  assert.equal(parseDate('MS 627', today), null);
});

test('Arabic is folded for search', () => {
  assert.equal(fold('أحمد  علي'), 'احمد علي');
  assert.equal(fold('فاطمة'), 'فاطمه');
  assert.equal(fold('مُحَمَّد'), 'محمد');
});

test('search finds a tour by ID, flight, zair, ITS and date, with its whole stay', () => {
  const legs = [
    leg({ tourId: 3556, short: '3556', key: 'a', group: 'FH UAE', date: '2026-12-04', flight: 'FZ 222' }),
    leg({ tourId: 3556, short: '3556', key: 'b', kind: 'departure', group: 'FH UAE', date: '2026-12-09', time: '14:00', place: 'Najaf Airport', flight: 'FZ 223' }),
  ];
  const doc: TourDoc = { tourId: 3556, short: '3556', ref: 'NKERP/TOUR/2026/3556', group: 'FH UAE', leader: 'Mulla Hasan', office: 'Faiz e Husaini UAE',
    pax: 20, hotel: 'Qasr Al Dur', people: [{ name: 'Fatema Ali', its: '20334455' }, { name: 'Husain Ali', its: '20334456' }], legs, extra: '' };
  const other: TourDoc = { ...doc, tourId: 4000, short: '4000', ref: 'r', group: 'Al Anwar', leader: '', office: 'Al Anwar', hotel: undefined,
    people: [], legs: [leg({ tourId: 4000, short: '4000', key: 'c', date: '2026-12-07', flight: 'IA 112' })] };
  const moves = (ls: Leg[]) => ls.map((l) => ({ legKey: l.key, kind: l.kind, date: l.date, time: l.time, place: l.place, flight: l.flight, pax: l.pax, vehicles: [], past: false }));
  const run = (q: string) => searchTours(q, [doc, other], [], '2026-12-06', '2026-12-06T10:00', moves);

  const byId = run('3556');
  assert.equal(byId.tours.length, 1);
  assert.equal(byId.tours[0].exact, true);
  assert.deepEqual(byId.tours[0].moves.map((m) => [m.date, m.past]), [['2026-12-04', true], ['2026-12-09', false]]);
  assert.equal(run('fz222').tours[0]?.tourId, 3556);
  assert.equal(run('FZ 223').tours[0]?.tourId, 3556);
  const byItS = run('20334456');
  assert.deepEqual(byItS.tours[0].people.map((p) => p.name), ['Husain Ali']);
  assert.deepEqual(run('fatema').tours[0].people.map((p) => p.its), ['20334455']);
  assert.equal(run('qasr').tours[0]?.tourId, 3556);
  const byDate = run('7/12');
  assert.equal(byDate.date, '2026-12-07');
  assert.deepEqual(byDate.tours.map((t) => t.tourId), [4000]);
  assert.equal(run('nobody here').tours.length, 0);

  // the way people actually type it
  assert.deepEqual(run('ITS 20334456').tours[0]?.people.map((p) => p.name), ['Husain Ali']);
  assert.deepEqual(run('2033445').tours[0]?.people.length, 2);                 // the first digits of an ITS
  assert.equal(run('#3556').tours[0]?.tourId, 3556);
  assert.equal(run('tour 3556').tours[0]?.tourId, 3556);
  assert.equal(run('flight IA 112').tours[0]?.tourId, 4000);
  assert.deepEqual(run('3556, 4000').tours.map((t) => t.tourId).sort(), [3556, 4000]);
  assert.deepEqual(run('Hussain').tours[0]?.people.map((p) => p.name), ['Husain Ali']);   // close spelling, when nothing matches exactly
  assert.deepEqual(run('Fatima').tours[0]?.people.map((p) => p.name), ['Fatema Ali']);
  assert.equal(run('Anwar').tours[0]?.tourId, 4000);
});

test('vajba can be switched off or counted by hand on one pick-up', () => {
  const legs = [leg({ tourId: 1, pax: 30 })];
  const auto = plan({ legs, tours: {}, edits: EMPTY_EDITS, settings: DEFAULT_SETTINGS }).waves[0];
  assert.equal(auto.vajba, 30);
  const off = plan({ legs, tours: {}, edits: { ...EMPTY_EDITS, waves: { [auto.key]: { vajba: false } } }, settings: DEFAULT_SETTINGS }).waves[0];
  assert.equal(off.vajbaOn, false);
  assert.equal(off.vajba, 0);
  const typed = plan({ legs, tours: {}, edits: { ...EMPTY_EDITS, waves: { [auto.key]: { vajbaCount: 45 } } }, settings: DEFAULT_SETTINGS }).waves[0];
  assert.equal(typed.vajba, 45);
});

test('a fixed vehicle mix is kept, and extra kinds can be added', () => {
  const legs = [leg({ tourId: 1, pax: 30 })];
  const auto = plan({ legs, tours: {}, edits: EMPTY_EDITS, settings: DEFAULT_SETTINGS }).waves[0];
  const kinds = Object.keys(DEFAULT_SETTINGS.fleet);
  const extra = kinds.find((k) => k !== auto.vehicles[0].type)!;
  const fixed = plan({ legs, tours: {}, edits: { ...EMPTY_EDITS, waves: { [auto.key]: { count: { [auto.vehicles[0].type]: 1, [extra]: 1 } } } }, settings: DEFAULT_SETTINGS }).waves[0];
  assert.equal(fixed.manual, true);
  assert.equal(fixed.vehicles.length, 2);
  assert.deepEqual(fixed.vehicles.map((v) => v.type).sort(), [auto.vehicles[0].type, extra].sort());
});

test('accounts: one line per vehicle kind and price, list prices, typed prices, NIDA and private cars', () => {
  const settings: Settings = { ...DEFAULT_SETTINGS, routes: [{ code: 'N-BA-N', prices: { bus: 350000 } }] };
  const legs = [leg({ tourId: 1, short: '3556', group: 'FH UAE', pax: 90 })];
  const out = plan({ legs, tours: {}, edits: EMPTY_EDITS, settings });
  const w = out.waves[0];
  assert.equal(w.route, 'N-BA-N');
  const day = { date: w.date, waves: out.waves, legs, settings };
  const car = { id: 'C1', date: '2026-12-06', time: '09:00', passenger: 'Guest', phone: '', pax: 2, from: 'Hotel', to: 'Haram', trip: 'City' as const,
    car: 'GMC', driver: '', driverPhone: '', staff: '', tour: '', status: 'Done' as const, notes: '', createdAt: 0, price: 25000 };
  const rows = accountRows([day], [car], settings, '2026-12-06', '2026-12-06');
  const buses = rows.filter((r) => r.type === 'bus');
  assert.equal(buses.length, 1);
  assert.equal(buses[0].price, 350000);
  assert.equal(buses[0].listed, true);
  assert.equal(buses[0].amount, 350000 * buses[0].qty);
  assert.equal(buses[0].tourIds, '3556');
  const carRow = rows.find((r) => r.kind === 'car')!;
  assert.equal(carRow.iqd, 25000);
  assert.equal(rows.filter((r) => r.kind === 'car').length, 1);
  assert.deepEqual(accountRows([day], [car], settings, '2026-12-07', '2026-12-08'), []);

  const csv = accountsCsv(rows);
  assert.ok(csv.startsWith('﻿DATE,GROUP,TOUR ID'));
  assert.ok(csv.includes('06-Dec-26'));
  assert.ok(csv.trim().endsWith(`TOTAL,${rows.reduce((s, r) => s + r.iqd, 0)},`));
  assert.equal(sheetDate('2026-11-08'), '08-Nov-26');
});
