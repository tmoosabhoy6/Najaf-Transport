import { useState } from 'react';
import { VEHICLE_LABEL, type Settings, type VehicleType } from '../shared/types.ts';
import { api, type Board } from './api.ts';

export function SettingsTab({ board, run }: { board: Board; run: (p: Promise<Board>, done?: string) => Promise<boolean> }) {
  const [s, setS] = useState<Settings>(board.settings);
  const dirty = JSON.stringify(s) !== JSON.stringify(board.settings);
  const fleet = (t: VehicleType, k: keyof Settings['fleet']['bus'], v: number | boolean) => setS((x) => ({ ...x, fleet: { ...x.fleet, [t]: { ...x.fleet[t], [k]: v } } }));
  const places = Object.keys({ ...s.pickupLead, ...s.arrivalMeet });
  return (
    <div className="cols">
      <section className="panel">
        <h3>Vehicles</h3>
        <p style={{ margin: '-6px 0 12px', color: 'var(--ink-3)', fontSize: 14 }}>
          On arrivals, departures and Karbala transfers luggage travels too, so each vehicle seats fewer zaereen. Atraf uses every seat.
          The planner picks the cheapest mix that seats everyone, keeping each group together where it can.
        </p>
        <table className="grid">
          <thead><tr><th>Vehicle</th><th>Seats</th><th>Seats with luggage</th><th>Running cost</th><th>Planner may use</th></tr></thead>
          <tbody>
            {(Object.keys(s.fleet) as VehicleType[]).map((t) => (
              <tr key={t}>
                <td><b>{VEHICLE_LABEL[t]}</b></td>
                <td><input className="cell-input" type="number" min={1} value={s.fleet[t].seats} onChange={(e) => fleet(t, 'seats', Number(e.target.value) || 1)} /></td>
                <td><input className="cell-input" type="number" min={0} value={s.fleet[t].luggageSeats} onChange={(e) => fleet(t, 'luggageSeats', Number(e.target.value) || 0)} /></td>
                <td><input className="cell-input" type="number" step={0.05} min={0.05} value={s.fleet[t].cost} onChange={(e) => fleet(t, 'cost', Number(e.target.value) || 1)} /></td>
                <td><input type="checkbox" checked={s.fleet[t].auto} onChange={(e) => fleet(t, 'auto', e.target.checked)} aria-label={`Planner may use ${t}`} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="form" style={{ marginTop: 16 }}>
          <label className="field">Group movements within (minutes)<input type="number" min={0} value={s.waveMinutes} onChange={(e) => setS({ ...s, waveMinutes: Number(e.target.value) || 0 })} /></label>
          <label className="field">Staff per vehicle (for vajba)<input type="number" min={0} value={s.staffPerVehicle} onChange={(e) => setS({ ...s, staffPerVehicle: Number(e.target.value) || 0 })} /></label>
          <label className="field">Days shown ahead<input type="number" min={2} max={21} value={s.daysAhead} onChange={(e) => setS({ ...s, daysAhead: Math.min(21, Math.max(2, Number(e.target.value) || 10)) })} /></label>
          <label className="field" style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 22 }}>
            <input type="checkbox" checked={s.infantsTakeSeat} onChange={(e) => setS({ ...s, infantsTakeSeat: e.target.checked })} /> Infants get their own seat
          </label>
        </div>
        <h3 style={{ marginTop: 20 }}>Timing at each place</h3>
        <table className="grid">
          <thead><tr><th>Place</th><th>Leave Najaf before a flight (min)</th><th>Meet after landing (min)</th></tr></thead>
          <tbody>
            {places.map((p) => (
              <tr key={p}>
                <td>{p}</td>
                <td><input className="cell-input" type="number" value={s.pickupLead[p] ?? 0} onChange={(e) => setS({ ...s, pickupLead: { ...s.pickupLead, [p]: Number(e.target.value) || 0 } })} /></td>
                <td><input className="cell-input" type="number" value={s.arrivalMeet[p] ?? 0} onChange={(e) => setS({ ...s, arrivalMeet: { ...s.arrivalMeet, [p]: Number(e.target.value) || 0 } })} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="row-actions" style={{ marginTop: 16 }}>
          <button className="btn primary" disabled={!dirty} onClick={() => run(api.settings(s), 'Settings saved')}>Save settings</button>
          {dirty && <button className="btn quiet" onClick={() => setS(board.settings)}>Undo changes</button>}
        </div>
      </section>
      <section className="panel">
        <h3>Sync log</h3>
        <p style={{ margin: '-6px 0 12px', color: 'var(--ink-3)', fontSize: 14 }}>
          Every minute the app reads NKERP (arrivals, departures, Karbala transfers and zaereen lists) and NJF - 26 in MEMS - DB (Atraf dates,
          times and pax), checks live flight times, and updates the Sheet. Changes typed into the Sheet's pale yellow columns come back here.
        </p>
        <div className="log">
          {board.log.map((e, i) => (
            <div key={i} className={e.level}><span>{new Date(e.at + 3 * 3600_000).toISOString().slice(5, 16).replace('T', ' ')}</span><span>{e.text}</span></div>
          ))}
          {!board.log.length && <span style={{ color: 'var(--ink-3)' }}>Nothing logged yet.</span>}
        </div>
      </section>
    </div>
  );
}
