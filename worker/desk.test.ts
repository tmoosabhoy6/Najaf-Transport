import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS } from '../shared/types.ts';
import { isVehicle, mergeLists, strayKinds } from './desk.ts';

test('name boards in the desk vehicle list are not vehicle kinds', () => {
  assert.equal(isVehicle({ name: 'FLY DUBAI', seats: 0 }), false);
  assert.equal(isVehicle({ name: 'Hiace', seats: 12 }), true);
  assert.equal(isVehicle({ name: 'Pickup', seats: 0 }), true);
  const { settings } = mergeLists(DEFAULT_SETTINGS, { vehicles: [{ id: 'X1', name: 'EMIRATES', seats: 0 }, { id: 'X2', name: 'Hiace', seats: 12 }] } as never);
  assert.equal(settings.fleet.X1, undefined);
  assert.equal(settings.fleet.X2?.seats, 12);
});

test('stray kinds go unless used or built in', () => {
  const s = { ...DEFAULT_SETTINGS, fleet: { ...DEFAULT_SETTINGS.fleet,
    A: { name: 'QATAR AIR', icon: 'car' as const, seats: 0, luggageSeats: 0, cost: 0.3, auto: false },
    B: { name: 'NAJAF APT 1', icon: 'car' as const, seats: 0, luggageSeats: 0, cost: 0.3, auto: false } } };
  assert.deepEqual(strayKinds(s, new Set(['B']), new Set(Object.keys(DEFAULT_SETTINGS.fleet))), ['A']);
});
