import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseNjf } from './njf.ts';

test('reads Atraf 1 and 2 with clocks and pax from an NJF - 26 block', () => {
  const rows: unknown[][] = [];
  const put = (r: number, a: unknown, lt: unknown[]) => { rows[r] = [a, ...Array(10).fill(''), ...lt]; };
  put(0, '27/11/2026', []);
  put(7, '', ['27-11-26', 'Atraaf Hannaanah', 'from Burhani Faiz', '1:30 PM', '', 'Friday', '', 'from Burhani Faiz', '']);
  put(8, '', ['Tour ID', 'Group', 'Group Leader', 'Pax 52', '', 'Tour ID', 'Group', 'Group Leader', 'Pax 15']);
  put(9, '', [3692, 'Al Husain', 'Mustafa b Bandukwala', 2, '', 2694, 'Fatemi', 'Fizza b Jamali', 15]);
  put(10, '', [3045, 'Amatullah Aai', 'Shabbir b Champawala', 50, '', '', '', '', '']);
  put(11, '28/11/2026', []);
  const colA = rows.map((r) => [r?.[0] ?? '']);
  const grid = rows.map((r) => (r ?? []).slice(11, 20));
  const tours = new Map([['3692', { tourId: 428791100, ref: 'NKERP/TOUR/2026/3692', short: '3692', office: 'Al Husain Tours', group: 'Al Husain', leader: 'Mustafa Bandukwala' }]]);
  const out = parseNjf(colA, grid, tours);
  const a1 = out.legs.filter((l) => l.kind === 'atraf1');
  const a2 = out.legs.filter((l) => l.kind === 'atraf2');
  assert.equal(a1.length, 2);
  assert.equal(a1.reduce((s, l) => s + l.pax, 0), 52);
  assert.equal(a1[0].time, '13:30');
  assert.equal(a1[0].tourId, 428791100);
  assert.equal(a2[0].time, '08:00');            // blank clock falls back to the standing Moulana Rushaid time
  assert.equal(a2[0].pax, 15);
  assert.equal(a2[0].tourId, -2694);            // not in NKERP yet: kept, keyed by its Tour ID
  assert.deepEqual(out.dates, ['2026-11-27', '2026-11-28']);
});
