import { diffMin, flightKey, liveTime, pickupTime } from '../shared/plan.ts';
import type { FlightStatus, Wave } from '../shared/types.ts';
import type { Board } from './api.ts';
import { dayParts, nowLocal } from './util.ts';

/** Under this the airline and NKERP agree; from this on the board shows the airline's time. */
export const MOVED_MIN = 10;
/** Worth a line in "Needs you". */
export const NOTICE_MIN = 15;
/** A gap this wide is almost never a delay: the flight number or date in NKERP probably matches another flight. */
export const SUSPECT_MIN = 360;

export function waveLive(w: Wave, board: Board) {
  for (const f of w.flights) {
    const live = liveTime(board.flights[flightKey(f, w.date, w.kind)]);
    if (live) return { live, drift: diffMin(`${w.date}T${w.time}`, live) };
  }
  return null;
}

export interface WaveView {
  /** The time to run the desk by: the airline's when it has moved, otherwise NKERP's. */
  time: string;
  /** Local ISO stamp of that time (it can fall on the day before or after the wave's date). */
  at: string;
  moved: boolean;
  suspect: boolean;
  drift: number;
  /** "Fri" when the airline's time falls on another day than the wave. */
  otherDay?: string;
  pickup?: string;
  past: boolean;
  flights: FlightStatus[];
}

export function waveView(w: Wave, board: Board, now = nowLocal()): WaveView {
  const l = waveLive(w, board);
  const drift = l?.drift ?? 0;
  const suspect = !!l && Math.abs(drift) >= SUSPECT_MIN;
  const moved = !!l && !suspect && Math.abs(drift) >= MOVED_MIN;
  const at = moved ? l!.live.slice(0, 16) : `${w.date}T${w.time}`;
  const time = at.slice(11, 16);
  return {
    time, at, moved, suspect, drift,
    otherDay: moved && at.slice(0, 10) !== w.date ? dayParts(at.slice(0, 10), board.today).weekday : undefined,
    pickup: pickupTime(w, board.settings, moved ? time : undefined),
    past: at < now.slice(0, 16) && w.date <= board.today,
    flights: w.flights.map((f) => board.flights[flightKey(f, w.date, w.kind)]).filter(Boolean),
  };
}

/** "04:55", or "Fri 21:00" when the stamp is on another day than `date`. */
export function clockOn(iso: string, date: string, today: string) {
  const t = iso.slice(11, 16);
  return iso.slice(0, 10) === date ? t : `${dayParts(iso.slice(0, 10), today).weekday} ${t}`;
}

/** 35 → "35 min", 140 → "2 h 20", 600 → "10 h". */
export function span(min: number) {
  const m = Math.abs(Math.round(min));
  if (m < 90) return `${m} min`;
  const h = Math.floor(m / 60), r = m % 60;
  return r ? `${h} h ${String(r).padStart(2, '0')}` : `${h} h`;
}
