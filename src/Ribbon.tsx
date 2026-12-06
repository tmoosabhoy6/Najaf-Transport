import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { fromMin, toMin } from '../shared/plan.ts';
import { sunTimes } from '../shared/sun.ts';
import type { Kind, Wave } from '../shared/types.ts';
import type { Board } from './api.ts';
import { useT } from './i18n.ts';
import { Icon, type IconName } from './icons.tsx';
import { MOVED_MIN, SUSPECT_MIN, span, waveLive } from './live.ts';
import { nowLocal, signed } from './util.ts';

const LANES: { name: string; kinds: Kind[]; cls: string; icon: IconName }[] = [
  { name: 'arrival', kinds: ['arrival'], cls: 'k-arrival', icon: 'arrival' },
  { name: 'departure', kinds: ['departure'], cls: 'k-departure', icon: 'departure' },
  { name: 'toKarbala', kinds: ['toKarbala'], cls: 'k-toKarbala', icon: 'toKarbala' },
  { name: 'fromKarbala', kinds: ['fromKarbala'], cls: 'k-fromKarbala', icon: 'fromKarbala' },
  { name: 'atraf', kinds: ['atraf1', 'atraf2'], cls: 'k-atraf1', icon: 'atraf' },
];
const GHOST = 40;
const driftText = (d: number) => (Math.abs(d) >= SUSPECT_MIN ? 'check' : signed(d));

/** A safe over-estimate of a pill's width, so neighbours on one row never overlap. */
function pillWidth(time: string, pax: number, flight: string | undefined, drift: number | undefined) {
  let w = 18 + time.length * 7.4 + 6 + String(pax).length * 8;
  if (flight) w += 6 + flight.replace(/ /g, '').length * 7.6 + (flight.split(' ').length - 1) * 3.4;
  if (drift !== undefined) w += 6 + driftText(drift).length * 7.2 + 6;
  return Math.ceil(w * 1.04);
}

interface Placed { w: Wave; x: number; left: number; width: number; old?: number; ghost?: number; drift?: number; time: string; row: number }

