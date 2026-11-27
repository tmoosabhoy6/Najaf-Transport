import { useEffect, useRef } from 'react';
import { diffMin, flightKey, liveTime, toMin } from '../shared/plan.ts';
import type { Kind, Wave } from '../shared/types.ts';
import type { Board } from './api.ts';
import { nowLocal, signed } from './util.ts';

const TRACK = 1040; // px for 24 hours
const LEFT = 120;
const LANES: { name: string; kinds: Kind[]; cls: string }[] = [
  { name: 'Arrivals', kinds: ['arrival'], cls: 'k-arrival' },
  { name: 'Departures', kinds: ['departure'], cls: 'k-departure' },
  { name: 'To Karbala', kinds: ['toKarbala'], cls: 'k-toKarbala' },
  { name: 'From Karbala', kinds: ['fromKarbala'], cls: 'k-fromKarbala' },
  { name: 'Atraf', kinds: ['atraf1', 'atraf2'], cls: 'k-atraf1' },
];
const x = (min: number) => LEFT + (Math.max(0, Math.min(1440, min)) / 1440) * TRACK;

export function waveLive(w: Wave, board: Board) {
  for (const f of w.flights) {
    const live = liveTime(board.flights[flightKey(f, w.date, w.kind)]);
    if (live) return { live, drift: diffMin(`${w.date}T${w.time}`, live) };
  }
  return null;
}

interface Placed { w: Wave; left: number; width: number; ghost?: number; drift?: number; time: string; row: number }

export function Ribbon({ waves, board, isToday, onPick }: { waves: Wave[]; board: Board; isToday: boolean; onPick: (w: Wave) => void }) {
  const scroller = useRef<HTMLDivElement>(null);
  const now = nowLocal();
  const nowMin = toMin(now.slice(11, 16));

  useEffect(() => {
    const el = scroller.current;
    if (el && el.scrollWidth > el.clientWidth) el.scrollLeft = Math.max(0, x(isToday ? nowMin : toMin(waves[0]?.time ?? '06:00')) - el.clientWidth / 3);
  }, [isToday, waves.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const lanes = LANES.map((lane) => {
    const placed: Placed[] = [];
    const rowsEnd: number[] = [];
    const ws = waves.filter((w) => lane.kinds.includes(w.kind)).sort((a, b) => a.time.localeCompare(b.time));
    for (const w of ws) {
      const l = waveLive(w, board);
      const moved = l && Math.abs(l.drift) >= 10 && l.live.slice(0, 10) === w.date ? l : null;
      const time = moved ? moved.live.slice(11, 16) : w.time;
      const left = x(toMin(time));
      const label = `${time} ${w.pax} ${w.flights[0] ?? ''}${moved ? ' +00' : ''}`;
      const width = 26 + label.length * 7.2;
      const ghost = moved ? x(toMin(w.time)) : undefined;
      const start = Math.min(left, ghost ?? left) - 4, end = Math.max(left + width, (ghost ?? 0) + 52);
      let row = rowsEnd.findIndex((e) => e < start);
      if (row < 0) { row = rowsEnd.length; rowsEnd.push(end); } else rowsEnd[row] = end;
      placed.push({ w, left, width, ghost, drift: moved?.drift, time, row });
    }
    return { ...lane, placed, rows: Math.max(1, rowsEnd.length) };
  });

  return (
    <section className="ribbon" aria-label="The day by hour">
      <div className="ribbon-scroll" ref={scroller}>
        <div className="ribbon-inner" style={{ width: LEFT + TRACK + 22 }}>
          <div className="ribbon-hours">
            {Array.from({ length: 13 }, (_, i) => <span key={i} style={{ left: x(i * 120) }}>{String(i * 2).padStart(2, '0')}</span>)}
          </div>
          {lanes.map((lane) => (
            <div key={lane.name} className={`lane ${lane.cls}`} style={{ height: 12 + lane.rows * 36 }}>
              <span className="lane-name">{lane.name}</span>
              {Array.from({ length: 25 }, (_, i) => <span key={i} className="grid-line" style={{ left: x(i * 60), opacity: i % 2 ? 0.5 : 1 }} />)}
              {lane.placed.map((p) => {
                const top = 6 + p.row * 36;
                const past = isToday ? toMin(p.time) < nowMin - 20 : p.w.date < board.today;
                const kindCls = `k-${p.w.kind}`;
                return (
                  <span key={p.w.key}>
                    {p.ghost !== undefined && (
                      <>
                        <span className="ghost" style={{ left: p.ghost, top: top + 5 }} aria-hidden>{p.w.time}</span>
                        <span className="thread" style={{ left: Math.min(p.ghost + 44, p.left), width: Math.abs(p.left - (p.ghost + 44)), top: top + 14 }} aria-hidden />
                      </>
                    )}
                    <button className={`pill ${kindCls} ${past ? 'past' : ''} ${p.ghost !== undefined ? 'moved' : ''}`} style={{ left: p.left, top: top + 2 }}
                      onClick={() => onPick(p.w)}
                      title={`${p.w.place}${p.w.flights.length ? ', ' + p.w.flights.join(', ') : ''}: ${p.w.pax} pax, ${p.w.vehicles.length} vehicles`}>
                      <span className="num">{p.time}</span><span className="pax">{p.w.pax}</span>
                      {p.w.flights[0] && <span style={{ opacity: 0.75 }}>{p.w.flights[0]}</span>}
                      {p.drift !== undefined && <span className="drift">{signed(p.drift)}</span>}
                    </button>
                  </span>
                );
              })}
            </div>
          ))}
          {isToday && <span className="now" data-t={now.slice(11, 16)} style={{ left: x(nowMin) }} aria-label={`Now ${now.slice(11, 16)}`} />}
          {!waves.length && <div className="ribbon-empty" style={{ position: 'absolute', left: LEFT, top: 90 }}>Nothing moves on this day in NKERP yet.</div>}
        </div>
      </div>
    </section>
  );
}
