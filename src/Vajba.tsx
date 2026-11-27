import { useState } from 'react';
import type { StockItem } from '../shared/types.ts';
import { api, type Board } from './api.ts';
import type { Derived, Run } from './App.tsx';
import { dayParts } from './util.ts';

export function VajbaTab({ board, derived, run }: { board: Board; derived: Derived; run: Run }) {
  const days = [...new Set([...Object.keys(derived.vajbaByDate), ...Object.keys(board.vajbaByDate)])].filter((d) => d >= board.today).sort().slice(0, 10);
  const perDay = days.map((d) => ({ d, n: derived.vajbaByDate[d] ?? board.vajbaByDate[d] ?? 0 }));
  const max = Math.max(1, ...perDay.map((x) => x.n));
  const save = (item: Partial<StockItem> & { remove?: boolean }, done?: string) => run(api.stock(item), done);

  return (
    <>
      <div className="page-head">
        <div>
          <h2>Vajba</h2>
          <p>One packet per seated zair{board.settings.staffPerVehicle ? ` plus ${board.settings.staffPerVehicle} staff per vehicle` : ''}. Private and not-going zaereen are left out.</p>
        </div>
      </div>
      <div className="cols wide-right">
        <section className="panel panel-pad" aria-labelledby="vajba-days">
          <h3 className="title" id="vajba-days" style={{ marginBottom: 14 }}>Packets needed per day</h3>
          {!perDay.length && <p className="muted">No movements with vajba in the coming days yet.</p>}
          <div className="bars">
            {perDay.map(({ d, n }) => {
              const p = dayParts(d, board.today);
              return (
                <div key={d} className={`dayrow ${d === board.today ? 'today' : ''}`}>
                  <span>{p.name} {p.date}</span>
                  <span className="track" aria-hidden="true"><span className="fill" style={{ width: `${(n / max) * 100}%` }} /></span>
                  <b>{n}</b>
                </div>
              );
            })}
          </div>
        </section>

        <section className="panel panel-pad" aria-labelledby="vajba-stock">
          <h3 className="title" id="vajba-stock">Vajba stock</h3>
          <p className="lede">
            Count the stock, enter it with the date, and add what arrives. Used stock follows the packets handed out on vehicles since that date.
            Edit the pale yellow cells here or in the Sheet's Vajba stock tab.
          </p>
          <div className="scroll-x">
            <table className="grid stock reflow">
              <thead><tr><th>Item</th><th>Per packet</th><th>Counted</th><th>On</th><th>Received</th><th className="n">Used</th><th className="n">Left</th><th className="n">Needed</th><th className="n">To order</th><th><span className="sr">Remove</span></th></tr></thead>
              <tbody>
                {board.stock.map((s) => {
                  const used = board.usedSince[s.id] ?? 0;
                  const left = s.counted + s.received - used;
                  const need = board.neededFor[s.id] ?? 0;
                  const order = Math.max(0, need - left);
                  return (
                    <tr key={s.id}>
                      <td className="full" data-label="Item"><Cell value={s.name} wide label={`Name of ${s.name}`} onSave={(v) => save({ id: s.id, name: String(v) })} /><small>{s.unit}</small></td>
                      <td data-label="Per packet"><Cell value={s.perPacket} num label={`${s.name} per packet`} onSave={(v) => save({ id: s.id, perPacket: Number(v) })} /></td>
                      <td data-label="Counted"><Cell value={s.counted} num label={`${s.name} counted`} onSave={(v) => save({ id: s.id, counted: Number(v) })} /></td>
                      <td data-label="Counted on"><Cell value={s.countedOn} date label={`${s.name} counted on`} onSave={(v) => save({ id: s.id, countedOn: String(v) })} /></td>
                      <td data-label="Received"><Receive item={s} onAdd={(q) => save({ id: s.id, received: s.received + q }, `${q} ${s.unit} of ${s.name} added`)} /></td>
                      <td className="n" data-label="Used">{used}</td>
                      <td className={`n ${left < 0 ? 'neg' : ''}`} data-label="Left">{left}</td>
                      <td className="n" title={`Next ${s.reorderDays} days`} data-label={`Needed, next ${s.reorderDays} days`}>{need}</td>
                      <td className={`n ${order ? 'order' : ''}`} data-label="To order">{order || <span className="muted" aria-label="nothing">0</span>}</td>
                      <td className="full"><button className="btn small quiet" onClick={() => save({ id: s.id, remove: true }, `${s.name} removed`)} aria-label={`Remove ${s.name}`}>Remove</button></td>
                    </tr>
                  );
                })}
                {!board.stock.length && <tr><td colSpan={10} className="muted">No items yet. Add what goes into a packet below.</td></tr>}
              </tbody>
            </table>
          </div>
          <AddItem today={board.today} onAdd={(i) => save(i, `${i.name} added`)} />
        </section>
      </div>
    </>
  );
}

function Cell({ value, onSave, num, date, wide, label }: { value: string | number; onSave: (v: string | number) => void; num?: boolean; date?: boolean; wide?: boolean; label: string }) {
  const [v, setV] = useState(String(value));
  const [seen, setSeen] = useState(value);
  if (seen !== value) { setSeen(value); setV(String(value)); }   // the Sheet or another device changed it
  return (
    <input className={`cell ${wide ? 'wide' : date ? 'mid' : 'num'}`} type={num ? 'number' : date ? 'date' : 'text'} inputMode={num ? 'decimal' : undefined} value={v} aria-label={label}
      onChange={(e) => setV(e.target.value)} onBlur={() => v !== String(value) && onSave(num ? Number(v) || 0 : v)}
      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
  );
}

function Receive({ item, onAdd }: { item: StockItem; onAdd: (q: number) => void }) {
  const [q, setQ] = useState('');
  const add = () => { if (Number(q) > 0) { onAdd(Number(q)); setQ(''); } };
  return (
    <span className="receive">
      <b>{item.received}</b>
      <input className="box num" style={{ width: 68 }} type="number" inputMode="decimal" min={0} placeholder="Add" value={q} onChange={(e) => setQ(e.target.value)} aria-label={`Add received ${item.name}`}
        onKeyDown={(e) => e.key === 'Enter' && add()} />
      {Number(q) > 0 && <button className="btn small" onClick={add}>Add</button>}
    </span>
  );
}

function AddItem({ today, onAdd }: { today: string; onAdd: (i: Omit<StockItem, 'id'> & { id: string }) => void }) {
  const [name, setName] = useState('');
  const [unit, setUnit] = useState('pcs');
  const add = () => { if (!name.trim()) return; onAdd({ id: '', name: name.trim(), unit, perPacket: 1, counted: 0, countedOn: today, received: 0, reorderDays: 3 }); setName(''); };
  return (
    <form className="row-actions" style={{ marginTop: 16 }} onSubmit={(e) => { e.preventDefault(); add(); }}>
      <input className="box wide" placeholder="New item, e.g. Khajur" value={name} onChange={(e) => setName(e.target.value)} aria-label="New item name" />
      <input className="box" style={{ width: 84 }} placeholder="Unit" value={unit} onChange={(e) => setUnit(e.target.value)} aria-label="Unit of the new item" />
      <button className="btn" type="submit" disabled={!name.trim()}>Add item</button>
    </form>
  );
}
