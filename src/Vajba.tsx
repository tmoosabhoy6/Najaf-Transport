import { useState } from 'react';
import type { StockItem } from '../shared/types.ts';
import { api, type Board } from './api.ts';
import type { Derived } from './App.tsx';
import { dayParts } from './util.ts';

export function VajbaTab({ board, derived, run }: { board: Board; derived: Derived; run: (p: Promise<Board>, done?: string) => Promise<boolean> }) {
  const days = [...new Set([...Object.keys(derived.vajbaByDate), ...Object.keys(board.vajbaByDate)])].filter((d) => d >= board.today).sort().slice(0, 10);
  const perDay = days.map((d) => ({ d, n: derived.vajbaByDate[d] ?? board.vajbaByDate[d] ?? 0 }));
  const max = Math.max(1, ...perDay.map((x) => x.n));
  const save = (item: Partial<StockItem> & { remove?: boolean }, done?: string) => run(api.stock(item), done);

  return (
    <div className="cols" style={{ gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1.6fr)' }}>
      <section className="panel">
        <h3>Packets needed per day</h3>
        <p style={{ margin: '-6px 0 14px', color: 'var(--ink-3)', fontSize: 14 }}>One packet per seated zair{board.settings.staffPerVehicle ? ` plus ${board.settings.staffPerVehicle} staff per vehicle` : ''}. Private and not-going zaereen are left out.</p>
        <div className="bars">
          {perDay.map(({ d, n }) => {
            const p = dayParts(d, board.today);
            return (
              <div key={d} className="bar">
                <span>{p.name} {p.date}</span>
                <span className="track"><span className="fill" style={{ width: `${(n / max) * 100}%`, display: 'block' }} /></span>
                <span className="num">{n}</span>
              </div>
            );
          })}
        </div>
      </section>

      <section className="panel">
        <h3>Vajba stock</h3>
        <p style={{ margin: '-6px 0 12px', color: 'var(--ink-3)', fontSize: 14 }}>
          Count the stock, enter it with the date, and add what arrives. Used stock follows the packets handed out on vehicles since that date.
          Edit here or in the Sheet's Vajba stock tab.
        </p>
        <div className="scroll-x">
          <table className="grid stock">
            <thead><tr><th>Item</th><th>Per packet</th><th>Counted</th><th>On</th><th>Received</th><th>Used</th><th>Left</th><th>Needed</th><th>To order</th><th /></tr></thead>
            <tbody>
              {board.stock.map((s) => {
                const used = board.usedSince[s.id] ?? 0;
                const left = s.counted + s.received - used;
                const need = board.neededFor[s.id] ?? 0;
                const order = Math.max(0, need - left);
                return (
                  <tr key={s.id}>
                    <td><Cell value={s.name} wide onSave={(v) => save({ id: s.id, name: String(v) })} /><div style={{ fontSize: 12, color: 'var(--ink-3)' }}>{s.unit}</div></td>
                    <td><Cell value={s.perPacket} num onSave={(v) => save({ id: s.id, perPacket: Number(v) })} /></td>
                    <td><Cell value={s.counted} num onSave={(v) => save({ id: s.id, counted: Number(v) })} /></td>
                    <td><Cell value={s.countedOn} date onSave={(v) => save({ id: s.id, countedOn: String(v) })} /></td>
                    <td><Receive item={s} onAdd={(q) => save({ id: s.id, received: s.received + q }, `${q} ${s.unit} of ${s.name} added`)} /></td>
                    <td className="n">{used}</td>
                    <td className="n" style={{ color: left < 0 ? 'var(--alert)' : undefined }}>{left}</td>
                    <td className="n" title={`Next ${s.reorderDays} days`}>{need}</td>
                    <td className={`n ${order ? 'order' : ''}`}>{order || '–'}</td>
                    <td><button className="btn quiet" onClick={() => save({ id: s.id, remove: true }, `${s.name} removed`)} aria-label={`Remove ${s.name}`}>Remove</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <AddItem today={board.today} onAdd={(i) => save(i, `${i.name} added`)} />
      </section>
    </div>
  );
}

function Cell({ value, onSave, num, date, wide }: { value: string | number; onSave: (v: string | number) => void; num?: boolean; date?: boolean; wide?: boolean }) {
  const [v, setV] = useState(String(value));
  return (
    <input className={`cell-input ${wide ? 'wide' : ''}`} type={num ? 'number' : date ? 'date' : 'text'} value={v}
      onChange={(e) => setV(e.target.value)} onBlur={() => v !== String(value) && onSave(num ? Number(v) || 0 : v)}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
  );
}

function Receive({ item, onAdd }: { item: StockItem; onAdd: (q: number) => void }) {
  const [q, setQ] = useState('');
  return (
    <span style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}>
      <span className="num" style={{ fontSize: 18, fontWeight: 700, minWidth: 34, textAlign: 'right' }}>{item.received}</span>
      <input className="cell-input" style={{ width: 64 }} type="number" placeholder="+" value={q} onChange={(e) => setQ(e.target.value)} aria-label={`Add received ${item.name}`}
        onKeyDown={(e) => { if (e.key === 'Enter' && Number(q)) { onAdd(Number(q)); setQ(''); } }} />
      {Number(q) > 0 && <button className="btn quiet" onClick={() => { onAdd(Number(q)); setQ(''); }}>Add</button>}
    </span>
  );
}

function AddItem({ today, onAdd }: { today: string; onAdd: (i: Omit<StockItem, 'id'> & { id: string }) => void }) {
  const [name, setName] = useState('');
  const [unit, setUnit] = useState('pcs');
  return (
    <div className="row-actions" style={{ marginTop: 14, alignItems: 'center' }}>
      <input className="cell-input wide" placeholder="New item, e.g. Khajur" value={name} onChange={(e) => setName(e.target.value)} />
      <input className="cell-input" placeholder="Unit" value={unit} onChange={(e) => setUnit(e.target.value)} />
      <button className="btn" disabled={!name.trim()} onClick={() => { onAdd({ id: '', name: name.trim(), unit, perPacket: 1, counted: 0, countedOn: today, received: 0, reorderDays: 3 }); setName(''); }}>Add item</button>
    </div>
  );
}
