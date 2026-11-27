import { useState } from 'react';
import { VEHICLE_LABEL, type Settings, type VehicleType } from '../shared/types.ts';
import { api, type Board } from './api.ts';
import type { Run } from './App.tsx';
import { Icon, vehicleIcon } from './icons.tsx';

export function SettingsTab({ board, run }: { board: Board; run: Run }) {
  const [s, setS] = useState<Settings>(board.settings);
  const [saving, setSaving] = useState(false);
  const dirty = JSON.stringify(s) !== JSON.stringify(board.settings);
  const fleet = (t: VehicleType, k: keyof Settings['fleet']['bus'], v: number | boolean) => setS((x) => ({ ...x, fleet: { ...x.fleet, [t]: { ...x.fleet[t], [k]: v } } }));
  const places = Object.keys({ ...s.pickupLead, ...s.arrivalMeet });
  const save = async () => { setSaving(true); await run(api.settings(s), 'Settings saved'); setSaving(false); };
  return (
    <>
      <div className="page-head">
        <div>
          <h2>Settings</h2>
          <p>How the planner seats zaereen and times each pick-up, and what the last syncs did.</p>
        </div>
      </div>
      <div className="cols">
        <section className="panel panel-pad" aria-labelledby="set-fleet">
          <h3 className="title" id="set-fleet">Vehicles</h3>
          <p className="lede">
            On arrivals, departures and Karbala transfers luggage travels too, so each vehicle seats fewer zaereen. Atraf uses every seat.
            The planner picks the cheapest mix that seats everyone, keeping each group together where it can.
          </p>
          <div className="scroll-x">
            <table className="grid reflow">
              <thead><tr><th>Vehicle</th><th>Seats</th><th>Seats with luggage</th><th>Running cost</th><th>Planner may use</th></tr></thead>
              <tbody>
                {(Object.keys(s.fleet) as VehicleType[]).map((t) => (
                  <tr key={t}>
                    <td className="full"><b style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}><Icon name={vehicleIcon(t)} />{VEHICLE_LABEL[t]}</b></td>
                    <td data-label="Seats"><input className="box num" type="number" inputMode="numeric" min={1} value={s.fleet[t].seats} onChange={(e) => fleet(t, 'seats', Number(e.target.value) || 1)} aria-label={`${VEHICLE_LABEL[t]} seats`} /></td>
                    <td data-label="Seats with luggage"><input className="box num" type="number" inputMode="numeric" min={0} value={s.fleet[t].luggageSeats} onChange={(e) => fleet(t, 'luggageSeats', Number(e.target.value) || 0)} aria-label={`${VEHICLE_LABEL[t]} seats with luggage`} /></td>
                    <td data-label="Running cost"><input className="box num" type="number" inputMode="decimal" step={0.05} min={0.05} value={s.fleet[t].cost} onChange={(e) => fleet(t, 'cost', Number(e.target.value) || 1)} aria-label={`${VEHICLE_LABEL[t]} running cost`} /></td>
                    <td data-label="Planner may use"><input type="checkbox" checked={s.fleet[t].auto} onChange={(e) => fleet(t, 'auto', e.target.checked)} aria-label={`Planner may use ${VEHICLE_LABEL[t].toLowerCase()}`} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="form" style={{ marginTop: 18 }}>
            <label className="field">Group movements within (minutes)<input type="number" inputMode="numeric" min={0} value={s.waveMinutes} onChange={(e) => setS({ ...s, waveMinutes: Number(e.target.value) || 0 })} /></label>
            <label className="field">Staff per vehicle (for vajba)<input type="number" inputMode="numeric" min={0} value={s.staffPerVehicle} onChange={(e) => setS({ ...s, staffPerVehicle: Number(e.target.value) || 0 })} /></label>
            <label className="field">Days shown ahead<input type="number" inputMode="numeric" min={2} max={21} value={s.daysAhead} onChange={(e) => setS({ ...s, daysAhead: Math.min(21, Math.max(2, Number(e.target.value) || 10)) })} /></label>
            <label className="check"><input type="checkbox" checked={s.infantsTakeSeat} onChange={(e) => setS({ ...s, infantsTakeSeat: e.target.checked })} />Infants get their own seat</label>
          </div>
          <h3 className="title" id="set-timing" style={{ marginTop: 26, marginBottom: 6 }}>Timing at each place</h3>
          <div className="scroll-x">
            <table className="grid reflow" aria-labelledby="set-timing">
              <thead><tr><th>Place</th><th>Leave Najaf before a flight (min)</th><th>Meet after landing (min)</th></tr></thead>
              <tbody>
                {places.map((p) => (
                  <tr key={p}>
                    <td className="full"><b>{p}</b></td>
                    <td data-label="Leave Najaf before a flight (min)"><input className="box num" type="number" inputMode="numeric" value={s.pickupLead[p] ?? 0} onChange={(e) => setS({ ...s, pickupLead: { ...s.pickupLead, [p]: Number(e.target.value) || 0 } })} aria-label={`${p}: leave Najaf before a flight, minutes`} /></td>
                    <td data-label="Meet after landing (min)"><input className="box num" type="number" inputMode="numeric" value={s.arrivalMeet[p] ?? 0} onChange={(e) => setS({ ...s, arrivalMeet: { ...s.arrivalMeet, [p]: Number(e.target.value) || 0 } })} aria-label={`${p}: meet after landing, minutes`} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="savebar">
            <button className="btn primary" disabled={!dirty || saving} onClick={save}>{saving ? 'Saving…' : 'Save settings'}</button>
            {dirty && <button className="btn quiet" onClick={() => setS(board.settings)}>Undo changes</button>}
            {dirty && <span className="hint">Not saved yet</span>}
          </div>
        </section>
        <section className="panel panel-pad" aria-labelledby="set-log">
          <h3 className="title" id="set-log">Sync log</h3>
          <p className="lede">
            Every minute the app reads NKERP (arrivals, departures, Karbala transfers and zaereen lists) and NJF - 26 in MEMS - DB (Atraf dates,
            times and pax), checks live flight times, and updates the Sheet. Changes typed into the Sheet's pale yellow columns come back here.
          </p>
          <div className="log" tabIndex={0} role="log" aria-label="Sync log">
            {board.log.map((e, i) => {
              const at = new Date(e.at + 3 * 3600_000).toISOString();
              return <div key={i} className={e.level}><time dateTime={new Date(e.at).toISOString()}>{at.slice(8, 10)}/{at.slice(5, 7)} {at.slice(11, 16)}</time><span>{e.text}</span></div>;
            })}
            {!board.log.length && <div><span className="muted">Nothing logged yet.</span></div>}
          </div>
        </section>
      </div>
    </>
  );
}