export function Ribbon({ waves, board, date, isToday, onPick }: { waves: Wave[]; board: Board; date: string; isToday: boolean; onPick: (w: Wave) => void }) {
  const { t, lang } = useT();
  const laneName = (n: string) => (n === 'atraf' ? t.filters.atraf : t.kinds[n as Kind]);
  const scroller = useRef<HTMLDivElement>(null);
  const [cw, setCw] = useState(0);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    setCw(el.clientWidth);
    const ro = new ResizeObserver(() => setCw(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const phone = cw > 0 && cw < 700;
  const ROW = phone ? 27 : 28, PILL = phone ? 24 : 26;
  const gutter = phone ? 0 : 148;
  const padL = phone ? 16 : 4, padR = phone ? 20 : 18;
  const track = Math.max(phone ? 940 : 1000, cw - gutter - padL - padR);
  const x0 = gutter + padL;
  const x = (min: number) => x0 + (Math.max(0, Math.min(1440, min)) / 1440) * track;
  const end = x0 + track + padR - 4;
  const now = nowLocal();
  const nowMin = toMin(now.slice(11, 16));
  const sun = sunTimes(date);

  useEffect(() => {
    const el = scroller.current;
    if (!el || !cw || el.scrollWidth <= el.clientWidth + 1) return;
    const focus = isToday ? nowMin : toMin([...waves].sort((a, b) => a.time.localeCompare(b.time))[0]?.time ?? '06:00');
    el.scrollLeft = Math.max(0, x(focus) - x0 - el.clientWidth * 0.22);
  }, [isToday, date, waves.length, cw > 0, phone]); // eslint-disable-line react-hooks/exhaustive-deps

  const lanes = LANES.map((lane) => {
    const placed: Placed[] = [];
    const rowsEnd: number[] = [];
    const ws = waves.filter((w) => lane.kinds.includes(w.kind)).sort((a, b) => a.time.localeCompare(b.time));
    for (const w of ws) {
      const l = waveLive(w, board);
      const drifted = l && Math.abs(l.drift) >= MOVED_MIN ? l : null;
      // The pill sits at the airline's time when that is on this day; a time on another day keeps the NKERP place and only shows the drift.
      const shift = drifted && drifted.live.slice(0, 10) === w.date ? drifted : null;
      const time = shift ? shift.live.slice(11, 16) : w.time;
      const at = x(toMin(time));
      const width = pillWidth(time, w.pax, w.flights[0], drifted?.drift);
      const left = Math.max(x0, Math.min(at, end - width));
      const old = shift ? x(toMin(w.time)) : undefined;
      // The struck NKERP time is written out only where it clears the pill: left of it for a delay, right of it for an early flight.
      const ghost = old === undefined ? undefined : old + GHOST + 8 <= left ? old : old >= left + width + 8 && old + GHOST <= end ? old : undefined;
      const start = Math.min(left, old ?? left) - 6, stop = Math.max(left + width, ghost !== undefined ? ghost + GHOST : 0, old ?? 0);
      let row = rowsEnd.findIndex((e) => e < start);
      if (row < 0) { row = rowsEnd.length; rowsEnd.push(stop); } else rowsEnd[row] = stop;
      placed.push({ w, x: at, left, width, old, ghost, drift: drifted?.drift, time, row });
    }
    return { ...lane, placed, rows: Math.max(1, rowsEnd.length), count: ws.length };
  }).filter((lane) => !phone || lane.count > 0);

  const cap = phone ? 18 : 0;
  const hours = Array.from({ length: 13 }, (_, i) => i * 2);
  const dawn = (m: number) => `${((m / 1440) * 100).toFixed(2)}%`;
  // night, a warm seam at sunrise, daylight, a warm seam at sunset, night
  const sky = `linear-gradient(90deg, transparent ${dawn(sun.rise - 75)}, var(--sky-glow) ${dawn(sun.rise - 5)}, var(--sky-day) ${dawn(sun.rise + 55)}, `
    + `var(--sky-day) ${dawn(sun.set - 55)}, var(--sky-glow) ${dawn(sun.set + 5)}, transparent ${dawn(sun.set + 75)})`;

  return (
    <section className="ribbon" dir="ltr" aria-label={t.app}>
      <div className="ribbon-frame">
        <div className="ribbon-scroll" ref={scroller} tabIndex={-1}>
          <div className="ribbon-inner" style={{ width: x0 + track + padR, paddingBottom: phone ? 20 : 22 }}>
            <div className="ribbon-sky" style={{ left: x0, width: track, background: sky }} aria-hidden="true" />
            <div className="ribbon-hours" aria-hidden="true">
              {hours.map((h) => <span key={h} style={{ left: x(h * 60) }}>{String(h % 24).padStart(2, '0')}</span>)}
            </div>
            {waves.length > 0 && lanes.map((lane) => (
              <div key={lane.name} className={`lane ${lane.cls}`} style={{ height: cap + 8 + lane.rows * ROW }}>
                <span className="lane-name" style={phone ? undefined : { width: gutter }}><Icon name={lane.icon} size={16} /><span dir={lang === 'ar' ? 'rtl' : undefined}>{laneName(lane.name)}</span>{lane.count > 0 && <small>{lane.count}</small>}</span>
                {Array.from({ length: 25 }, (_, i) => <span key={i} className={`grid-line ${i % 2 ? 'half' : ''}`} style={{ left: x(i * 60) }} aria-hidden="true" />)}
                {lane.placed.map((p) => {
                  const top = cap + 4 + p.row * ROW + (ROW - PILL) / 2;
                  const past = isToday ? toMin(p.time) < nowMin - 20 : p.w.date < board.today;
                  const label = `${t.kind[p.w.kind]} ${p.time}, ${p.w.place}${p.w.flights.length ? ', ' + p.w.flights.join(', ') : ''}, `
                    + `${p.w.pax} ${t.pax}${p.drift !== undefined ? `, ${span(p.drift)} ${p.drift > 0 ? t.later : t.earlierW}` : ''}`;
                  return (
                    <span key={p.w.key}>
                      <span className="tick" style={{ left: p.x - 1, top: top - 4, height: PILL + 8 }} aria-hidden="true" />
                      {p.old !== undefined && p.ghost === undefined && <span className="ghost-tick" style={{ left: p.old - 1, top: top - 4, height: PILL + 8 }} aria-hidden="true" />}
                      {p.old !== undefined && p.ghost === undefined && p.old < p.left - 3 && <span className="thread" style={{ left: p.old + 1, width: p.left - p.old - 1, top: top + PILL / 2 - 1 }} aria-hidden="true" />}
                      {p.ghost !== undefined && (
                        <>
                          <span className="ghost" style={{ left: p.ghost, top: top + (PILL - 18) / 2, width: GHOST }} aria-hidden="true">{p.w.time}</span>
                          {p.ghost < p.left
                            ? <span className="thread" style={{ left: p.ghost + GHOST, width: p.left - p.ghost - GHOST, top: top + PILL / 2 - 1 }} aria-hidden="true" />
                            : <span className="thread" style={{ left: p.left + p.width, width: p.ghost - p.left - p.width, top: top + PILL / 2 - 1 }} aria-hidden="true" />}
                        </>
                      )}
                      <button className={`pill k-${p.w.kind} ${past ? 'past' : ''} ${p.drift !== undefined ? 'moved' : ''}`} style={{ left: p.left, top, height: PILL }}
                        onClick={() => onPick(p.w)} aria-label={label} title={label}>
                        <span className="clock">{p.time}</span><span className="pax">{p.w.pax}</span>
                        {p.w.flights[0] && <span className="fl">{p.w.flights[0]}</span>}
                        {p.drift !== undefined && <span className="drift">{driftText(p.drift)}</span>}
                      </button>
                    </span>
                  );
                })}
              </div>
            ))}
            {!waves.length && <div className="ribbon-empty" dir={lang === 'ar' ? 'rtl' : undefined}>{t.dayNone}</div>}
            <span className="sunmark" style={{ left: x(sun.rise) }}>{lang === 'ar' ? 'الشروق' : 'Sunrise'} {fromMin(sun.rise)}</span>
            <span className="sunmark" style={{ left: x(sun.set) }}>{lang === 'ar' ? 'الغروب' : 'Sunset'} {fromMin(sun.set)}</span>
            {isToday && <span className="now" style={{ left: x(nowMin) }} aria-hidden="true" />}
            {isToday && <span className="now-cap" style={{ left: x(nowMin) }}><span>{t.now(now.slice(11, 16))}</span></span>}
          </div>
        </div>
      </div>
    </section>
  );
}
