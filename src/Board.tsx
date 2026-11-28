import { useEffect, useState } from 'react';
import { capacity, diffMin, flightKey, liveTime } from '../shared/plan.ts';
import { KIND_LABEL, VEHICLE_LABEL, type FlightStatus, type Kind, type Leg, type VehiclePlan, type VehicleType, type Wave } from '../shared/types.ts';
import type { Board } from './api.ts';
import type { Derived, EditFn } from './App.tsx';
import { Icon, kindIcon, vehicleIcon, type IconName } from './icons.tsx';
import { NOTICE_MIN, SUSPECT_MIN, clockOn, span, waveView, type WaveView } from './live.ts';
import { ago, dayLong, dayParts, nowLocal, plural, signed } from './util.ts';

const FILTERS: { label: string; kinds: Kind[]; cls: string; icon: IconName }[] = [
  { label: 'Arrivals', kinds: ['arrival'], cls: 'k-arrival', icon: 'arrival' },
  { label: 'Departures', kinds: ['departure'], cls: 'k-departure', icon: 'departure' },
  { label: 'Karbala', kinds: ['toKarbala', 'fromKarbala'], cls: 'k-toKarbala', icon: 'toKarbala' },
  { label: 'Atraf', kinds: ['atraf1', 'atraf2'], cls: 'k-atraf1', icon: 'atraf' },
];
const NEW_MS = 12 * 3600_000;
const TYPES: VehicleType[] = ['bus', 'coaster', 'car'];
const VEHICLE_PLURAL: Record<VehicleType, string> = { bus: 'buses', coaster: 'coasters', car: 'cars' };

export interface BoardProps {
  board: Board; derived: Derived; day: string; waves: Wave[]; edit: EditFn;
  openTour: (tourId: number, kind?: Kind) => void;
  open: Set<string>; toggle: (key: string) => void; showPast: boolean; setShowPast: (v: boolean) => void; reveal: (w: Wave) => void;
}

export function BoardTab(p: BoardProps) {
  const { board, derived, day, waves, open, toggle, showPast, setShowPast } = p;
  const [only, setOnly] = useState<number | null>(null);
  const now = nowLocal();
  const isToday = day === board.today;
  const legsByKey = new Map(board.legs.map((l) => [l.key, l]));
  const rows = (only === null ? waves : waves.filter((w) => FILTERS[only].kinds.includes(w.kind)))
    .map((w) => ({ w, v: waveView(w, board, now) }))
    .sort((a, b) => a.v.at.localeCompare(b.v.at));
  const past = isToday ? rows.filter((r) => r.v.past) : [];
  const ahead = isToday ? rows.filter((r) => !r.v.past) : rows;
  const foldPast = past.length > 0 && ahead.length > 0;
  const row = (r: { w: Wave; v: WaveView }, next = false) => (
    <Movement key={r.w.key} w={r.w} v={r.v} next={next} isOpen={open.has(r.w.key)} onToggle={() => toggle(r.w.key)} board={board} derived={derived}
      legs={r.w.legKeys.map((k) => legsByKey.get(k)!).filter(Boolean)}
      siblings={derived.waves.filter((x) => x.date === r.w.date && x.kind === r.w.kind && x.key !== r.w.key)} edit={p.edit} openTour={p.openTour} now={now} />
  );

  return (
    <div className="board">
      <Summary waves={waves} board={board} day={day} />
      <div className="board-main">
        {waves.length > 0 && <div className="filters" role="group" aria-label="Show">
          <button className="chip" aria-pressed={only === null} onClick={() => setOnly(null)}>Everything <b>{waves.length}</b></button>
          {FILTERS.map((f, i) => {
            const n = waves.filter((w) => f.kinds.includes(w.kind)).length;
            return (
              <button key={f.label} className={`chip ${f.cls}`} aria-pressed={only === i} onClick={() => setOnly(only === i ? null : i)} disabled={!n}>
                <Icon name={f.icon} size={16} />{f.label} <b>{n}</b>
              </button>
            );
          })}
        </div>}
        <div className="tt" style={waves.length ? undefined : { marginTop: 18 }}>
          {!rows.length && <div className="empty">{waves.length ? 'No movements of this kind on this day.' : 'No movements to show. New tours appear here within a minute of being entered in NKERP.'}</div>}
          {foldPast && (
            <button className="earlier" aria-expanded={showPast} onClick={() => setShowPast(!showPast)}>
              Earlier today, {plural(past.length, 'movement')}<Icon name="chevron" size={16} />
            </button>
          )}
          {(!foldPast || showPast) && past.map((r) => row(r))}
          {isToday && past.length > 0 && ahead.length > 0 && <div className="nowrule" role="separator" aria-label={`Now ${now.slice(11, 16)}`}><span>Now {now.slice(11, 16)}</span></div>}
          {ahead.map((r, i) => row(r, isToday && i === 0))}
        </div>
      </div>
      <aside className="board-side" aria-label="Needs you">
        <Needs {...p} now={now} />
      </aside>
    </div>
  );
}

