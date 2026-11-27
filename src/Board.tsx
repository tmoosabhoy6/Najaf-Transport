import { useState } from 'react';
import { capacity, flightKey, pickupTime } from '../shared/plan.ts';
import { KIND_LABEL, VEHICLE_LABEL, type Kind, type Leg, type VehiclePlan, type VehicleType, type Wave } from '../shared/types.ts';
import type { Board } from './api.ts';
import type { Derived, EditFn } from './App.tsx';
import { waveLive } from './Ribbon.tsx';
import { nowLocal, plural, signed } from './util.ts';

const FILTERS: { label: string; kinds: Kind[]; cls: string }[] = [
  { label: 'Arrivals', kinds: ['arrival'], cls: 'k-arrival' },
  { label: 'Departures', kinds: ['departure'], cls: 'k-departure' },
  { label: 'Karbala', kinds: ['toKarbala', 'fromKarbala'], cls: 'k-toKarbala' },
  { label: 'Atraf', kinds: ['atraf1', 'atraf2'], cls: 'k-atraf1' },
];

export function BoardTab({ board, derived, waves, edit, openTour }: {
  board: Board; derived: Derived; waves: Wave[]; edit: EditFn; openTour: (tourId: number, kind?: Kind) => void;
}) {
  const [only, setOnly] = useState<number | null>(null);
  const shown = only === null ? waves : waves.filter((w) => FILTERS[only].kinds.includes(w.kind));
  const legsByKey = new Map(board.legs.map((l) => [l.key, l]));
  return (
    <>
      <div className="filters" role="group" aria-label="Show">
        <button className="chip" aria-pressed={only === null} onClick={() => setOnly(null)}>Everything</button>
        {FILTERS.map((f, i) => {
          const n = waves.filter((w) => f.kinds.includes(w.kind)).length;
          return <button key={f.label} className={`chip ${f.cls}`} aria-pressed={only === i} onClick={() => setOnly(only === i ? null : i)} disabled={!n}>{f.label} {n || ''}</button>;
        })}
      </div>
      {!shown.length && <div className="empty">No movements to show. New tours appear here within a minute of being entered in NKERP.</div>}
      <div className="waves">
        {shown.map((w) => (
          <WaveCard key={w.key} w={w} board={board} derived={derived} legs={w.legKeys.map((k) => legsByKey.get(k)!).filter(Boolean)}
            siblings={derived.waves.filter((x) => x.date === w.date && x.kind === w.kind && x.key !== w.key)} edit={edit} openTour={openTour} />
        ))}
      </div>
    </>
  );
}

