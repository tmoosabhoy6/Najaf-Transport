/**
 * Live flight times. NKERP keeps the time the tour operator typed; airlines move flights. This reads the
 * public Flightradar24 flight list for a flight number and picks the leg that matches the NKERP date and
 * airport, so the Board can show "NKERP 03:20 · airline 03:55 (+35)".
 */
import { flightNumber } from '../shared/plan.ts';
import type { FlightStatus } from '../shared/types.ts';

const AIRPORTS: Record<string, string> = {
  'baghdad airport': 'BGW', 'najaf airport': 'NJF', 'basra airport': 'BSR', 'erbil airport': 'EBL',
};
export const airportCode = (place: string) => AIRPORTS[place.trim().toLowerCase()] ?? '';

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36';
const localIso = (epoch?: number | null) => (epoch ? new Date((epoch + 3 * 3600) * 1000).toISOString().slice(0, 16) : undefined);

export async function checkFlight(code: string, dir: 'arrival' | 'departure', nkerpLocal: string, place: string): Promise<FlightStatus> {
  const number = flightNumber(code)!;
  const airport = airportCode(place);
  const status: FlightStatus = { code: number, date: nkerpLocal.slice(0, 10), dir, airport, nkerp: nkerpLocal, checkedAt: Date.now() };
  const res = await fetch(`https://api.flightradar24.com/common/v1/flight/list.json?query=${number}&fetchBy=flight&page=1&limit=25`, {
    headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) return { ...status, error: `Flight lookup answered HTTP ${res.status}` };
  const body = await res.json().catch(() => null) as any;
  const rows: any[] = body?.result?.response?.data ?? [];
  const target = Date.parse(nkerpLocal + 'Z');
  let best: { row: any; gap: number } | null = null;
  for (const row of rows) {
    const end = dir === 'arrival' ? row?.airport?.destination : row?.airport?.origin;
    if (airport && end?.code?.iata && end.code.iata !== airport) continue;
    const sched = dir === 'arrival' ? row?.time?.scheduled?.arrival : row?.time?.scheduled?.departure;
    if (!sched) continue;
    const gap = Math.abs((sched + 3 * 3600) * 1000 - target);
    if (gap <= 14 * 3600_000 && (!best || gap < best.gap)) best = { row, gap };
  }
  if (!best) return { ...status, error: rows.length ? 'No matching flight on this date' : 'Flight not found' };
  const t = best.row.time;
  const pick = (o: any) => (dir === 'arrival' ? o?.arrival : o?.departure);
  const from = best.row.airport?.origin?.code?.iata, to = best.row.airport?.destination?.code?.iata;
  return {
    ...status,
    scheduled: localIso(pick(t.scheduled)),
    estimated: localIso(pick(t.estimated)),
    actual: localIso(pick(t.real)),
    status: String(best.row.status?.text ?? '').trim() || undefined,
    route: from && to ? `${from} → ${to}` : undefined,
  };
}
