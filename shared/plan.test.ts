import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cheapestMix, flightNumber, groupName, plan } from './plan.ts';
import { DEFAULT_SETTINGS, EMPTY_EDITS, type Leg } from './types.ts';

const leg = (o: Partial<Leg>): Leg => ({ key: o.key || `arrival|2026-11-28|${o.tourId}|0`, kind: 'arrival', date: '2026-11-28',
  time: '03:20', tourId: 1, ref: 'NKERP/TOUR/2026/1', short: '1', office: 'X', group: 'X', leader: '', pax: 10,
  place: 'Baghdad Airport', flight: 'MS 627', transport: true, ...o });

test('group names follow Barnamaj', () => {
  assert.equal(groupName('Faiz E Husaini UAE Travels LLC'), 'FH UAE');
  assert.equal(groupName('Faize Husaini Trust Tanzania'), 'FH TANZANIA');
  assert.equal(groupName('Fayz E Husayni Trust Mumbai'), 'FH MUMBAI');
  assert.equal(groupName('Faiz e Husaini America'), 'FH AMERICA');
  assert.equal(groupName('Al Anwar Tours'), 'Al Anwar');
  assert.equal(groupName('Shahi International Tours'), 'Shahi');
  assert.equal(groupName('KUN HR'), 'KUN HR');
});

test('flight numbers', () => {
  assert.equal(flightNumber('FZ 222 EVE'), 'FZ222');
  assert.equal(flightNumber('MS 627'), 'MS627');
  assert.equal(flightNumber('NA'), null);
  assert.equal(flightNumber('NA 7AM'), null);
  assert.equal(flightNumber('G9 368'), 'G9368');
  assert.equal(flightNumber('6E 1234'), '6E1234');
});

test('10 zaereen with luggage get one coaster; 40 get a bus', () => {
  assert.deepEqual(cheapestMix(10, 'arrival', DEFAULT_SETTINGS), ['coaster']);
  assert.deepEqual(cheapestMix(40, 'arrival', DEFAULT_SETTINGS), ['bus']);
  assert.deepEqual(cheapestMix(45, 'atraf1', DEFAULT_SETTINGS), ['bus']);
});

test('groups on one flight share vehicles and stay whole', () => {
  const legs = [leg({ tourId: 1, short: '1', pax: 30 }), leg({ tourId: 2, short: '2', pax: 8 }), leg({ tourId: 3, short: '3', pax: 2, time: '03:40' })];
  const out = plan({ legs, tours: {}, edits: EMPTY_EDITS, settings: DEFAULT_SETTINGS });
  assert.equal(out.waves.length, 1);
  const w = out.waves[0];
  assert.equal(w.seats, 40);
  assert.equal(w.vehicles.length, 1);
  assert.equal(w.vehicles[0].type, 'bus');
  assert.equal(w.vajba, 40);
});

test('private and not-going seats are removed', () => {
  const legs = [leg({ tourId: 1, pax: 12 })];
  const edits = { ...EMPTY_EDITS, legs: { [legs[0].key]: { privatePax: 2 } } };
  const out = plan({ legs, tours: {}, edits, settings: DEFAULT_SETTINGS });
  assert.equal(out.waves[0].seats, 10);
  assert.equal(out.waves[0].vehicles[0].type, 'coaster');
});

test('per-person ticks win when the tour moves together', () => {
  const legs = [leg({ tourId: 7, pax: 3, kind: 'atraf1', place: 'Hannanah, Kumail, Kufa', flight: undefined, key: 'atraf1|2026-11-28|7|0' })];
  const tours = { '7': { tourId: 7, ref: 'r', short: '7', office: 'o', group: 'o', leader: '', pax: 3,
    people: [1, 2, 3].map((id) => ({ id, its: String(id), name: 'p' + id, gender: 'M', infant: false, lead: false })) } };
  const edits = { ...EMPTY_EDITS, people: { '2': { atraf1: 'none' as const }, '3': { atraf1: 'private' as const } } };
  const out = plan({ legs, tours, edits, settings: DEFAULT_SETTINGS });
  assert.equal(out.seatsByLeg[legs[0].key].seats, 1);
  assert.equal(out.waves[0].skipped, 1);
});

test('a coaster given only 10 of its 20 seats', () => {
  const legs = [leg({ tourId: 1, pax: 18, kind: 'atraf2', place: 'Moulana Rushaid', flight: undefined, key: 'a2' })];
  const first = plan({ legs, tours: {}, edits: EMPTY_EDITS, settings: DEFAULT_SETTINGS });
  const vk = first.waves[0].vehicles[0].key;
  const edits = { ...EMPTY_EDITS, vehicles: { [vk]: { allotted: 10 } } };
  const out = plan({ legs, tours: {}, edits, settings: DEFAULT_SETTINGS });
  const seated = out.waves[0].vehicles.reduce((a, v) => a + v.seated, 0);
  assert.equal(out.waves[0].vehicles[0].seated, 10);
  assert.equal(seated, 18);
});

test('one flight number at two times of a day gives two pick-ups, and no tour is lost', () => {
  const legs = [
    leg({ tourId: 1, short: '4113', pax: 2, time: '07:00', place: 'Najaf Airport', flight: 'IA 442' }),
    leg({ tourId: 2, short: '3333', pax: 3, time: '12:00', place: 'Najaf Airport', flight: 'G9 368' }),
    leg({ tourId: 3, short: '2991', pax: 7, time: '17:55', place: 'Najaf Airport', flight: 'IA 442' }),
  ];
  const { waves } = plan({ legs, tours: {}, edits: EMPTY_EDITS, settings: DEFAULT_SETTINGS });
  assert.equal(waves.length, 3);
  assert.equal(waves.reduce((a, w) => a + w.pax, 0), 12);
  assert.equal(new Set(waves.map((w) => w.key)).size, 3);
  // the later pick-up keeps the plain key, so edits made before this fix stay with the pick-up they were made on
  assert.equal(waves.find((w) => w.time === '17:55')!.key, '2026-11-28|arrival|Najaf Airport|IA442');
  assert.equal(waves.find((w) => w.time === '07:00')!.key, '2026-11-28|arrival|Najaf Airport|IA442@07:00');
});
