import { useEffect, useState } from 'react';
import { placeName } from '../shared/messages.ts';
import { capacity, diffMin, dukhuliyaOf, dukhuliyaRate, fleetTypes, flightKey, listPrice, liveTime, specOf } from '../shared/plan.ts';
import type { FlightStatus, Kind, Leg, VehiclePlan, VehicleType, Wave } from '../shared/types.ts';
import { packetFor } from '../shared/vajba.ts';
import type { Board } from './api.ts';
import type { Derived, EditFn } from './App.tsx';
import { nameOf, useT } from './i18n.ts';
import { Icon, kindIcon, vehicleIcon, type IconName } from './icons.tsx';
import { NOTICE_MIN, SUSPECT_MIN, clockOn, span, waveView, type WaveView } from './live.ts';
import { ago, cx, dayLong, dayParts, fmt, nowLocal, signed } from './util.ts';

const FILTERS: { key: 'arrivals' | 'departures' | 'karbala' | 'atraf'; kinds: Kind[]; cls: string; icon: IconName }[] = [
  { key: 'arrivals', kinds: ['arrival'], cls: 'k-arrival', icon: 'arrival' },
  { key: 'departures', kinds: ['departure'], cls: 'k-departure', icon: 'departure' },
  { key: 'karbala', kinds: ['toKarbala', 'fromKarbala'], cls: 'k-toKarbala', icon: 'toKarbala' },
  { key: 'atraf', kinds: ['atraf1', 'atraf2'], cls: 'k-atraf1', icon: 'atraf' },
];
const NEW_MS = 12 * 3600_000;

export interface BoardProps {
  board: Board; derived: Derived; day: string; waves: Wave[]; edit: EditFn;
  openTour: (tourId: number, kind?: Kind) => void;
  open: Set<string>; toggle: (key: string) => void; showPast: boolean; setShowPast: (v: boolean) => void; reveal: (w: Wave) => void;
  isPast?: boolean; onWhatsApp: (date: string, wave?: Wave) => void;
}

export function BoardTab(p: BoardProps) {
  const { board, derived, day, waves, open, toggle, showPast, setShowPast, isPast } = p;
  const { t } = useT();
  const [only, setOnly] = useState<number | null>(null);
  const now = nowLocal();
  const isToday = day === board.today && !isPast;
  const legsByKey = new Map(board.legs.map((l) => [l.key, l]));
  const rows = (only === null ? waves : waves.filter((w) => FILTERS[only].kinds.includes(w.kind)))
    .map((w) => ({ w, v: waveView(w, board, now) }))
    .sort((a, b) => a.v.at.localeCompare(b.v.at));
  const past = isToday ? rows.filter((r) => r.v.past) : [];
  const ahead = isToday ? rows.filter((r) => !r.v.past) : rows;
  const foldPast = past.length > 0 && ahead.length > 0;
  const row = (r: { w: Wave; v: WaveView }, next = false) => (
    <Movement key={r.w.key} w={r.w} v={r.v} next={next} isOpen={open.has(r.w.key)} onToggle={() => toggle(r.w.key)} board={board} derived={derived}
      legs={r.w.legKeys.map((k) => legsByKey.get(k)!).filter(Boolean)} isPast={isPast}
      siblings={derived.waves.filter((x) => x.date === r.w.date && x.kind === r.w.kind && x.key !== r.w.key)} edit={p.edit} openTour={p.openTour} now={now}
      onWhatsApp={() => p.onWhatsApp(r.w.date, r.w)} />
  );

  return (
    <div className={cx('board', isPast && 'is-past')}>
      <Summary waves={waves} board={board} day={day} onWhatsApp={() => p.onWhatsApp(day)} />
      <div className="board-main">
        {waves.length > 0 && <div className="filters" role="group" aria-label={t.filters.everything}>
          <button className="chip" aria-pressed={only === null} onClick={() => setOnly(null)}>{t.filters.everything} <b>{waves.length}</b></button>
          {FILTERS.map((f, i) => {
            const n = waves.filter((w) => f.kinds.includes(w.kind)).length;
            return (
              <button key={f.key} className={`chip ${f.cls}`} aria-pressed={only === i} onClick={() => setOnly(only === i ? null : i)} disabled={!n}>
                <Icon name={f.icon} size={16} />{t.filters[f.key]} <b>{n}</b>
              </button>
            );
          })}
        </div>}
        <div className="tt" style={waves.length ? undefined : { marginTop: 18 }}>
          {!rows.length && <div className="empty">{waves.length ? t.noKind : t.emptyDay}</div>}
          {foldPast && (
            <button className="earlier" aria-expanded={showPast} onClick={() => setShowPast(!showPast)}>
              {t.earlier(past.length)}<Icon name="chevron" size={16} />
            </button>
          )}
          {(!foldPast || showPast) && past.map((r) => row(r))}
          {isToday && past.length > 0 && ahead.length > 0 && <div className="nowrule" role="separator"><span>{t.now(now.slice(11, 16))}</span></div>}
          {ahead.map((r, i) => row(r, isToday && i === 0))}
        </div>
      </div>
      {!isPast && (
        <aside className="board-side" aria-label={t.needs}>
          <Needs {...p} now={now} />
        </aside>
      )}
    </div>
  );
}

