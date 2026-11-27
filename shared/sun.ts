/**
 * Sunrise and sunset for Najaf (32.00°N, 44.33°E, UTC+3, no daylight saving), good to a few minutes.
 * NOAA's low-precision solar equations. The day ribbon shades its night hours with this.
 */
const LAT = 32.0, LON = 44.33, TZ_MIN = 180;
const rad = (d: number) => (d * Math.PI) / 180;

/** Minutes after local midnight for sunrise and sunset on a YYYY-MM-DD date. */
export function sunTimes(date: string): { rise: number; set: number } {
  const d = new Date(date + 'T12:00:00Z');
  const dayOfYear = Math.round((d.getTime() - Date.UTC(d.getUTCFullYear(), 0, 1, 12)) / 86_400_000) + 1;
  const g = ((2 * Math.PI) / 365) * (dayOfYear - 1);
  const eqTime = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g)
    - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const hourAngle = (Math.acos(Math.cos(rad(90.833)) / (Math.cos(rad(LAT)) * Math.cos(decl)) - Math.tan(rad(LAT)) * Math.tan(decl)) * 180) / Math.PI;
  const noon = 720 - 4 * LON - eqTime + TZ_MIN;
  return { rise: Math.round(noon - 4 * hourAngle), set: Math.round(noon + 4 * hourAngle) };
}
