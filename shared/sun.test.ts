import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sunTimes } from './sun.ts';

const near = (got: number, hhmm: string, tolerance = 8) => {
  const [h, m] = hhmm.split(':').map(Number);
  assert.ok(Math.abs(got - (h * 60 + m)) <= tolerance, `${Math.floor(got / 60)}:${String(got % 60).padStart(2, '0')} is not within ${tolerance} min of ${hhmm}`);
};

test('Najaf sunrise and sunset through the year', () => {
  near(sunTimes('2026-06-21').rise, '04:53');
  near(sunTimes('2026-06-21').set, '19:13');
  near(sunTimes('2026-12-21').rise, '07:01');
  near(sunTimes('2026-12-21').set, '17:01');
  near(sunTimes('2026-03-20').rise, '06:09');
  near(sunTimes('2026-03-20').set, '18:15');
});

test('day length follows the season and noon stays near 12:00', () => {
  const summer = sunTimes('2026-06-21'), winter = sunTimes('2026-12-21');
  assert.ok(summer.set - summer.rise > 14 * 60 && winter.set - winter.rise < 10.5 * 60);
  for (const d of ['2026-01-15', '2026-04-15', '2026-07-15', '2026-11-28']) {
    const { rise, set } = sunTimes(d);
    assert.ok(Math.abs((rise + set) / 2 - 12 * 60) < 25, d);
  }
});
