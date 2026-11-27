import { useState } from 'react';
import { carMessage, waLink } from '../shared/messages.ts';
import type { CarBooking } from '../shared/types.ts';
import { api, type Board } from './api.ts';
import type { Run } from './App.tsx';
import { Icon } from './icons.tsx';
import { dayParts } from './util.ts';

const blank = (today: string): CarBooking => ({
  id: '', date: today, time: '10:00', passenger: '', phone: '', pax: 1, from: '', to: '', trip: 'City', car: '', driver: '', driverPhone: '',
  staff: '', tour: '', status: 'Requested', notes: '', createdAt: 0,
});

const PLACES = ['Najaf hotel', 'Haram of Maulana Ali', 'Najaf Airport', 'Baghdad Airport', 'Kufa', 'Karbala', 'Saffan', 'Hannanah', 'Kumail', 'Moulana Rushaid'];

export function CarsTab({ board, run, say }: { board: Board; run: Run; say: (t: string, e?: boolean) => void }) {
  const [c, setC] = useState<CarBooking>(() => blank(board.today));
  const [showDone, setShowDone] = useState(false);
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof CarBooking>(k: K, v: CarBooking[K]) => setC((x) => ({ ...x, [k]: v }));
  const msg = carMessage({ ...c, passenger: c.passenger || 'Passenger name', from: c.from || 'Pick-up place', to: c.to || 'Drop place' });
  const save = async () => {
    if (!c.passenger.trim() || !c.from.trim() || !c.to.trim()) { say('Add the passenger, pick-up and drop first', true); return; }
    setSaving(true);
    if (await run(api.car(c), c.id ? 'Booking updated' : 'Booking saved. It is in the Sheet too.')) setC(blank(board.today));
    setSaving(false);
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(carMessage(c)); say('Message copied'); } catch { say('Copy did not work in this browser; select the text instead', true); }
  };
  const list = [...board.cars].filter((x) => showDone || (x.date >= board.today && x.status !== 'Done' && x.status !== 'Cancelled'))
    .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));

  return (
    <>
      <div className="page-head">
        <div>
          <h2>Cars</h2>
          <p>Book a car for a zair or staff, then send the same message to the driver and the passenger. Bookings are kept in the Sheet too.</p>
        </div>
      </div>
      <div className="cols">
        <section className="panel panel-pad" aria-labelledby="car-form">
          <h3 className="title" id="car-form" style={{ marginBottom: 14 }}>{c.id ? `Edit booking ${c.id}` : 'Book a car'}</h3>
          <form className="form" onSubmit={(e) => { e.preventDefault(); void save(); }}>
            <label className="field">Passenger<input value={c.passenger} onChange={(e) => set('passenger', e.target.value)} placeholder="Name of the zair or staff" autoComplete="off" /></label>
            <label className="field">Phone<input value={c.phone} type="tel" inputMode="tel" onChange={(e) => set('phone', e.target.value)} placeholder="+964 …" autoComplete="off" /></label>
            <label className="field">Date<input type="date" value={c.date} onChange={(e) => set('date', e.target.value)} /></label>
            <label className="field">Time<input type="time" value={c.time} onChange={(e) => set('time', e.target.value)} /></label>
            <label className="field">From<input list="places" value={c.from} onChange={(e) => set('from', e.target.value)} placeholder="Pick-up" /></label>
            <label className="field">To<input list="places" value={c.to} onChange={(e) => set('to', e.target.value)} placeholder="Drop" /></label>
            <label className="field">Trip
              <select value={c.trip} onChange={(e) => set('trip', e.target.value as CarBooking['trip'])}><option>City</option><option>Intercity</option></select>
            </label>
            <label className="field">Pax<input type="number" inputMode="numeric" min={1} value={c.pax} onChange={(e) => set('pax', Math.max(1, Number(e.target.value) || 1))} /></label>
            <label className="field">Car<input value={c.car} onChange={(e) => set('car', e.target.value)} placeholder="GMC, sedan, plate" /></label>
            <label className="field">Tour ID<input value={c.tour} inputMode="numeric" onChange={(e) => set('tour', e.target.value)} placeholder="3556" /></label>
            <label className="field">Driver<input value={c.driver} onChange={(e) => set('driver', e.target.value)} autoComplete="off" /></label>
            <label className="field">Driver phone<input value={c.driverPhone} type="tel" inputMode="tel" onChange={(e) => set('driverPhone', e.target.value)} autoComplete="off" /></label>
            <label className="field">Musaid / staff<input value={c.staff} onChange={(e) => set('staff', e.target.value)} placeholder="Who is responsible" /></label>
            <label className="field">Status
              <select value={c.status} onChange={(e) => set('status', e.target.value as CarBooking['status'])}>{['Requested', 'Confirmed', 'Done', 'Cancelled'].map((s) => <option key={s}>{s}</option>)}</select>
            </label>
            <label className="field full">Notes<textarea value={c.notes} onChange={(e) => set('notes', e.target.value)} placeholder="Wheelchair, luggage, waiting time…" /></label>
            <div className="row-actions full" style={{ marginTop: 4 }}>
              <button className="btn primary" type="submit" disabled={saving}>{saving ? 'Saving…' : c.id ? 'Save changes' : 'Save booking'}</button>
              {c.id && <button className="btn quiet" type="button" onClick={() => setC(blank(board.today))}>New booking</button>}
            </div>
          </form>
          <datalist id="places">{PLACES.map((p) => <option key={p} value={p} />)}</datalist>
        </section>

        <div className="stack">
          <section className="panel panel-pad" aria-labelledby="car-msg">
            <h3 className="title" id="car-msg" style={{ marginBottom: 12 }}>Message for the driver and the passenger</h3>
            <pre className="msg">{msg}</pre>
            <div className="row-actions">
              <a className="btn primary" href={waLink(c.driverPhone, carMessage(c))} target="_blank" rel="noreferrer"><Icon name="send" size={16} />WhatsApp the driver</a>
              <a className="btn" href={waLink(c.phone, carMessage(c))} target="_blank" rel="noreferrer"><Icon name="send" size={16} />WhatsApp the passenger</a>
              <button className="btn quiet" onClick={copy}><Icon name="copy" size={16} />Copy</button>
            </div>
          </section>
          <section aria-labelledby="car-list" className="stack" style={{ gap: 10 }}>
            <div className="list-head">
              <h3 id="car-list">Bookings</h3>
              <button className="btn small quiet" onClick={() => setShowDone(!showDone)} aria-pressed={showDone}>{showDone ? 'Hide done and cancelled' : 'Show all'}</button>
            </div>
            {!list.length && <div className="empty">No upcoming car bookings. Saved bookings also appear in the Sheet's Car bookings tab, and rows typed there show up here.</div>}
            {list.length > 0 && (
              <div className="bookings">
                {list.map((b) => {
                  const p = dayParts(b.date, board.today);
                  return (
                    <div key={b.id} className={`booking ${b.status === 'Cancelled' ? 'cancelled' : ''}`}>
                      <div><span className="clock">{b.time}</span><small>{p.name} {p.date}</small></div>
                      <div><b>{b.passenger}</b>{b.pax > 1 ? `, ${b.pax} pax` : ''}<small>{b.from} to {b.to}{b.driver ? `, driver ${b.driver}` : ', no driver yet'}</small></div>
                      <div className="row-actions" style={{ justifyContent: 'flex-end' }}>
                        <span className={`status ${b.status}`}>{b.status}</span>
                        <button className="btn small quiet" onClick={() => { setC({ ...blank(board.today), ...b }); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>Edit</button>
                        {b.driverPhone && <a className="btn small quiet" href={waLink(b.driverPhone, carMessage(b))} target="_blank" rel="noreferrer"><Icon name="send" size={16} />Send</a>}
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
