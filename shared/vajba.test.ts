import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanAnswers, cleanForm, feedbackCsv, summarize, tourOf } from './feedback.ts';
import { plan } from './plan.ts';
import { DEFAULT_FEEDBACK, DEFAULT_SETTINGS, EMPTY_EDITS, type FeedbackResponse, type Leg, type Settings, type StockItem } from './types.ts';
import { byPacket, cleanPackets, defaultPackets, itemsFor, packetFor, stockUse } from './vajba.ts';

const item = (id: string, name: string, perPacket = 1): StockItem => ({ id, name, unit: 'pcs', perPacket, counted: 0, countedOn: '2026-12-01', received: 0, reorderDays: 3 });
const STOCK = [item('V1', 'Water bottle'), item('V2', 'Juice'), item('V3', 'Biscuits'), item('V4', 'Dates', 2)];
const leg = (o: Partial<Leg>): Leg => ({ key: o.key || `${o.kind ?? 'arrival'}|2026-12-12|${o.tourId}|0`, kind: 'arrival', date: '2026-12-12',
  time: '10:00', tourId: 1, ref: 'NKERP/TOUR/2026/1', short: '1', office: 'X', group: 'X', leader: '', pax: 10,
  place: 'Najaf Airport', transport: true, ...o });
const settings = (o: Partial<Settings> = {}): Settings => ({ ...DEFAULT_SETTINGS, vajbaPackets: defaultPackets(STOCK), ...o });

test('the starting packet kinds: every item, three items, water only', () => {
  const [full, three, water] = defaultPackets(STOCK);
  assert.equal(full.all, true);
  assert.deepEqual(three.items, ['V1', 'V2', 'V3']);
  assert.deepEqual(water.items, ['V1']);
  assert.deepEqual(defaultPackets([item('A', 'Khajur'), item('B', 'Pani bottle')])[2].items, ['B']);
});

test('a pick-up gives its own kind, else its movement’s, else the first', () => {
  const s = settings({ vajbaPacketByKind: { atraf1: 'water' } });
  assert.equal(packetFor('arrival', {}, s), 'full');
  assert.equal(packetFor('atraf1', {}, s), 'water');
  assert.equal(packetFor('atraf1', { vajbaPacket: 'three' }, s), 'three');
  assert.equal(packetFor('arrival', { vajbaPacket: 'gone' }, s), 'full', 'a kind no longer listed falls back');
  assert.equal(packetFor('arrival', {}, DEFAULT_SETTINGS), 'full');
});

test('the planner puts the packet kind on each pick-up', () => {
  const legs = [leg({ tourId: 1, pax: 20 }), leg({ tourId: 2, kind: 'atraf1', time: '16:00', place: 'Hannanah', pax: 12 })];
  const s = settings({ vajbaPacketByKind: { atraf1: 'water' } });
  const [arr, atraf] = plan({ legs, tours: {}, edits: EMPTY_EDITS, settings: s }).waves;
  assert.equal(arr.vajbaPacket, 'full');
  assert.equal(atraf.vajbaPacket, 'water');
  const edited = plan({ legs, tours: {}, edits: { ...EMPTY_EDITS, waves: { [arr.key]: { vajbaPacket: 'three' } } }, settings: s }).waves;
  assert.equal(edited[0].vajbaPacket, 'three');
  assert.deepEqual(byPacket(edited), { three: 20, water: 12 });
  assert.deepEqual(itemsFor('three', 20, s.vajbaPackets, STOCK), { V1: 20, V2: 20, V3: 20 });
  assert.deepEqual(itemsFor('full', 5, s.vajbaPackets, STOCK), { V1: 5, V2: 5, V3: 5, V4: 10 });
});

test('stock used and needed count only the items in each kind', () => {
  const kinds = defaultPackets(STOCK);
  const s = settings({ vajbaPacketByKind: { atraf1: 'water' } });
  const legs = [leg({ tourId: 1, pax: 20, date: '2026-12-13' }), leg({ tourId: 2, kind: 'atraf1', date: '2026-12-13', time: '16:00', place: 'Hannanah', pax: 12 })];
  const { waves } = plan({ legs, tours: {}, edits: EMPTY_EDITS, settings: s });
  const r = stockUse({
    stock: STOCK, kinds, waves, today: '2026-12-12', nowLocal: '2026-12-12T12:00',
    ledger: { '2026-12-11': { full: 10, water: 30 }, '2026-12-12': { three: 4 } },
    totals: { '2026-12-11': 40, '2026-12-12': 4, '2026-12-05': 7, '2026-11-20': 99 },
  });
  // water: 10 full + 30 water + 4 three + 7 from a day with only a total (a full packet); 2026-11-20 is before the count
  assert.equal(r.usedSince.V1, 10 + 30 + 4 + 7);
  assert.equal(r.usedSince.V2, 10 + 4 + 7);
  assert.equal(r.usedSince.V4, (10 + 7) * 2, 'dates: 2 a packet, full packets only');
  assert.equal(r.neededFor.V1, 20 + 12);
  assert.equal(r.neededFor.V2, 20, 'no juice in water-only packets');
});