/* ---------------- the day in one sentence ---------------- */

function Summary({ waves, board, day }: { waves: Wave[]; board: Board; day: string }) {
  const pax = (k: Kind[]) => waves.filter((w) => k.includes(w.kind)).reduce((a, w) => a + w.pax, 0);
  const flights = new Set(waves.filter((w) => w.kind === 'arrival').flatMap((w) => w.flights)).size;
  const count = (t: VehicleType) => waves.reduce((a, w) => a + w.vehicles.filter((v) => v.type === t).length, 0);
  const vajba = waves.reduce((a, w) => a + w.vajba, 0);
  const priv = waves.reduce((a, w) => a + w.privatePax, 0);
  const arr = pax(['arrival']), dep = pax(['departure']), kar = pax(['toKarbala', 'fromKarbala']), atr = pax(['atraf1', 'atraf2']);
  const fleet = TYPES.filter((t) => count(t)).map((t) => [count(t), count(t) === 1 ? t : VEHICLE_PLURAL[t]] as const);
  return (
    <div className="day-head">
      <h2>{dayLong(day, board.today)}</h2>
      {!waves.length ? <p>No movements in NKERP for this day yet.</p> : (
        <p>
          {arr > 0 && <><b className="a">{arr}</b> zaereen arrive{flights ? ` on ${plural(flights, 'flight')}` : ''}</>}
          {arr > 0 && dep > 0 && ' and '}
          {dep > 0 && <><b className="d">{dep}</b> leave</>}
          {(arr > 0 || dep > 0) && '. '}
          {kar > 0 && <><b className="t">{kar}</b> move between Najaf and Karbala{atr ? ', ' : '. '}</>}
          {atr > 0 && <><b className="z">{atr}</b> go on Atraf. </>}
          {fleet.length > 0 && <>That takes {fleet.map(([n, name], i) => <span key={name}>{i ? (i === fleet.length - 1 ? ' and ' : ', ') : ''}<b>{n}</b> {name}</span>)}, with <b>{vajba}</b> vajba packets</>}
          {priv > 0 && <>; {priv} travel privately</>}.
        </p>
      )}
    </div>
  );
}

/* ---------------- one pick-up ---------------- */