function WaveCard({ w, board, derived, legs, siblings, edit, openTour }: {
  w: Wave; board: Board; derived: Derived; legs: Leg[]; siblings: Wave[]; edit: EditFn; openTour: (tourId: number, kind?: Kind) => void;
}) {
  const [fixing, setFixing] = useState(false);
  const live = waveLive(w, board);
  const moved = live && Math.abs(live.drift) >= 10;
  const shownTime = moved ? live!.live.slice(11, 16) : w.time;
  const pickup = pickupTime(w, board.settings, moved ? shownTime : undefined);
  const past = `${w.date}T${shownTime}` < nowLocal().slice(0, 16) && w.date <= board.today;
  const statuses = w.flights.map((f) => board.flights[flightKey(f, w.date, w.kind)]).filter(Boolean);
  const count = (t: VehicleType) => w.vehicles.filter((v) => v.type === t).length;
  const fixed = board.edits.waves[w.key]?.count;
  const setCount = (t: VehicleType, n: number) => {
    const base = fixed ?? { bus: count('bus'), coaster: count('coaster'), car: count('car') };
    edit('wave', w.key, { count: { ...base, [t]: Math.max(0, n) } });
  };
  const where = w.kind === 'arrival' ? `at ${w.place}` : w.kind === 'departure' ? `from ${w.place}` : w.kind === 'toKarbala' ? 'Najaf to Karbala' : w.kind === 'fromKarbala' ? 'Karbala to Najaf' : w.place;

  return (
    <article id={'w-' + w.key} className={`wave k-${w.kind} ${past ? 'past' : ''}`}>
      <div className="wave-head">
        <div className="wave-time">
          <span className="num">{shownTime}</span>
          {moved && <span className="was">{w.time}</span>}
          {pickup && <small>{w.kind === 'departure' ? `Leave Najaf ${pickup}${pickup > shownTime ? ', the night before' : ''}` : `Meet ${pickup}`}</small>}
        </div>
        <div className="wave-title">
          <h3><span className="kind">{KIND_LABEL[w.kind]}</span> {where}</h3>
          <p>{w.flights.length ? `${w.flights.join(' and ')} with ` : ''}{plural(legs.length, 'tour')}: {[...new Set(legs.map((l) => l.group))].join(', ')}</p>
          {statuses.map((f) => {
            const t = f!.actual || f!.estimated || f!.scheduled;
            const d = live?.drift ?? 0;
            return (
              <span key={f!.code} className={`live ${Math.abs(d) >= 15 ? 'moved' : ''}`} title={f!.route}>
                {f!.error ? <>{f!.code}: {f!.error.toLowerCase()}</> : <>{f!.code} {f!.actual ? 'actual' : f!.estimated ? 'estimated' : 'airline'} <span className="num">{t?.slice(11, 16)}</span>
                  {t && d !== 0 && <> ({signed(d)} min)</>}{f!.status && !/^scheduled$/i.test(f!.status) ? `, ${f!.status}` : ''}</>}
              </span>
            );
          })}
        </div>
        <div className="wave-stats">
          <div><span className="num">{w.pax}</span> pax</div>
          <div>{w.seats} seats{w.privatePax ? `, ${w.privatePax} private` : ''}{w.skipped ? `, ${w.skipped} not going` : ''}{w.ownTransport ? `, ${w.ownTransport} own transport` : ''}</div>
          <div>{w.vajba} vajba</div>
        </div>
      </div>

      <div className="vehicles">
        {w.vehicles.map((v) => <VehicleTile key={v.key} v={v} w={w} board={board} edit={edit} />)}
        {!w.vehicles.length && <div className="empty" style={{ flex: 1, padding: 14 }}>{w.ownTransport ? 'NKERP says these tours arrange their own transport.' : 'No seats needed.'}</div>}
      </div>

      <div className="wave-foot">
        <button className="btn quiet" onClick={() => setFixing(!fixing)} aria-expanded={fixing}>{fixing ? 'Done' : 'Change vehicles'}</button>
        {fixing && (['bus', 'coaster', 'car'] as VehicleType[]).map((t) => (
          <span key={t} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
            {VEHICLE_LABEL[t]}
            <span className="stepper"><button onClick={() => setCount(t, count(t) - 1)} aria-label={`One ${t} less`}>−</button><span>{count(t)}</span><button onClick={() => setCount(t, count(t) + 1)} aria-label={`One ${t} more`}>+</button></span>
          </span>
        ))}
        <span className="spacer" />
        {w.manual && <button className="btn quiet" onClick={() => edit('reset-wave', w.key, null, { legKeys: w.legKeys })}>Back to automatic</button>}
      </div>

      <div className="tours">
        {legs.map((l) => {
          const s = derived.seatsByLeg[l.key];
          const e = board.edits.legs[l.key] ?? {};
          const pin = board.edits.pins[l.key];
          const value = pin?.wave ? `w:${pin.wave}` : pin?.vehicle ? `v:${pin.vehicle}` : '';
          return (
            <div key={l.key} className="tour">
              <span className="id">{l.short}</span>
              <span className="who"><b>{l.group}{!l.transport && <span className="tag own">Own transport</span>}{board.firstSeen[l.key] && Date.now() - board.firstSeen[l.key] < 12 * 3600_000 && <span className="tag">New</span>}</b>
                <small>{l.leader}{l.time !== w.time ? `, ${l.time}` : ''}{l.flight && !w.flights.includes(l.flight) ? `, ${l.flight}` : ''}</small></span>
              <span className="pax">{l.pax}</span>
              <label>Private
                {s.perPerson ? <span className="ro" title="Counted from the ticks in Zaereen">{s.privatePax}</span> :
                  <Stepper value={e.privatePax ?? 0} max={l.pax} onChange={(n) => edit('leg', l.key, { privatePax: n })} label={`Private for ${l.short}`} />}
              </label>
              <label>Not going
                {s.perPerson ? <span className="ro" title="Counted from the ticks in Zaereen">{s.skipped}</span> :
                  <Stepper value={e.skipPax ?? 0} max={l.pax} onChange={(n) => edit('leg', l.key, { skipPax: n })} label={`Not going for ${l.short}`} />}
              </label>
              <span className="actions">
                <button className="btn quiet" onClick={() => openTour(l.tourId, l.kind)}>Zaereen{s.perPerson ? ' ✓' : ''}</button>
                {(siblings.length > 0 || w.vehicles.length > 1) && (
                  <select aria-label={`Move tour ${l.short}`} value={value} onChange={(ev) => {
                    const v = ev.target.value;
                    edit('pin', l.key, v.startsWith('w:') ? { wave: v.slice(2) } : v.startsWith('v:') ? { vehicle: Number(v.slice(2)) } : null);
                  }}>
                    <option value="">Placed automatically</option>
                    {w.vehicles.length > 1 && <optgroup label="Put in">{w.vehicles.map((v) => <option key={v.n} value={`v:${v.n}`}>{VEHICLE_LABEL[v.type]} {v.n}</option>)}</optgroup>}
                    {siblings.length > 0 && <optgroup label="Merge with">{siblings.map((x) => <option key={x.key} value={`w:${x.key}`}>{x.time} {x.flights[0] ?? x.place} ({x.pax} pax)</option>)}</optgroup>}
                  </select>
                )}
              </span>
            </div>
          );
        })}
      </div>
    </article>
  );
}

