import { useState } from 'react';
import { carMessage, waLink } from '../shared/messages.ts';
import { fleetTypes, listPrice, specOf } from '../shared/plan.ts';
import type { CarBooking } from '../shared/types.ts';
import { api, type Board } from './api.ts';
import type { Run, Say } from './App.tsx';
import { nameOf, useT } from './i18n.ts';
import { Icon } from './icons.tsx';
import { cx, dayParts, fmt } from './util.ts';

const blank = (today: string): CarBooking => ({
  id: '', date: today, time: '10:00', passenger: '', phone: '', pax: 1, from: '', to: '', trip: 'City', car: '', driver: '', driverPhone: '',
  staff: '', tour: '', status: 'Requested', notes: '', createdAt: 0,
});
const STATUSES: CarBooking['status'][] = ['Requested', 'Confirmed', 'Done', 'Cancelled'];

export function CarsTab({ board, run, say }: { board: Board; run: Run; say: Say }) {
  const { t, lang } = useT();
  const s = board.settings;
  const [c, setC] = useState<CarBooking>(() => blank(board.today));
  const [showDone, setShowDone] = useState(false);
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof CarBooking>(k: K, v: CarBooking[K]) => setC((x) => ({ ...x, [k]: v }));
  const msgLang = s.whatsapp.lang ?? lang;
  const full = (x: CarBooking) => carMessage(x, msgLang, s);
  const preview = full({ ...c, passenger: c.passenger || t.passenger, from: c.from || t.fromPh, to: c.to || t.toPh });
  const places = [...new Set([...s.hotels.map((h) => nameOf(h, lang)), ...(lang === 'ar'
    ? ['حرم الإمام علي', 'مطار النجف', 'مطار بغداد', 'الكوفة', 'كربلاء', 'سفوان', 'الحنانة', 'كميل', 'مولانا رشيد']
    : ['Haram of Maulana Ali', 'Najaf Airport', 'Baghdad Airport', 'Kufa', 'Karbala', 'Saffan', 'Hannanah', 'Kumail', 'Moulana Rushaid'])])];
  const route = (c.route || (c.trip === 'Intercity' ? 'INTERCITY' : 'CITY')).toUpperCase();
  const listed = c.vehicle ? listPrice(s, route, c.vehicle) : undefined;
  const save = async () => {
    if (!c.passenger.trim() || !c.from.trim() || !c.to.trim()) { say(t.needCar, true); return; }
    setSaving(true);
    if (await run(api.car(c), c.id ? t.bookingUpdated : t.bookingSaved)) setC(blank(board.today));
    setSaving(false);
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(full(c)); say(t.copied); } catch { say(t.copyFail, true); }
  };
  const pickDriver = (name: string) => {
    const d = s.drivers.find((x) => x.name === name || x.ar === name);
    setC((x) => ({ ...x, driver: name, driverPhone: d?.phone && !x.driverPhone ? d.phone : x.driverPhone, car: d?.car && !x.car ? d.car : x.car }));
  };
  const list = [...board.cars].filter((x) => showDone || (x.date >= board.today && x.status !== 'Done' && x.status !== 'Cancelled'))
    .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));

  return (
    <>
      <div className="page-head">
        <div>
          <h2>{t.carsTitle}</h2>
          <p>{t.carsHelp}</p>
        </div>
      </div>
      <div className="cols">
        <section className="panel panel-pad" aria-labelledby="car-form">
          <h3 className="title" id="car-form" style={{ marginBottom: 14 }}>{c.id ? t.editBooking(c.id) : t.bookCar}</h3>
          <form className="form" onSubmit={(e) => { e.preventDefault(); void save(); }}>
            <label className="field">{t.passenger}<input value={c.passenger} onChange={(e) => set('passenger', e.target.value)} placeholder={t.passengerPh} autoComplete="off" /></label>
            <label className="field">{t.phone}<input value={c.phone} type="tel" inputMode="tel" dir="ltr" onChange={(e) => set('phone', e.target.value)} placeholder="+964 …" autoComplete="off" /></label>
            <label className="field">{t.date}<input type="date" value={c.date} onChange={(e) => set('date', e.target.value)} /></label>
            <label className="field">{t.time}<input type="time" value={c.time} onChange={(e) => set('time', e.target.value)} /></label>
            <label className="field">{t.from}<input list="places" value={c.from} onChange={(e) => set('from', e.target.value)} placeholder={t.fromPh} /></label>
            <label className="field">{t.to}<input list="places" value={c.to} onChange={(e) => set('to', e.target.value)} placeholder={t.toPh} /></label>
            <label className="field">{t.trip}
              <select value={c.trip} onChange={(e) => set('trip', e.target.value as CarBooking['trip'])}><option value="City">{t.city}</option><option value="Intercity">{t.intercity}</option></select>
            </label>
            <label className="field">{t.pax.charAt(0).toUpperCase() + t.pax.slice(1)}<input type="number" inputMode="numeric" min={1} value={c.pax} onChange={(e) => set('pax', Math.max(1, Number(e.target.value) || 1))} /></label>
            <label className="field">{t.vehicleKind}
              <select value={c.vehicle ?? ''} onChange={(e) => set('vehicle', e.target.value || undefined)}>
                <option value="">{t.none}</option>
                {fleetTypes(s).map((ty) => <option key={ty} value={ty}>{nameOf(specOf(s, ty), lang)}</option>)}
              </select>
            </label>
            <label className="field">{t.carPlate}<input value={c.car} onChange={(e) => set('car', e.target.value)} placeholder={t.carPh} /></label>
            <label className="field">{t.driver}<input value={c.driver} list={s.drivers.length ? 'car-drivers' : undefined} onChange={(e) => pickDriver(e.target.value)} autoComplete="off" /></label>
            <label className="field">{t.phone} ({t.driver})<input value={c.driverPhone} type="tel" inputMode="tel" dir="ltr" onChange={(e) => set('driverPhone', e.target.value)} autoComplete="off" /></label>
            <label className="field">{t.tourId}<input value={c.tour} inputMode="numeric" dir="ltr" onChange={(e) => set('tour', e.target.value)} placeholder="3556" /></label>
            <label className="field">{t.staffResp}<input value={c.staff} onChange={(e) => set('staff', e.target.value)} placeholder={t.staffPh} /></label>
            <label className="field">{t.route}
              <input value={c.route ?? ''} list="car-routes" dir="ltr" onChange={(e) => set('route', e.target.value.toUpperCase() || undefined)} placeholder={c.trip === 'Intercity' ? 'N-K-N' : 'CITY'} />
            </label>
            <label className="field">{t.price}
              <input value={c.price ?? ''} inputMode="numeric" dir="ltr" onChange={(e) => set('price', e.target.value ? Number(e.target.value.replace(/[^\d]/g, '')) : undefined)} placeholder={listed ? fmt(listed) : '—'} />
            </label>
            <label className="field">{t.voucher}<input value={c.voucher ?? ''} dir="ltr" onChange={(e) => set('voucher', e.target.value || undefined)} /></label>
            <label className="field">{t.status}
              <select value={c.status} onChange={(e) => set('status', e.target.value as CarBooking['status'])}>{STATUSES.map((x) => <option key={x} value={x}>{t.statuses[x]}</option>)}</select>
            </label>
            <label className="field full">{t.notes}<textarea value={c.notes} onChange={(e) => set('notes', e.target.value)} placeholder={t.notesPh} /></label>
            <div className="row-actions full" style={{ marginTop: 4 }}>
              <button className="btn primary" type="submit" disabled={saving}>{saving ? t.saving : c.id ? t.saveChanges : t.saveBooking}</button>
              {c.id && <button className="btn quiet" type="button" onClick={() => setC(blank(board.today))}>{t.newBooking}</button>}
              {c.id && <button className="btn quiet danger-text" type="button" onClick={async () => { if (await run(api.car({ id: c.id, remove: true }), t.removed)) setC(blank(board.today)); }}><Icon name="trash" size={16} />{t.removeBooking}</button>}
            </div>
          </form>
          <datalist id="places">{places.map((p) => <option key={p} value={p} />)}</datalist>
          <datalist id="car-drivers">{s.drivers.map((d) => <option key={d.id} value={nameOf(d, lang)}>{[d.car, d.phone].filter(Boolean).join(' · ')}</option>)}</datalist>
          <datalist id="car-routes">{s.routes.map((r) => <option key={r.code} value={r.code}>{nameOf({ name: r.name ?? r.code, ar: r.ar }, lang)}</option>)}</datalist>
        </section>

        <div className="stack">
          <section className="panel panel-pad" aria-labelledby="car-msg">
            <h3 className="title" id="car-msg" style={{ marginBottom: 12 }}>{t.msgFor}</h3>
            <pre className="msg" dir={msgLang === 'ar' ? 'rtl' : 'ltr'}>{preview}</pre>
            <div className="row-actions">
              <a className="btn wa solid" href={waLink(c.driverPhone, full(c))} target="_blank" rel="noreferrer"><Icon name="whatsapp" size={16} />{t.waDriver}</a>
              <a className="btn wa" href={waLink(c.phone, full(c))} target="_blank" rel="noreferrer"><Icon name="whatsapp" size={16} />{t.waPassenger}</a>
              {s.whatsapp.number && <a className="btn wa" href={waLink(s.whatsapp.number, full(c))} target="_blank" rel="noreferrer"><Icon name="whatsapp" size={16} />{t.waDesk}</a>}
              <button className="btn quiet" onClick={copy}><Icon name="copy" size={16} />{t.copy}</button>
            </div>
          </section>
          <section aria-labelledby="car-list" className="stack" style={{ gap: 10 }}>
            <div className="list-head">
              <h3 id="car-list">{t.bookings}</h3>
              <button className="btn small quiet" onClick={() => setShowDone(!showDone)} aria-pressed={showDone}>{showDone ? t.hideDone : t.showAll}</button>
            </div>
            {!list.length && <div className="empty">{t.noBookings}</div>}
            {list.length > 0 && (
              <div className="bookings">
                {list.map((b) => {
                  const p = dayParts(b.date, board.today, lang);
                  return (
                    <div key={b.id} className={cx('booking', b.status === 'Cancelled' && 'cancelled')}>
                      <div><span className="clock" dir="ltr">{b.time}</span><small>{p.name} {p.date}</small></div>
                      <div><b>{b.passenger}</b>{b.pax > 1 ? `, ${b.pax} ${t.pax}` : ''}
                        <small>{b.from} → {b.to}{b.driver ? `, ${t.driverIs(b.driver)}` : `, ${t.noDriverYet}`}{b.price ? ` · ${fmt(b.price)}` : ''}{b.voucher ? ` · #${b.voucher}` : ''}</small></div>
                      <div className="row-actions" style={{ justifyContent: 'flex-end' }}>
                        <span className={`status ${b.status}`}>{t.statuses[b.status]}</span>
                        <button className="btn small quiet" onClick={() => { setC({ ...blank(board.today), ...b }); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>{t.edit}</button>
                        {b.driverPhone && <a className="btn small quiet" href={waLink(b.driverPhone, full(b))} target="_blank" rel="noreferrer"><Icon name="whatsapp" size={16} />{t.send}</a>}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>
    </>
  );
}
