import { useState } from 'react';
import { carMessage, waLink } from '../shared/messages.ts';
import type { CarBooking } from '../shared/types.ts';
import { api, type Board } from './api.ts';
import { dayParts } from './util.ts';

const blank = (today: string): CarBooking => ({
  id: '', date: today, time: '10:00', passenger: '', phone: '', pax: 1, from: '', to: '', trip: 'City', car: '', driver: '', driverPhone: '',
  staff: '', tour: '', status: 'Requested', notes: '', createdAt: 0,
});

const PLACES = ['Najaf hotel', 'Haram of Maulana Ali', 'Najaf Airport', 'Baghdad Airport', 'Kufa', 'Karbala', 'Saffan', 'Hannanah', 'Kumail', 'Moulana Rushaid'];

export function CarsTab({ board, run, say }: { board: Board; run: (p: Promise<Board>, done?: string) => Promise<boolean>; say: (t: string, e?: boolean) => void }) {
  const [c, setC] = useState<CarBooking>(() => blank(board.today));
  const [showDone, setShowDone] = useState(false);
  const set = <K extends keyof CarBooking>(k: K, v: CarBooking[K]) => setC((x) => ({ ...x, [k]: v }));
  const msg = carMessage({ ...c, passenger: c.passenger || 'Passenger name', from: c.from || 'Pick-up place', to: c.to || 'Drop place' });
  const save = async () => {
    if (!c.passenger.trim() || !c.from.trim() || !c.to.trim()) { say('Add the passenger, pick-up and drop first', true); return; }
    if (await run(api.car(c), c.id ? 'Booking updated' : 'Booking saved. It is in the Sheet too.')) setC(blank(board.today));
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(carMessage(c)); say('Message copied'); } catch { say('Copy did not work in this browser; select the text instead', true); }
  };
  const list = [...board.cars].filter((x) => showDone || (x.date >= board.today && x.status !== 'Done' && x.status !== 'Cancelled'))
    .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));

  return (
    <div className="cols">
      <section className="panel">
        <h3>{c.id ? `Edit booking ${c.id}` : 'Book a car'}</h3>
        <div className="form">
          <label className="field">Passenger<input value={c.passenger} onChange={(e) => set('passenger', e.target.value)} placeholder="Name of the zair or staff" /></label>
          <label className="field">Phone<input value={c.phone} inputMode="tel" onChange={(e) => set('phone', e.target.value)} placeholder="+964 …" /></label>
          <label className="field">Date<input type="date" value={c.date} onChange={(e) => set('date', e.target.value)} /></label>
          <label className="field">Time<input type="time" value={c.time} onChange={(e) => set('time', e.target.value)} /></label>
          <label className="field">From<input list="places" value={c.from} onChange={(e) => set('from', e.target.value)} placeholder="Pick-up" /></label>
          <label className="field">To<input list="places" value={c.to} onChange={(e) => set('to', e.target.value)} placeholder="Drop" /></label>
          <label className="field">Trip
            <select value={c.trip} onChange={(e) => set('trip', e.target.value as CarBooking['trip'])}><option>City</option><option>Intercity</option></select>
          </label>
          <label className="field">Pax<input type="number" min={1} value={c.pax} onChange={(e) => set('pax', Math.max(1, Number(e.target.value) || 1))} /></label>
          <label className="field">Car<input value={c.car} onChange={(e) => set('car', e.target.value)} placeholder="GMC, sedan, plate" /></label>
          <label className="field">Tour ID<input value={c.tour} onChange={(e) => set('tour', e.target.value)} placeholder="3556" /></label>
          <label className="field">Driver<input value={c.driver} onChange={(e) => set('driver', e.target.value)} /></label>
          <label className="field">Driver phone<input value={c.driverPhone} inputMode="tel" onChange={(e) => set('driverPhone', e.target.value)} /></label>
          <label className="field">Musaid / staff<input value={c.staff} onChange={(e) => set('staff', e.target.value)} placeholder="Who is responsible" /></label>
          <label className="field">Status
            <select value={c.status} onChange={(e) => set('status', e.target.value as CarBooking['status'])}>{['Requested', 'Confirmed', 'Done', 'Cancelled'].map((s) => <option key={s}>{s}</option>)}</select>
          </label>
          <label className="field full">Notes<textarea value={c.notes} onChange={(e) => set('notes', e.target.value)} placeholder="Wheelchair, luggage, waiting time…" /></label>
        </div>
        <datalist id="places">{PLACES.map((p) => <option key={p} value={p} />)}</datalist>
        <div className="row-actions" style={{ marginTop: 14 }}>
          <button className="btn primary" onClick={save}>{c.id ? 'Save changes' : 'Save booking'}</button>
          {c.id && <button className="btn quiet" onClick={() => setC(blank(board.today))}>New booking</button>}
        </div>
      </section>

      <section>
        <div className="panel">
          <h3>Message for the driver and the passenger</h3>
          <pre className="msg">{msg}</pre>
          <div className="row-actions">
            <button className="btn" onClick={copy}>Copy message</button>
            <a className="btn gold" href={waLink(c.driverPhone, carMessage(c))} target="_blank" rel="noreferrer">WhatsApp the driver</a>
            <a className="btn" href={waLink(c.phone, carMessage(c))} target="_blank" rel="noreferrer">WhatsApp the passenger</a>
          </div>
        </div>
        <div className="list">
          <div style={{ display: 'flex', alignItems: 'center' }}>
            <h3 style={{ margin: 0, fontSize: 16 }}>Bookings</h3>
            <button className="btn quiet" style={{ marginLeft: 'auto' }} onClick={() => setShowDone(!showDone)}>{showDone ? 'Hide done and cancelled' : 'Show all'}</button>
          </div>
          {!list.length && <div className="empty">No upcoming car bookings. Saved bookings also appear in the Sheet's Car bookings tab, and rows typed there show up here.</div>}
          {list.map((b) => {
            const p = dayParts(b.date, board.today);
            return (
              <div key={b.id} className={`booking ${b.status === 'Cancelled' ? 'cancelled' : ''}`}>
                <div><span className="num">{b.time}</span><small style={{ display: 'block' }}>{p.name} {p.date}</small></div>
                <div><b>{b.passenger}</b>{b.pax > 1 ? `, ${b.pax} pax` : ''}<small style={{ display: 'block' }}>{b.from} to {b.to}{b.driver ? `, driver ${b.driver}` : ', no driver yet'}</small></div>
                <div className="row-actions" style={{ justifyContent: 'flex-end' }}>
                  <span className={`status ${b.status}`}>{b.status}</span>
                  <button className="btn quiet" onClick={() => { setC({ ...blank(board.today), ...b }); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>Edit</button>
                  {b.driverPhone && <a className="btn quiet" href={waLink(b.driverPhone, carMessage(b))} target="_blank" rel="noreferrer">Send</a>}
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