function VehicleTile({ v, w, board, edit }: { v: VehiclePlan; w: Wave; board: Board; edit: EditFn }) {
  const full = capacity(v.type, w.kind, board.settings);
  const [driver, setDriver] = useState(v.driver ?? '');
  const [phone, setPhone] = useState(v.driverPhone ?? '');
  const seatsShown = Math.min(v.seats, 60);
  return (
    <div className={`vehicle ${v.manual ? 'manual' : ''}`}>
      <div className="vehicle-top">
        <select aria-label="Vehicle type" value={v.type} onChange={(e) => edit('vehicle', v.key, { type: e.target.value, allotted: null })}>
          {(['bus', 'coaster', 'car'] as VehicleType[]).map((t) => <option key={t} value={t}>{VEHICLE_LABEL[t]}</option>)}
        </select>
        <b>{v.n}</b>
        <span className="vajba"><span className="num">{v.vajba}</span> vajba</span>
      </div>
      <div className="seats" aria-label={`${v.seated} of ${v.seats} seats used, ${v.seats - v.allotted} kept for luggage`}>
        {Array.from({ length: seatsShown }, (_, i) => <i key={i} className={i < v.seated ? 'on' : i >= v.allotted ? 'bag' : ''} />)}
      </div>
      <div className="vehicle-meta">
        <span><b className="num" style={{ fontSize: 16, color: 'var(--ink)' }}>{v.seated}</b> seated of {v.allotted}{v.seats > v.allotted ? `, ${v.seats - v.allotted} seats for luggage` : ''}</span>
        <span className="stepper" title="Seats given to zaereen">
          <button onClick={() => edit('vehicle', v.key, { allotted: Math.max(0, v.allotted - 1) })} aria-label="One seat less">−</button>
          <span>{v.allotted}</span>
          <button onClick={() => edit('vehicle', v.key, { allotted: Math.min(v.seats, v.allotted + 1) })} aria-label="One seat more">+</button>
        </span>
      </div>
      {v.allotted !== full && <div className="vehicle-meta" style={{ marginTop: 2 }}><span>Usually {full} on this trip</span>
        <button className="btn quiet" style={{ padding: '0 4px', fontSize: 12 }} onClick={() => edit('vehicle', v.key, { allotted: null })}>Reset</button></div>}
      <div className="loads">{v.loads.map((x) => <span key={x.legKey} className="load"><b>{x.short}</b> {x.group} {x.count}</span>)}</div>
      <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
        <input className="cell-input" placeholder="Driver" value={driver} onChange={(e) => setDriver(e.target.value)} onBlur={() => driver !== (v.driver ?? '') && edit('vehicle', v.key, { driver })} aria-label="Driver" />
        <input className="cell-input" placeholder="Phone" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} onBlur={() => phone !== (v.driverPhone ?? '') && edit('vehicle', v.key, { driverPhone: phone })} aria-label="Driver phone" />
      </div>
    </div>
  );
}

export function Stepper({ value, max, onChange, label }: { value: number; max: number; onChange: (n: number) => void; label: string }) {
  return (
    <span className="stepper" aria-label={label}>
      <button onClick={() => onChange(Math.max(0, value - 1))} aria-label="Less">−</button>
      <span>{value}</span>
      <button onClick={() => onChange(Math.min(max, value + 1))} aria-label="More">+</button>
    </span>
  );
}