test('packet kinds typed on the page are made safe', () => {
  const out = cleanPackets([
    { id: 'full', name: ' Full ', all: true, items: ['V1'] },
    { id: 'water', name: 'Water', items: ['V1', 'NOPE', 'V1'] },
    { id: 'water', name: 'Second water', items: [] },
    { name: '', items: ['V2'] },
    { id: 'bad id!', name: 'Juice', ar: ' عصير ', items: ['V2'] },
  ], STOCK);
  assert.deepEqual(out.map((p) => p.name), ['Full', 'Water', 'Second water', 'Juice']);
  assert.deepEqual(out[0].items, [], 'a full packet holds every item');
  assert.deepEqual(out[1].items, ['V1']);
  assert.notEqual(out[2].id, 'water', 'ids stay unique');
  assert.match(out[3].id, /^p/);
  assert.equal(out[3].ar, 'عصير');
});

test('the feedback form always has six questions', () => {
  const f = cleanForm({ questions: [{ id: 'x', text: ' How was the bus? ', type: 'rating' }, { id: 'y', text: '', type: 'bogus' as never }] });
  assert.equal(f.questions.length, 6);
  assert.deepEqual(f.questions.map((q) => q.id), ['q1', 'q2', 'q3', 'q4', 'q5', 'q6']);
  // a form kept with the old four questions gets the snacks and group leader questions
  const old = cleanForm({ title: 'Our form', questions: DEFAULT_FEEDBACK.questions.slice(0, 4).map((q) => ({ ...q, text: q.text + '!' })) });
  assert.equal(old.questions[3].text, 'Anything we can do better?!');
  assert.deepEqual(old.questions.slice(4).map((q) => [q.text, q.type]), [['How were the snacks?', 'rating'], ['Did your group leader guide you during the trip?', 'yesno']]);
  assert.equal(old.questions[5].ar, 'هل أرشدكم مسؤول مجموعتكم خلال الرحلة؟');
  assert.equal(f.questions[0].text, 'How was the bus?');
  assert.equal(f.questions[0].ar, undefined, 'new words drop the old Arabic');
  assert.equal(f.questions[1].text, DEFAULT_FEEDBACK.questions[1].text);
  assert.equal(f.questions[1].type, 'yesno');
  assert.equal(f.open, true);
  assert.equal(cleanForm({ open: false }).open, false);
});

test('answers are checked against the form', () => {
  const f = cleanForm(DEFAULT_FEEDBACK);
  assert.equal(cleanAnswers(f, { answers: {} }), null);
  assert.equal(cleanAnswers(f, { answers: { q1: 9, q2: 'yes', q3: 2.5, q4: '   ' } }), null);
  const a = cleanAnswers(f, { answers: { q1: 5, q2: false, q3: '3', q4: '  More water  please ', q9: 'x' } })!;
  assert.deepEqual(a.map((x) => [x.id, x.value]), [['q1', 5], ['q2', false], ['q3', 3], ['q4', 'More water please']]);
  assert.equal(a[0].text, f.questions[0].text);
  assert.equal(tourOf('3556'), '3556');
  assert.equal(tourOf('NKERP/TOUR/2026/3556'), '3556');
  assert.equal(tourOf('<script>'), undefined);
});

test('feedback is summed up per question and goes to Excel', () => {
  const f = cleanForm(DEFAULT_FEEDBACK);
  const r = (id: string, q1: number, q2: boolean, q4?: string): FeedbackResponse => ({ id, at: Date.parse('2026-12-12T07:00:00Z'), tour: '3556', lang: 'en',
    answers: [{ id: 'q1', text: '', type: 'rating', value: q1 }, { id: 'q2', text: '', type: 'yesno', value: q2 }, ...(q4 ? [{ id: 'q4', text: '', type: 'text' as const, value: q4 }] : [])] });
  const s = summarize(f, [r('a', 5, true, 'Good, thanks'), r('b', 4, false), r('c', 4, true)]);
  assert.equal(s[0].average, 4.3);
  assert.deepEqual(s[0].stars, [0, 0, 0, 2, 1]);
  assert.equal(s[1].yes, 2);
  assert.equal(s[1].answered, 3);
  assert.equal(s[2].answered, 0);
  assert.deepEqual(s[3].recent, ['Good, thanks']);
  const csv = feedbackCsv(f, [r('a', 5, true, 'Good, "really"')]);
  assert.match(csv, /^﻿Time \(Najaf\),Tour,Language,1\. How was/);
  assert.match(csv, /2026-12-12 10:00,3556,English,5,Yes,,"Good, ""really"""/);
});
