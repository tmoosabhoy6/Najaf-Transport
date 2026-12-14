import { test } from 'node:test';
import assert from 'node:assert/strict';
import { barnamajCards, barnamajText, cleanBarnamajDay, pickupAt, timeLabel } from './barnamaj.ts';
import { pickupTime, plan } from './plan.ts';
import { DEFAULT_SETTINGS, EMPTY_EDITS, type Leg, type Wave } from './types.ts';

const leg = (o: Partial<Leg>): Leg => ({ key: `departure|2026-12-15|${o.tourId}|0`, kind: 'departure', date: '2026-12-15', time: '04:30',
  tourId: 1, ref: 'R', short: String(o.tourId ?? 1), office: 'X', group: 'G' + (o.tourId ?? 1), leader: 'L', pax: 10,
  place: 'Najaf Airport', flight: 'G9 372', transport: true, ...o });

test('pick-ups before midnight fall on the day before the flight', () => {
  assert.equal(pickupAt('2026-12-15T04:30', '01:00'), '2026-12-15T01:00');
  assert.equal(pickupAt('2026-12-15T02:00', '22:00'), '2026-12-14T22:00');
  assert.equal(pickupAt('2026-12-15T10:00', undefined), '2026-12-15T10:00');
});

test('the time is said from today: tonight, after midnight, tomorrow, or the day', () => {
  assert.equal(timeLabel('2026-12-14T22:00', '2026-12-14', 'en'), '10:00 PM tonight');
  assert.equal(timeLabel('2026-12-14T09:00', '2026-12-14', 'en'), '9:00 AM today');
  assert.equal(timeLabel('2026-12-15T01:00', '2026-12-14', 'en'), '1:00 AM tonight, after midnight');
  assert.equal(timeLabel('2026-12-15T14:00', '2026-12-14', 'en'), '2:00 PM tomorrow');
  assert.match(timeLabel('2026-12-17T14:00', '2026-12-14', 'en'), /^2:00 PM · Thursday 17 December$/);
  assert.equal(timeLabel('2026-12-14T22:00', '2026-12-14', 'ar'), '10:00 م الليلة');
});

test('one card per flight, with its groups, vehicles and the desk’s own words', () => {
  const legs = [
    leg({ tourId: 1, group: 'FH Kenya', pax: 1, flight: 'MS 628', place: 'Baghdad Airport', time: '06:00' }),
    leg({ tourId: 2, group: 'Huseni', pax: 16 }),
    leg({ tourId: 3, group: 'Shahi', pax: 34 }),
    leg({ tourId: 4, group: 'Own way', pax: 5, transport: false }),
    leg({ tourId: 5, group: 'Arriving', kind: 'arrival', key: 'arrival|2026-12-15|5|0' }),
  ];
  const s = DEFAULT_SETTINGS;
  const p = plan({ legs, tours: {}, edits: EMPTY_EDITS, settings: s });
  const when = (w: Wave) => ({ flightAt: `${w.date}T${w.time}`, pickup: pickupTime(w, s) });
  const base = { date: '2026-12-15', today: '2026-12-14', waves: p.waves, legs, seatsByLeg: p.seatsByLeg, settings: s, lang: 'en' as const, when };
  const cards = barnamajCards(base);
  assert.deepEqual(cards.map((c) => c.flight), ['MS 628', 'G9 372'], 'in the order they leave Najaf; arrivals left out');
  const g9 = cards[1];
  assert.deepEqual(g9.groups, [{ name: 'Huseni', pax: 16 }, { name: 'Shahi', pax: 34 }], 'a tour on its own transport is not listed');
  assert.equal(g9.pax, 50);
  assert.equal(g9.place, 'Najaf Airport');
  assert.ok(g9.transport.length > 0, 'the plan’s vehicles');
  assert.equal(g9.time, g9.autoTime);
  assert.equal(cards[0].autoTime, '10:00 PM tonight', 'Baghdad: 8 h before a 06:00 flight');

  const typed = barnamajCards({ ...base, day: { cards: { [g9.key]: { transport: 'Bus (from Al Imara)', time: '1:00 AM', hide: false }, [cards[0].key]: { hide: true } } } });
  assert.equal(typed[1].transport, 'Bus (from Al Imara)');
  assert.equal(typed[1].time, '1:00 AM');
  assert.equal(typed[0].hide, true);

  const text = barnamajText('2026-12-15', typed, [{ id: 'n1', title: 'For all zaereen', text: 'Collect your bag tags.', time: '1:00 PM – 2:00 PM' }], 'en');
  assert.doesNotMatch(text, /MS 628/, 'a hidden flight is left out');
  assert.match(text, /\*G9 372\* · Najaf Airport\nTransport: Bus \(from Al Imara\)\nTime: \*1:00 AM\*\n• Huseni: 16 pax\n• Shahi: 34 pax/);
  assert.match(text, /📌 \*For all zaereen\*\nCollect your bag tags\.\nTime: \*1:00 PM – 2:00 PM\*/);
});

test('what the Worker keeps of a typed day', () => {
  assert.equal(cleanBarnamajDay(null), null);
  assert.equal(cleanBarnamajDay({ cards: { a: { transport: '  ' } } }), null);
  const day = cleanBarnamajDay({ cards: { a: { transport: ' Taxi ', hide: 'yes' }, b: 5 }, notices: [{ id: 'x', title: 'T', text: 'y'.repeat(2000), time: 3 }], junk: 1 });
  assert.deepEqual(day?.cards, { a: { transport: 'Taxi' } });
  assert.equal(day?.notices?.[0].text.length, 1000);
  assert.equal(day?.notices?.[0].time, undefined);
  assert.equal(cleanBarnamajDay({ notices: Array.from({ length: 9 }, (_, i) => ({ id: String(i), title: '', text: '' })) })?.notices?.length, 6);
});