/* ---------------- the day in one sentence ---------------- */

function Summary({ waves, board, day, onWhatsApp }: { waves: Wave[]; board: Board; day: string; onWhatsApp: () => void }) {
  const { t, lang } = useT();
  const pax = (k: Kind[]) => waves.filter((w) => k.includes(w.kind)).reduce((a, w) => a + w.pax, 0);
  const flights = new Set(waves.filter((w) => w.kind === 'arrival').flatMap((w) => w.flights)).size;
  const vajba = waves.reduce((a, w) => a + w.vajba, 0);
  const priv = waves.reduce((a, w) => a + w.privatePax, 0);
  const arr = pax(['arrival']), dep = pax(['departure']), kar = pax(['toKarbala', 'fromKarbala']), atr = pax(['atraf1', 'atraf2']);
  const byType = new Map<string, number>();
  for (const w of waves) for (const v of w.vehicles) byType.set(v.type, (byType.get(v.type) ?? 0) + 1);
  const fleet = [...byType].sort((a, b) => specOf(board.settings, b[0]).seats - specOf(board.settings, a[0]).seats);
  const parts = [arr && t.summary.arrive(arr, flights), dep && t.summary.leave(dep), kar && t.summary.karbala(kar), atr && t.summary.atraf(atr)].filter(Boolean) as string[];
  return (
    <div className="day-head">
      <div className="day-title">
        <h2>{dayLong(day, board.today, lang)}</h2>
        {waves.length > 0 && <button className="btn wa" onClick={onWhatsApp}><Icon name="whatsapp" size={17} />{t.waDay}</button>}
      </div>
      {!waves.length ? <p>{t.dayNone}</p> : (
        <p>
          {parts.join(lang === 'ar' ? '، ' : ', ')}.{' '}
          {fleet.length > 0 && <>{t.summary.takes} {fleet.map(([ty, n], i) => <span key={ty}>{i ? (i === fleet.length - 1 ? ` ${t.summary.and} ` : ', ') : ''}<span className="nowrap"><b>{n}</b> × {nameOf(specOf(board.settings, ty), lang)}</span></span>)}, {t.summary.with(vajba)}</>}
          {priv > 0 && <>; {t.summary.priv(priv)}</>}.
        </p>
      )}
    </div>
  );
}

/* ---------------- one pick-up ---------------- */