function Movement({ w, v, next, isOpen, onToggle, board, derived, legs, siblings, edit, openTour, now }: {
  w: Wave; v: WaveView; next: boolean; isOpen: boolean; onToggle: () => void; board: Board; derived: Derived; legs: Leg[]; siblings: Wave[];
  edit: EditFn; openTour: (tourId: number, kind?: Kind) => void; now: string;
}) {
  const count = (t: VehicleType) => w.vehicles.filter((x) => x.type === t).length;
  const fixed = board.edits.waves[w.key]?.count;
  const setCount = (t: VehicleType, n: number) => {
    const base = fixed ?? { bus: count('bus'), coaster: count('coaster'), car: count('car') };
    edit('wave', w.key, { count: { ...base, [t]: Math.max(0, n) } });
  };
  const where = w.kind === 'arrival' ? `at ${w.place}` : w.kind === 'departure' ? `from ${w.place}` : w.kind === 'toKarbala' ? 'from Najaf' : w.kind === 'fromKarbala' ? 'to Najaf' : w.place;
  const groups = [...new Set(legs.map((l) => l.group))];
  const isNew = legs.some((l) => board.firstSeen[l.key] && Date.now() - board.firstSeen[l.key] < NEW_MS);
  const soon = !v.past && diffMin(now, v.at) < 360;
  const noDriver = w.vehicles.filter((x) => !x.driver).length;
  const bodyId = 'b-' + w.key;

  return (
    <article id={'w-' + w.key} className={`mv k-${w.kind} ${v.past ? 'past' : ''} ${isOpen ? 'open' : ''}`}>
      <button className="mv-head" aria-expanded={isOpen} aria-controls={bodyId} onClick={onToggle}>
        <span className="mv-time">
          <span className="clock">{v.time}</span>
          {v.moved && <span className="was"><s>{w.time}</s><span className="badge">{signed(v.drift)}</span></span>}
          {v.otherDay && <span className="when note">on {v.otherDay}</span>}
          {v.pickup && <span className="when">{w.kind === 'departure' ? 'Leave Najaf' : 'Meet'} <b className="clock">{v.pickup}</b></span>}
          {v.pickup && w.kind === 'departure' && v.pickup > v.time && <span className="when note">the night before</span>}
        </span>
        <span className="mv-main">
          <span className="mv-title">
            <Icon name={kindIcon(w.kind)} />
            <span><span className="kind">{KIND_LABEL[w.kind]}</span> {where}{next && <> <span className="badge next">Next</span></>}{isNew && <> <span className="badge new">New</span></>}</span>
          </span>
          <span className="mv-sub">{w.flights.length ? `${w.flights.join(' and ')}, ` : ''}{plural(legs.length, 'tour')}: {groups.join(', ')}</span>
          {!v.past && (
            <span className="mv-tags">
              <VehicleTags w={w} soon={soon} noDriver={noDriver} />
              {w.flights.map((name) => <FlightTag key={name} name={name} f={board.flights[flightKey(name, w.date, w.kind)]} w={w} today={board.today} />)}
              {!w.vehicles.length && <span className="tag">{w.ownTransport ? 'Own transport' : 'No seats needed'}</span>}
            </span>
          )}
        </span>
        <span className="mv-pax"><b>{w.pax}</b>pax</span>
        <Icon name="chevron" />
      </button>

      {isOpen && (
        <div className="mv-body" id={bodyId}>
          <div className="mv-facts">
            <span><b>{w.seats}</b> seats needed</span>
            {w.privatePax > 0 && <span><b>{w.privatePax}</b> private</span>}
            {w.skipped > 0 && <span><b>{w.skipped}</b> not going</span>}
            {w.ownTransport > 0 && <span><b>{w.ownTransport}</b> own transport</span>}
            <span><b>{w.vajba}</b> vajba packets</span>
            {v.past && w.flights.map((name) => <FlightTag key={name} name={name} f={board.flights[flightKey(name, w.date, w.kind)]} w={w} today={board.today} />)}
          </div>

          <div className="sub-head">
            <h4>Vehicles</h4>
            <span className="spacer" />
            <span className="mix">
              {TYPES.map((t) => (
                <label key={t}>{VEHICLE_LABEL[t]}
                  <Stepper value={count(t)} max={99} onChange={(n) => setCount(t, n)} label={`${VEHICLE_PLURAL[t]} for this pick-up`} />
                </label>
              ))}
              {w.manual && <button className="btn small quiet" onClick={() => edit('reset-wave', w.key, null, { legKeys: w.legKeys })}>Back to automatic</button>}
            </span>
          </div>
          {w.vehicles.length > 0
            ? <div className="vehicles">{w.vehicles.map((x) => <VehicleCard key={x.key} v={x} w={w} board={board} edit={edit} />)}</div>
            : <div className="empty">{w.ownTransport ? 'NKERP says these tours arrange their own transport.' : 'No seats needed.'}</div>}

          <div className="sub-head" style={{ marginTop: 18 }}><h4>Tours</h4></div>
          <div className="tours">
            <div className="tour head" aria-hidden="true"><span>Tour</span><span>Group and leader</span><span style={{ textAlign: 'right' }}>Pax</span><span>Private</span><span>Not going</span><span /><span>Travels in</span></div>
            {legs.map((l) => {
              const s = derived.seatsByLeg[l.key];
              const e = board.edits.legs[l.key] ?? {};
              const pin = board.edits.pins[l.key];
              const value = pin?.wave ? `w:${pin.wave}` : pin?.vehicle ? `v:${pin.vehicle}` : '';
              const fresh = board.firstSeen[l.key] && Date.now() - board.firstSeen[l.key] < NEW_MS;
              return (
                <div key={l.key} className="tour">
                  <span className="id">{l.short}</span>
                  <span className="who">
                    <b><span className="t">{l.group}</span>{!l.transport && <span className="badge quiet">Own transport</span>}{fresh && <span className="badge new">New</span>}</b>
                    <small>{l.leader}{l.time !== w.time ? `, ${l.time}` : ''}{l.flight && !w.flights.includes(l.flight) ? `, ${l.flight}` : ''}</small>
                  </span>
                  <span className="pax">{l.pax}<span className="sr"> pax</span></span>
                  <span className="n"><span className="lbl">Private</span>
                    {s.perPerson ? <span title="Counted from the ticks in the zaereen list"><span className="ro">{s.privatePax}</span> <small>from list</small></span>
                      : <Stepper value={e.privatePax ?? 0} max={l.pax} onChange={(n) => edit('leg', l.key, { privatePax: n })} label={`Private for tour ${l.short}`} />}
                  </span>
                  <span className="n"><span className="lbl">Not going</span>
                    {s.perPerson ? <span title="Counted from the ticks in the zaereen list"><span className="ro">{s.skipped}</span> <small>from list</small></span>
                      : <Stepper value={e.skipPax ?? 0} max={l.pax} onChange={(n) => edit('leg', l.key, { skipPax: n })} label={`Not going for tour ${l.short}`} />}
                  </span>
                  <button className="btn small quiet zbtn" onClick={() => openTour(l.tourId, l.kind)}><Icon name="zaereen" size={16} />Zaereen</button>
                  <span className="place">
                    {(siblings.length > 0 || w.vehicles.length > 1) ? (
                      <select className="select" aria-label={`Where tour ${l.short} travels`} value={value} onChange={(ev) => {
                        const val = ev.target.value;
                        edit('pin', l.key, val.startsWith('w:') ? { wave: val.slice(2) } : val.startsWith('v:') ? { vehicle: Number(val.slice(2)) } : null);
                      }}>
                        <option value="">Placed automatically</option>
                        {w.vehicles.length > 1 && <optgroup label="Put in">{w.vehicles.map((x) => <option key={x.n} value={`v:${x.n}`}>{VEHICLE_LABEL[x.type]} {x.n}</option>)}</optgroup>}
                        {siblings.length > 0 && <optgroup label="Merge with">{siblings.map((x) => <option key={x.key} value={`w:${x.key}`}>{x.time} {x.flights[0] ?? x.place} ({x.pax} pax)</option>)}</optgroup>}
                      </select>
                    ) : <span className="muted" style={{ fontSize: 13 }}>{w.vehicles[0] ? `${VEHICLE_LABEL[w.vehicles[0].type]} 1` : ''}</span>}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </article>
  );
}

function VehicleTags({ w, soon, noDriver }: { w: Wave; soon: boolean; noDriver: number }) {
  if (w.vehicles.length <= 3) {
    return <>{w.vehicles.map((x) => (
      <span key={x.key} className="tag">
        <Icon name={vehicleIcon(x.type)} size={16} />
        <span><b>{VEHICLE_LABEL[x.type]}</b> {x.seated}/{x.allotted} <span className={x.driver ? '' : `nodriver ${soon ? 'soon' : ''}`}>{x.driver || 'no driver'}</span></span>
      </span>
    ))}</>;
  }
  return (
    <>
      {TYPES.map((t) => {
        const vs = w.vehicles.filter((x) => x.type === t);
        if (!vs.length) return null;
        return (
          <span key={t} className="tag">
            <Icon name={vehicleIcon(t)} size={16} /><span><b>{vs.length} {vs.length === 1 ? t : VEHICLE_PLURAL[t]}</b> {vs.reduce((a, x) => a + x.seated, 0)}/{vs.reduce((a, x) => a + x.allotted, 0)}</span>
          </span>
        );
      })}
      {noDriver > 0 && <span className="tag"><Icon name="driver" size={16} /><span className={`nodriver ${soon ? 'soon' : ''}`}>{noDriver === w.vehicles.length ? 'no drivers' : `${noDriver} without a driver`}</span></span>}
    </>
  );
}

function FlightTag({ name, f, w, today }: { name: string; f?: FlightStatus; w: Wave; today: string }) {
  if (!f) return null;
  if (f.error) return <span className="tag" title={f.route}>{name}: {f.error.toLowerCase()}</span>;
  const t = liveTime(f);
  if (!t) return null;
  const d = diffMin(f.nkerp, t);
  const status = f.status ?? '';
  const bad = /cancel|divert/i.test(status);
  const suspect = Math.abs(d) >= SUSPECT_MIN;
  const settled = /landed|cancel|divert/i.test(status);
  return (
    <span className={`tag ${bad ? 'bad' : suspect || Math.abs(d) >= NOTICE_MIN ? 'warn' : ''}`} title={f.route}>
      <Icon name={w.kind === 'arrival' ? 'arrival' : 'departure'} size={16} />
      <span>
        <b>{name}</b> {settled ? status : <>{f.actual ? 'actual' : f.estimated ? 'estimated' : 'airline'} {clockOn(t, w.date, today)}</>}
        {suspect ? <>, {span(d)} from NKERP: check the flight</> : d !== 0 && <>, {span(d)} {d > 0 ? 'later' : 'earlier'}</>}
      </span>
    </span>
  );
}

function VehicleCard({ v, w, board, edit }: { v: VehiclePlan; w: Wave; board: Board; edit: EditFn }) {
  const full = capacity(v.type, w.kind, board.settings);
  const [driver, setDriver] = useState(v.driver ?? '');
  const [phone, setPhone] = useState(v.driverPhone ?? '');
  const name = `${VEHICLE_LABEL[v.type]} ${v.n}`;
  const bags = Math.max(0, v.seats - v.allotted);
  return (
    <div className={`veh ${v.manual ? 'manual' : ''}`}>
      <div className="veh-top">
        <Icon name={vehicleIcon(v.type)} size={20} />
        <b>{name}</b>
        <span className="right"><b>{v.vajba}</b> vajba</span>
      </div>
      <div className="meter" role="img" aria-label={`${v.seated} of ${v.allotted} seats used${bags ? `, ${bags} kept for luggage` : ''}`}>
        <i className="on" style={{ width: `${(v.seated / Math.max(1, v.seats)) * 100}%` }} />
        {bags > 0 && <i className="bag" style={{ width: `${(bags / v.seats) * 100}%` }} />}
      </div>
      <div className="veh-seats"><span><b>{v.seated}</b> of {v.allotted} seats taken{bags ? `, ${bags} kept for luggage` : ''}</span></div>
      <div className="veh-ctl">
        <label>Type
          <select className="select" value={v.type} onChange={(e) => edit('vehicle', v.key, { type: e.target.value, allotted: null })}>
            {TYPES.map((t) => <option key={t} value={t}>{VEHICLE_LABEL[t]}</option>)}
          </select>
        </label>
        <span className="lab">Seats for zaereen
          <Stepper value={v.allotted} min={0} max={v.seats} onChange={(n) => edit('vehicle', v.key, { allotted: n })} label={`Seats for zaereen in ${name}`} />
        </span>
      </div>
      {v.allotted !== full && (
        <div className="veh-note"><span>Usually {full} on this trip</span>
          <button className="btn small quiet" onClick={() => edit('vehicle', v.key, { allotted: null })}>Reset</button></div>
      )}
      {v.loads.length > 0 && <div className="loads">{v.loads.map((x) => <span key={x.legKey} className="load"><b>{x.short}</b> {x.group} {x.count}</span>)}</div>}
      <div className="veh-driver">
        <input className="cell" placeholder="Driver" value={driver} onChange={(e) => setDriver(e.target.value)} onBlur={() => driver !== (v.driver ?? '') && edit('vehicle', v.key, { driver })}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} aria-label={`Driver of ${name}`} autoComplete="off" />
        <input className="cell" placeholder="Phone" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} onBlur={() => phone !== (v.driverPhone ?? '') && edit('vehicle', v.key, { driverPhone: phone })}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} aria-label={`Phone of the driver of ${name}`} autoComplete="off" />
      </div>
    </div>
  );
}

export function Stepper({ value, min = 0, max, onChange, label }: { value: number; min?: number; max: number; onChange: (n: number) => void; label: string }) {
  return (
    <span className="stepper" role="group" aria-label={label}>
      <button type="button" onClick={() => onChange(Math.max(min, value - 1))} disabled={value <= min} aria-label="One less"><Icon name="minus" size={16} /></button>
      <output aria-live="polite">{value}</output>
      <button type="button" onClick={() => onChange(Math.min(max, value + 1))} disabled={value >= max} aria-label="One more"><Icon name="plus" size={16} /></button>
    </span>
  );
}

/* ---------------- needs you ---------------- */

interface Item { key: string; tone: 'warn' | 'bad' | 'info' | 'plain'; mark: string; text: React.ReactNode; go?: () => void; goLabel?: string; earlier?: boolean }

function Needs({ board, derived, day, openTour, reveal, now }: BoardProps & { now: string }) {
  const items: Item[] = [];
  const seen = new Set<string>();
  const dayStart = now.slice(0, 11) + '00:00';
  const goTo = (w?: Wave) => (w ? () => reveal(w) : undefined);

  if (board.sync.error) items.push({ key: 'err', tone: 'bad', mark: 'Sync', text: <>{board.sync.error}</> });

  for (const l of board.legs) {
    if (!l.flight || (l.date !== day && l.date !== board.today) || `${l.date}T${l.time}` < dayStart) continue;
    const k = flightKey(l.flight, l.date, l.kind);
    const f = board.flights[k];
    const live = liveTime(f);
    if (!live || seen.has(k)) continue;
    const nkerp = `${l.date}T${l.time}`;
    const d = diffMin(nkerp, live);
    if (Math.abs(d) < NOTICE_MIN) continue;
    seen.add(k);
    const tours = board.legs.filter((x) => x.flight && flightKey(x.flight, x.date, x.kind) === k);
    const wave = derived.waves.find((x) => x.legKeys.includes(l.key));
    const dayName = onDay(l.date, board.today);
    const suspect = Math.abs(d) >= SUSPECT_MIN;
    const verb = l.kind === 'arrival' ? 'lands' : 'leaves';
    items.push({
      key: k, tone: 'warn', mark: suspect ? 'Check' : signed(d), earlier: (live > nkerp ? live : nkerp) < shift(now, -90),
      text: suspect
        ? <><b>{l.flight}</b>: the airline shows <b>{clockOn(live, l.date, board.today)}</b>, NKERP has {l.time} {dayName}. That is {span(d)} apart, so the flight number or time in NKERP may be wrong.<small>Tours {tours.map((t) => t.short).join(', ')}</small></>
        : <><b>{l.flight}</b> {verb} at <b>{clockOn(live, l.date, board.today)}</b> {dayName}, not {l.time} as in NKERP.<small>{f?.status ? `${f.status}. ` : ''}Tours {tours.map((t) => t.short).join(', ')}</small></>,
      go: goTo(wave), goLabel: 'Show on the board',
    });
  }

  const soon = derived.waves.filter((w) => w.date === board.today && `${w.date}T${w.time}` > now && diffMin(now, `${w.date}T${w.time}`) < 360)
    .flatMap((w) => w.vehicles.filter((x) => !x.driver).map((x) => ({ w, x })));
  if (soon.length) items.push({ key: 'drivers', tone: 'plain', mark: String(soon.length),
    text: <>{plural(soon.length, 'vehicle')} in the next 6 hours {soon.length === 1 ? 'has' : 'have'} no driver yet.<small>The first is the {soon[0].w.time} {soon[0].w.kind === 'arrival' || soon[0].w.kind === 'departure' ? KIND_LABEL[soon[0].w.kind].toLowerCase() : KIND_LABEL[soon[0].w.kind]}.</small></>,
    go: goTo(soon[0].w), goLabel: 'Show the first on the board' });

  const fresh = board.legs.filter((l) => l.date >= board.today && board.firstSeen[l.key] && Date.now() - board.firstSeen[l.key] < NEW_MS);
  const byTour = new Map<string, Leg[]>();
  for (const l of fresh) (byTour.get(l.short) ?? byTour.set(l.short, []).get(l.short)!).push(l);
  if (byTour.size && byTour.size <= 8) {
    for (const [short, ls] of byTour) items.push({ key: 'n' + short, tone: 'info', mark: 'New',
      text: <>Tour <b>{short}</b> {ls[0].group} came into NKERP {ago(board.firstSeen[ls[0].key])}.<small>{ls.map((l) => `${KIND_LABEL[l.kind]} ${onDay(l.date, board.today)} ${l.time}`).join(', ')}</small></>,
      go: () => openTour(ls[0].tourId), goLabel: 'Open the zaereen list' });
  } else if (byTour.size > 8) {
    items.push({ key: 'new', tone: 'info', mark: String(byTour.size), text: <>{byTour.size} tours came into NKERP in the last 12 hours.<small>They are on the board, marked New.</small></> });
  }

  const live = items.filter((i) => !i.earlier), earlier = items.filter((i) => i.earlier);
  const line = (i: Item) => {
    const cls = `need ${i.tone === 'warn' ? '' : i.tone}`;
    const body = <><span className="mark">{i.mark}</span><span className="txt">{i.text}</span></>;
    return i.go
      ? <button key={i.key} className={cls} onClick={i.go} title={i.goLabel}>{body}<Icon name="chevron" size={16} className="go" /></button>
      : <div key={i.key} className={cls}>{body}</div>;
  };
  // On a phone the panel folds to its heading line, with the marks in it, so the timetable starts high on the screen.
  const phone = usePhone();
  const [shut, setShut] = useState(true);
  const folded = phone && shut && live.length > 0;
  const head = <><h3>Needs you</h3><span className={`count ${live.length ? '' : 'zero'}`}>{live.length}</span></>;
  return (
    <section className={`panel needs ${folded ? 'folded' : ''}`}>
      {phone && live.length > 0
        ? <button className="panel-head toggle" aria-expanded={!shut} aria-controls="needs-list" onClick={() => setShut(!shut)}>
            {head}
            {folded && <span className="marks" aria-hidden="true">{live.slice(0, 4).map((i) => <span key={i.key} className={`m ${i.tone}`}>{i.mark}</span>)}</span>}
            <Icon name="chevron" size={18} className="fold" />
          </button>
        : <div className="panel-head">{head}</div>}
      {!folded && <div id="needs-list">
      {!live.length && <div className="allclear"><Icon name="check" /><span>Nothing right now. Changed flight times, new tours and vehicles without a driver show up here.</span></div>}
      {live.slice(0, 8).map(line)}
      {live.length > 8 && <div className="need plain"><span className="mark">+{live.length - 8}</span><span className="txt">more, further down the board.</span></div>}
      {earlier.length > 0 && (
        <details className="need-more">
          <summary>{plural(earlier.length, 'flight change')} earlier today<Icon name="chevron" size={16} /></summary>
          {earlier.map(line)}
        </details>
      )}
      </div>}
    </section>
  );
}

function usePhone() {
  const query = '(max-width: 720px)';
  const [phone, setPhone] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query);
    const on = () => setPhone(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return phone;
}

/** "today", "tomorrow" or "on Tue". */
function onDay(date: string, today: string) {
  const p = dayParts(date, today);
  return p.name === p.weekday ? `on ${p.name}` : p.name.toLowerCase();
}

/** A local ISO stamp moved by some minutes. */
function shift(iso: string, min: number) {
  return new Date(Date.parse(iso + ':00Z') + min * 60_000).toISOString().slice(0, 16);
}