function Movement({ w, v, next, isOpen, onToggle, board, derived, legs, siblings, edit, openTour, now, isPast, onWhatsApp }: {
  w: Wave; v: WaveView; next: boolean; isOpen: boolean; onToggle: () => void; board: Board; derived: Derived; legs: Leg[]; siblings: Wave[];
  edit: EditFn; openTour: (tourId: number, kind?: Kind) => void; now: string; isPast?: boolean; onWhatsApp: () => void;
}) {
  const { t, lang } = useT();
  const s = board.settings;
  const we = board.edits.waves[w.key] ?? {};
  const counts = () => {
    const c: Record<string, number> = {};
    for (const x of w.vehicles) c[x.type] = (c[x.type] ?? 0) + 1;
    return c;
  };
  const setCount = (ty: VehicleType, n: number) => {
    const base = we.count ?? counts();
    edit('wave', w.key, { count: { ...base, [ty]: Math.max(0, n) } });
  };
  const shown = [...new Set([...fleetTypes(s).filter((ty) => s.fleet[ty].auto), ...w.vehicles.map((x) => x.type), ...Object.keys(we.count ?? {}).filter((k) => (we.count![k] ?? 0) > 0)])];
  const addable = fleetTypes(s).filter((ty) => !shown.includes(ty));
  const where = t.where[w.kind](placeName(w.place, lang));
  const groups = [...new Set(legs.map((l) => l.group))];
  const isNew = !isPast && legs.some((l) => board.firstSeen[l.key] && Date.now() - board.firstSeen[l.key] < NEW_MS);
  const soon = !v.past && diffMin(now, v.at) < 360;
  const noDriver = w.vehicles.filter((x) => !x.driver).length;
  const bodyId = 'b-' + w.key;
  const shorts = [...new Set(legs.map((l) => l.short))];
  const hotelsOn = new Set(shorts.map((x) => board.edits.hotels?.[x] ?? ''));
  const counted = w.vehicles.reduce((a, x) => a + x.vajba, 0);
  const hotelNames = [...hotelsOn].filter(Boolean).map((id) => { const h = s.hotels.find((x) => x.id === id); return h ? nameOf(h, lang) : id; });

  return (
    <article id={'w-' + w.key} className={cx('mv', `k-${w.kind}`, v.past && !isPast && 'past', isOpen && 'open')}>
      <button className="mv-head" aria-expanded={isOpen} aria-controls={bodyId} onClick={onToggle}>
        <span className="mv-time" dir="ltr">
          <span className="clock">{v.time}</span>
          {v.moved && <span className="was"><s>{w.time}</s><span className="badge">{signed(v.drift)}</span></span>}
          {v.otherDay && <span className="when note">{t.on(v.otherDay)}</span>}
          {v.pickup && <span className="when">{w.kind === 'departure' ? t.leaveNajaf : t.meet} <b className="clock">{v.pickup}</b></span>}
          {v.pickup && w.kind === 'departure' && v.pickup > v.time && <span className="when note">{t.nightBefore}</span>}
        </span>
        <span className="mv-main">
          <span className="mv-title">
            <Icon name={kindIcon(w.kind)} />
            <span><span className="kind">{t.kind[w.kind]}</span> {where}{next && <> <span className="badge next">{t.next}</span></>}{isNew && <> <span className="badge new">{t.isNew}</span></>}</span>
          </span>
          <span className="mv-sub">{w.flights.length ? <span dir="ltr">{w.flights.join(' · ')}</span> : null}{w.flights.length ? ' · ' : ''}{t.tours(legs.length)}: {groups.join(', ')}</span>
          {(!v.past || isPast) && (
            <span className="mv-tags">
              <VehicleTags w={w} soon={soon && !isPast} noDriver={noDriver} board={board} />
              {!isPast && w.flights.map((name) => <FlightTag key={name} name={name} f={board.flights[flightKey(name, w.date, w.kind)]} w={w} today={board.today} />)}
              {!w.vehicles.length && <span className="tag">{w.ownTransport ? t.own : t.noSeats}</span>}
              {!w.vajbaOn && <span className="tag quiet"><Icon name="vajba" size={15} /><s>{t.vajba}</s></span>}
              {w.vajbaOn && w.vajba > 0 && s.vajbaPackets.length > 1 && w.vajbaPacket !== s.vajbaPackets[0].id && (
                <span className="tag"><Icon name="vajba" size={15} />{nameOf(s.vajbaPackets.find((p) => p.id === w.vajbaPacket), lang)}</span>
              )}
              {hotelNames.length > 0 && <span className="tag"><Icon name="hotel" size={15} />{hotelNames.slice(0, 2).join(', ')}{hotelNames.length > 2 ? ` +${hotelNames.length - 2}` : ''}</span>}
            </span>
          )}
        </span>
        <span className="mv-pax"><b>{w.pax}</b>{t.pax}</span>
        <Icon name="chevron" />
      </button>

      {isOpen && (
        <div className="mv-body" id={bodyId}>
          <div className="mv-facts">
            <span><b>{w.seats}</b> {t.seatsNeeded}</span>
            {w.privatePax > 0 && <span><b>{w.privatePax}</b> {t.private}</span>}
            {w.skipped > 0 && <span><b>{w.skipped}</b> {t.notGoing}</span>}
            {w.ownTransport > 0 && <span><b>{w.ownTransport}</b> {t.ownTransport}</span>}
            <span className="route-code" dir="ltr"><Icon name="route" size={15} />{w.route}</span>
            {v.past && !isPast && w.flights.map((name) => <FlightTag key={name} name={name} f={board.flights[flightKey(name, w.date, w.kind)]} w={w} today={board.today} />)}
            <span className="spacer" />
            <button className="btn small wa" onClick={onWhatsApp}><Icon name="whatsapp" size={16} />{t.waWave}</button>
          </div>

          <div className="actions-row">
            <div className="vajba-ctl" role="group" aria-label={t.vajbaOn}>
              <label className="switch">
                <input type="checkbox" checked={w.vajbaOn} onChange={(e) => edit('wave', w.key, { vajba: e.target.checked === s.vajbaKinds.includes(w.kind) ? null : e.target.checked })} />
                <span className="switch-ui" aria-hidden="true" /><Icon name="vajba" size={16} />{t.vajbaOn}
              </label>
              {w.vajbaOn && (
                <span className="vajba-n">
                  <PacketPick w={w} board={board} edit={edit} label={t.vPacket} />
                  <Stepper value={w.vajba} max={999} onChange={(n) => edit('wave', w.key, { vajbaCount: n })} label={t.vajbaCount} />
                  {we.vajbaCount != null
                    ? <button className="btn small quiet" onClick={() => edit('wave', w.key, { vajbaCount: null })}>{t.vajbaReset} ({counted})</button>
                    : <small className="muted">{t.vajbaAuto}</small>}
                </span>
              )}
            </div>
            {s.hotels.length > 0 && legs.length > 1 && (
              <label className="hotel-all"><Icon name="hotel" size={16} />{t.allHotel}
                <select className="select" value={hotelsOn.size === 1 ? [...hotelsOn][0] : '~'} onChange={(e) => e.target.value !== '~' && edit('hotel', shorts.join(','), e.target.value || null)}>
                  {hotelsOn.size > 1 && <option value="~">…</option>}
                  <option value="">{t.noHotel}</option>
                  {s.hotels.map((h) => <option key={h.id} value={h.id}>{nameOf(h, lang)}</option>)}
                </select>
              </label>
            )}
          </div>

          <div className="sub-head">
            <h4>{t.vehicles}</h4>
            <span className="spacer" />
            <span className="mix">
              {shown.map((ty) => (
                <label key={ty}>{nameOf(specOf(s, ty), lang)}
                  <Stepper value={w.vehicles.filter((x) => x.type === ty).length} max={99} onChange={(n) => setCount(ty, n)} label={nameOf(specOf(s, ty), lang)} />
                </label>
              ))}
              {addable.length > 0 && (
                <select className="select add-vehicle" value="" aria-label={t.addVehicle} onChange={(e) => e.target.value && setCount(e.target.value, w.vehicles.filter((x) => x.type === e.target.value).length + 1)}>
                  <option value="">+ {t.addVehicle}</option>
                  {addable.map((ty) => <option key={ty} value={ty}>{nameOf(specOf(s, ty), lang)}</option>)}
                </select>
              )}
              {w.manual && <button className="btn small quiet" onClick={() => edit('reset-wave', w.key, null, { legKeys: w.legKeys })}>{t.backAuto}</button>}
            </span>
          </div>
          {w.vehicles.length > 0
            ? <div className="vehicles">{w.vehicles.map((x) => <VehicleCard key={x.key} v={x} w={w} board={board} edit={edit} />)}</div>
            : <div className="empty">{w.ownTransport ? t.ownNkerp : t.noSeats}</div>}

          <div className="sub-head" style={{ marginTop: 18 }}><h4>{t.toursHead}</h4></div>
          <div className="tours">
            <div className="tour head" aria-hidden="true"><span>{t.colTour}</span><span>{t.colGroup}</span><span className="end">{t.colPax}</span><span>{t.colPrivate}</span><span>{t.colNotGoing}</span><span>{t.colHotel}</span><span /><span>{t.colIn}</span></div>
            {legs.map((l) => {
              const st = derived.seatsByLeg[l.key];
              const e = board.edits.legs[l.key] ?? {};
              const pin = board.edits.pins[l.key];
              const value = pin?.wave ? `w:${pin.wave}` : pin?.vehicle ? `v:${pin.vehicle}` : '';
              const fresh = !isPast && board.firstSeen[l.key] && Date.now() - board.firstSeen[l.key] < NEW_MS;
              const hotel = board.edits.hotels?.[l.short] ?? '';
              return (
                <div key={l.key} className="tour">
                  <span className="id" dir="ltr">{l.short}</span>
                  <span className="who">
                    <b><span className="t">{l.group}</span>{!l.transport && <span className="badge quiet">{t.own}</span>}{fresh && <span className="badge new">{t.isNew}</span>}</b>
                    <small>{l.leader}{l.time !== w.time ? <>, <span dir="ltr">{l.time}</span></> : ''}{l.flight && !w.flights.includes(l.flight) ? <>, <span dir="ltr">{l.flight}</span></> : ''}{l.nkerpTime ? <>, <span dir="ltr" className="muted">{t.nkerpAt(l.nkerpTime)}</span></> : ''}</small>
                  </span>
                  <span className="pax">{l.pax}<span className="sr"> {t.pax}</span></span>
                  <span className="n"><span className="lbl">{t.colPrivate}</span>
                    {st?.perPerson ? <span title={t.fromListHelp}><span className="ro">{st.privatePax}</span> <small>{t.fromList}</small></span>
                      : <Stepper value={e.privatePax ?? st?.privatePax ?? 0} max={l.pax} onChange={(n) => edit('leg', l.key, { privatePax: n })} label={`${t.colPrivate} ${l.short}`} />}
                  </span>
                  <span className="n"><span className="lbl">{t.colNotGoing}</span>
                    {st?.perPerson ? <span title={t.fromListHelp}><span className="ro">{st.skipped}</span> <small>{t.fromList}</small></span>
                      : <Stepper value={e.skipPax ?? st?.skipped ?? 0} max={l.pax} onChange={(n) => edit('leg', l.key, { skipPax: n })} label={`${t.colNotGoing} ${l.short}`} />}
                  </span>
                  <span className="hotel"><span className="lbl">{t.colHotel}</span>
                    {s.hotels.length ? (
                      <select className="select" value={hotel} aria-label={`${t.hotel} ${l.short}`} onChange={(ev) => edit('hotel', l.short, ev.target.value || null)}>
                        <option value="">{t.noHotel}</option>
                        {s.hotels.map((h) => <option key={h.id} value={h.id}>{nameOf(h, lang)}</option>)}
                        {hotel && !s.hotels.some((h) => h.id === hotel) && <option value={hotel}>{hotel}</option>}
                      </select>
                    ) : <span className="muted small">{t.addHotels}</span>}
                  </span>
                  <button className="btn small quiet zbtn" onClick={() => openTour(l.tourId, l.kind)}><Icon name="zaereen" size={16} />{t.zaereen}</button>
                  <span className="place">
                    {(siblings.length > 0 || w.vehicles.length > 1) ? (
                      <select className="select" aria-label={`${t.colIn} ${l.short}`} value={value} onChange={(ev) => {
                        const val = ev.target.value;
                        edit('pin', l.key, val.startsWith('w:') ? { wave: val.slice(2) } : val.startsWith('v:') ? { vehicle: Number(val.slice(2)) } : null);
                      }}>
                        <option value="">{t.placedAuto}</option>
                        {w.vehicles.length > 1 && <optgroup label={t.putIn}>{w.vehicles.map((x) => <option key={x.n} value={`v:${x.n}`}>{nameOf(specOf(s, x.type), lang)} {x.n}</option>)}</optgroup>}
                        {siblings.length > 0 && <optgroup label={t.mergeWith}>{siblings.map((x) => <option key={x.key} value={`w:${x.key}`}>{x.time} {x.flights[0] ?? placeName(x.place, lang)} ({x.pax} {t.pax})</option>)}</optgroup>}
                      </select>
                    ) : <span className="muted small">{w.vehicles[0] ? `${nameOf(specOf(s, w.vehicles[0].type), lang)} 1` : ''}</span>}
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

function VehicleTags({ w, soon, noDriver, board }: { w: Wave; soon: boolean; noDriver: number; board: Board }) {
  const { t, lang } = useT();
  const s = board.settings;
  if (w.vehicles.length <= 3) {
    return <>{w.vehicles.map((x) => (
      <span key={x.key} className="tag">
        <Icon name={vehicleIcon(x.type, s)} size={16} />
        <span><b>{nameOf(specOf(s, x.type), lang)}</b> {x.allotted ? `${x.seated}/${x.allotted}` : t.luggageOnly} <span className={x.driver ? '' : cx('nodriver', soon && 'soon')}>{x.driver || t.noDriver}</span></span>
      </span>
    ))}</>;
  }
  const types = [...new Set(w.vehicles.map((x) => x.type))];
  return (
    <>
      {types.map((ty) => {
        const vs = w.vehicles.filter((x) => x.type === ty);
        return (
          <span key={ty} className="tag">
            <Icon name={vehicleIcon(ty, s)} size={16} /><span><b>{vs.length} × {nameOf(specOf(s, ty), lang)}</b> {vs.reduce((a, x) => a + x.seated, 0)}/{vs.reduce((a, x) => a + x.allotted, 0)}</span>
          </span>
        );
      })}
      {noDriver > 0 && <span className="tag"><Icon name="driver" size={16} /><span className={cx('nodriver', soon && 'soon')}>{noDriver === w.vehicles.length ? t.noDrivers : t.withoutDriver(noDriver)}</span></span>}
    </>
  );
}

function FlightTag({ name, f, w, today }: { name: string; f?: FlightStatus; w: Wave; today: string }) {
  const { t } = useT();
  if (!f) return null;
  if (f.error) return <span className="tag" title={f.route} dir="ltr">{name}: {f.error.toLowerCase()}</span>;
  const live = liveTime(f);
  if (!live) return null;
  const d = diffMin(f.nkerp, live);
  const status = f.status ?? '';
  const bad = /cancel|divert/i.test(status);
  const suspect = Math.abs(d) >= SUSPECT_MIN;
  const settled = /landed|cancel|divert/i.test(status);
  return (
    <span className={cx('tag', bad ? 'bad' : (suspect || Math.abs(d) >= NOTICE_MIN) && 'warn')} title={f.route}>
      <Icon name={w.kind === 'arrival' ? 'arrival' : 'departure'} size={16} />
      <span>
        <b dir="ltr">{name}</b> {settled ? status : <>{f.actual ? t.flightActual : f.estimated ? t.flightEst : t.flightAirline} <span dir="ltr">{clockOn(live, w.date, today)}</span></>}
        {suspect ? <>, {span(d)} {t.checkFlight}</> : d !== 0 && <>, {span(d)} {d > 0 ? t.later : t.earlierW}</>}
      </span>
    </span>
  );
}

function VehicleCard({ v, w, board, edit }: { v: VehiclePlan; w: Wave; board: Board; edit: EditFn }) {
  const { t, lang } = useT();
  const s = board.settings;
  const spec = specOf(s, v.type);
  const full = capacity(v.type, w.kind, s);
  const [driver, setDriver] = useState(v.driver ?? '');
  const [phone, setPhone] = useState(v.driverPhone ?? '');
  const [price, setPrice] = useState(v.price != null ? String(v.price) : '');
  const [voucher, setVoucher] = useState(v.voucher ?? '');
  useEffect(() => { setDriver(v.driver ?? ''); setPhone(v.driverPhone ?? ''); }, [v.driver, v.driverPhone]);
  useEffect(() => { setPrice(v.price != null ? String(v.price) : ''); setVoucher(v.voucher ?? ''); }, [v.price, v.voucher]);
  const name = `${nameOf(spec, lang)} ${v.n}`;
  const bags = Math.max(0, v.seats - v.allotted);
  const route = v.route || w.route;
  const listed = listPrice(s, route, v.type);
  const listId = `drv-${v.key}`;
  const rate = w.kind === 'departure' ? dukhuliyaRate(s, w.place, v.type) : undefined;
  const fee = dukhuliyaOf(s, w, v);
  const saveDriver = () => {
    if (driver === (v.driver ?? '') && phone === (v.driverPhone ?? '')) return;
    const known = s.drivers.find((d) => d.name === driver || d.ar === driver);
    const ph = known?.phone && (!phone || phone === v.driverPhone) ? known.phone : phone;
    if (ph !== phone) setPhone(ph);
    edit('vehicle', v.key, { driver, driverPhone: ph });
  };
  const blurOnEnter = (e: React.KeyboardEvent<HTMLInputElement>) => e.key === 'Enter' && e.currentTarget.blur();
  return (
    <div className={cx('veh', v.manual && 'manual')}>
      <div className="veh-top">
        <Icon name={vehicleIcon(v.type, s)} size={20} />
        <b>{name}</b>
        <span className="right"><b>{v.vajba}</b> {t.vajba}</span>
      </div>
      <div className="meter" role="img" aria-label={t.seatsTaken(v.seated, v.allotted, bags)}>
        <i className="on" style={{ width: `${(v.seated / Math.max(1, v.seats)) * 100}%` }} />
        {bags > 0 && <i className="bag" style={{ width: `${(bags / Math.max(1, v.seats)) * 100}%` }} />}
      </div>
      <div className="veh-seats"><span>{v.seats ? t.seatsTaken(v.seated, v.allotted, bags) : t.luggageOnly}</span></div>
      <div className="veh-ctl">
        <label>{t.type}
          <select className="select" value={v.type} onChange={(e) => edit('vehicle', v.key, { type: e.target.value, allotted: null })}>
            {fleetTypes(s).map((ty) => <option key={ty} value={ty}>{nameOf(specOf(s, ty), lang)}</option>)}
            {!s.fleet[v.type] && <option value={v.type}>{v.type}</option>}
          </select>
        </label>
        <span className="lab">{t.seatsFor}
          <Stepper value={v.allotted} min={0} max={v.seats} onChange={(n) => edit('vehicle', v.key, { allotted: n })} label={`${t.seatsFor} ${name}`} />
        </span>
      </div>
      {v.allotted !== full && (
        <div className="veh-note"><span>{t.usually(full)}</span>
          <button className="btn small quiet" onClick={() => edit('vehicle', v.key, { allotted: null })}>{t.reset}</button></div>
      )}
      {v.loads.length > 0 && <div className="loads">{v.loads.map((x) => <span key={x.legKey} className="load"><b dir="ltr">{x.short}</b> {x.group} {x.count}</span>)}</div>}
      <div className="veh-driver">
        <input className="cell" placeholder={t.driver} value={driver} list={s.drivers.length ? listId : undefined} onChange={(e) => setDriver(e.target.value)} onBlur={saveDriver}
          onKeyDown={blurOnEnter} aria-label={`${t.driver} ${name}`} autoComplete="off" />
        <input className="cell" placeholder={t.phone} inputMode="tel" dir="ltr" value={phone} onChange={(e) => setPhone(e.target.value)} onBlur={saveDriver}
          onKeyDown={blurOnEnter} aria-label={`${t.phone} ${name}`} autoComplete="off" />
        {s.drivers.length > 0 && <datalist id={listId}>{s.drivers.map((d) => <option key={d.id} value={nameOf(d, lang)}>{[d.car, d.phone].filter(Boolean).join(' · ')}</option>)}</datalist>}
      </div>
      <details className="veh-acc" open={Boolean(v.price != null || v.voucher)}>
        <summary><Icon name="money" size={15} />{t.accountsFields}<span className="acc-peek" dir="ltr">{route} · {v.price != null ? fmt(v.price) : listed ? fmt(listed) : '—'}{fee ? ` + ${fmt(fee)}` : ''}{v.voucher ? ` · #${v.voucher}` : ''}</span></summary>
        <div className="veh-acc-body">
          <label>{t.price}
            <input className="cell" inputMode="numeric" dir="ltr" value={price} placeholder={listed ? fmt(listed) : t.noListPrice} onChange={(e) => setPrice(e.target.value.replace(/[^\d]/g, ''))}
              onBlur={() => price !== (v.price != null ? String(v.price) : '') && edit('vehicle', v.key, { price: price ? Number(price) : null })} onKeyDown={blurOnEnter} />
          </label>
          <label>{t.voucher}
            <input className="cell" dir="ltr" value={voucher} onChange={(e) => setVoucher(e.target.value)} onBlur={() => voucher !== (v.voucher ?? '') && edit('vehicle', v.key, { voucher })} onKeyDown={blurOnEnter} />
          </label>
          <label>{t.route}
            <select className="select" value={v.route ?? ''} onChange={(e) => edit('vehicle', v.key, { route: e.target.value || null })}>
              <option value="">{w.route}</option>
              {s.routes.filter((r) => r.code !== w.route).map((r) => <option key={r.code} value={r.code}>{r.code}</option>)}
            </select>
          </label>
          {(spec.nida || v.nida) ? <label className="check"><input type="checkbox" checked={Boolean(v.nida)} onChange={(e) => edit('vehicle', v.key, { nida: e.target.checked || null })} />{t.nida}{spec.nida ? ` (${fmt(spec.nida)})` : ''}</label> : null}
          {rate ? <label className="check" title={t.dukhuliyaHelp}><input type="checkbox" checked={v.dukhuliya !== false} onChange={(e) => edit('vehicle', v.key, { dukhuliya: e.target.checked ? null : false })} />{t.dukhuliya} ({fmt(rate)})</label> : null}
        </div>
      </details>
    </div>
  );
}

export function Stepper({ value, min = 0, max, onChange, label }: { value: number; min?: number; max: number; onChange: (n: number) => void; label: string }) {
  const { t } = useT();
  return (
    <span className="stepper" role="group" aria-label={label} dir="ltr">
      <button type="button" onClick={() => onChange(Math.max(min, value - 1))} disabled={value <= min} aria-label={t.oneLess}><Icon name="minus" size={16} /></button>
      <output aria-live="polite">{value}</output>
      <button type="button" onClick={() => onChange(Math.min(max, value + 1))} disabled={value >= max} aria-label={t.oneMore}><Icon name="plus" size={16} /></button>
    </span>
  );
}

/* ---------------- needs you ---------------- */

interface Item { key: string; tone: 'warn' | 'bad' | 'info' | 'plain'; mark: string; text: React.ReactNode; go?: () => void; goLabel?: string; earlier?: boolean }

function Needs({ board, derived, day, openTour, reveal, now }: BoardProps & { now: string }) {
  const { t, lang } = useT();
  const items: Item[] = [];
  const seen = new Set<string>();
  const dayStart = now.slice(0, 11) + '00:00';
  const goTo = (w?: Wave) => (w ? () => reveal(w) : undefined);
  const onDay = (date: string) => {
    const p = dayParts(date, board.today, lang);
    return p.name === p.weekday ? t.on(p.name) : date === board.today ? t.today : t.tomorrow;
  };

  if (board.sync.error) items.push({ key: 'err', tone: 'bad', mark: t.sync, text: <>{board.sync.error}</> });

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
    const suspect = Math.abs(d) >= SUSPECT_MIN;
    const liveTxt = clockOn(live, l.date, board.today);
    items.push({
      key: k, tone: 'warn', mark: suspect ? t.check : signed(d), earlier: (live > nkerp ? live : nkerp) < shift(now, -90),
      text: <>{suspect ? t.flightSuspect(l.flight, liveTxt, l.time, onDay(l.date), span(d)) : t.flightMoved(l.flight, l.kind === 'arrival' ? t.lands : t.leaves, liveTxt, onDay(l.date), l.time)}
        <small>{f?.status && !suspect ? `${f.status}. ` : ''}{t.toursList(tours.map((x) => x.short).join(', '))}</small></>,
      go: goTo(wave), goLabel: t.showOnBoard,
    });
  }

  const soon = derived.waves.filter((w) => w.date === board.today && `${w.date}T${w.time}` > now && diffMin(now, `${w.date}T${w.time}`) < 360)
    .flatMap((w) => w.vehicles.filter((x) => !x.driver).map((x) => ({ w, x })));
  if (soon.length) items.push({ key: 'drivers', tone: 'plain', mark: String(soon.length),
    text: <>{t.needDrivers(soon.length)}<small>{t.firstIs(`${soon[0].w.time} ${t.kind[soon[0].w.kind]}`)}</small></>,
    go: goTo(soon[0].w), goLabel: t.showOnBoard });

  const fresh = board.legs.filter((l) => l.date >= board.today && board.firstSeen[l.key] && Date.now() - board.firstSeen[l.key] < NEW_MS);
  const byTour = new Map<string, Leg[]>();
  for (const l of fresh) (byTour.get(l.short) ?? byTour.set(l.short, []).get(l.short)!).push(l);
  if (byTour.size && byTour.size <= 8) {
    for (const [short, ls] of byTour) items.push({ key: 'n' + short, tone: 'info', mark: t.isNew,
      text: <>{t.newTour(short, ls[0].group, ago(board.firstSeen[ls[0].key], lang))}<small>{ls.map((l) => `${t.kind[l.kind]} ${onDay(l.date)} ${l.time}`).join(', ')}</small></>,
      go: () => openTour(ls[0].tourId), goLabel: t.openList });
  } else if (byTour.size > 8) {
    items.push({ key: 'new', tone: 'info', mark: String(byTour.size), text: <>{t.newMany(byTour.size)}<small>{t.markedNew}</small></> });
  }

  const live = items.filter((i) => !i.earlier), earlier = items.filter((i) => i.earlier);
  const line = (i: Item) => {
    const cls = cx('need', i.tone !== 'warn' && i.tone);
    const body = <><span className="mark">{i.mark}</span><span className="txt">{i.text}</span></>;
    return i.go
      ? <button key={i.key} className={cls} onClick={i.go} title={i.goLabel}>{body}<Icon name="chevron" size={16} className="go" /></button>
      : <div key={i.key} className={cls}>{body}</div>;
  };
  // On a phone the panel folds to its heading line, with the marks in it, so the timetable starts high on the screen.
  const phone = usePhone();
  const [shut, setShut] = useState(true);
  const folded = phone && shut && live.length > 0;
  const head = <><h3>{t.needs}</h3><span className={cx('count', !live.length && 'zero')}>{live.length}</span></>;
  return (
    <section className={cx('panel needs', folded && 'folded')}>
      {phone && live.length > 0
        ? <button className="panel-head toggle" aria-expanded={!shut} aria-controls="needs-list" onClick={() => setShut(!shut)}>
            {head}
            {folded && <span className="marks" aria-hidden="true">{live.slice(0, 4).map((i) => <span key={i.key} className={`m ${i.tone}`}>{i.mark}</span>)}</span>}
            <Icon name="chevron" size={18} className="fold" />
          </button>
        : <div className="panel-head">{head}</div>}
      {!folded && <div id="needs-list">
        {!live.length && <div className="allclear"><Icon name="check" /><span>{t.allClear}</span></div>}
        {live.slice(0, 8).map(line)}
        {live.length > 8 && <div className="need plain"><span className="mark">+{live.length - 8}</span><span className="txt">{t.more(live.length - 8)}</span></div>}
        {earlier.length > 0 && (
          <details className="need-more">
            <summary>{t.flightChanges(earlier.length)}<Icon name="chevron" size={16} /></summary>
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

/** A local ISO stamp moved by some minutes. */
function shift(iso: string, min: number) {
  return new Date(Date.parse(iso + ':00Z') + min * 60_000).toISOString().slice(0, 16);
}

/** Choose the kind of packet a pick-up gives; its movement's kind is kept as "no choice", so changing that default moves it too. */
export function PacketPick({ w, board, edit, label }: { w: Wave; board: Board; edit: EditFn; label: string }) {
  const { lang } = useT();
  const s = board.settings;
  if (s.vajbaPackets.length < 2) return null;
  const usual = packetFor(w.kind, {}, s);
  return (
    <select className="select packet" value={w.vajbaPacket} aria-label={label}
      onChange={(e) => edit('wave', w.key, { vajbaPacket: e.target.value === usual ? null : e.target.value })}>
      {s.vajbaPackets.map((p) => <option key={p.id} value={p.id}>{nameOf(p, lang)}</option>)}
    </select>
  );
}
