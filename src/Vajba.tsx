import { useState } from 'react';
import { placeName } from '../shared/messages.ts';
import { KINDS, KIND_LABEL, type Kind, type Me, type StockItem, type VajbaPacket, type Wave } from '../shared/types.ts';
import { byPacket, itemsFor } from '../shared/vajba.ts';
import { api, type Board } from './api.ts';
import type { Derived, EditFn, Run, Say } from './App.tsx';
import { PacketPick, Stepper } from './Board.tsx';
import { Files } from './Files.tsx';
import { nameOf, useT } from './i18n.ts';
import { Icon, kindIcon } from './icons.tsx';
import { cx, dayParts } from './util.ts';

export function VajbaTab({ board, derived, run, edit, me, say }: { board: Board; derived: Derived; run: Run; edit: EditFn; me: Me; say: Say }) {
  const { t, lang } = useT();
  const days = [...new Set([...Object.keys(derived.vajbaByDate), ...Object.keys(board.vajbaByDate)])].filter((d) => d >= board.today).sort().slice(0, 10);
  const perDay = days.map((d) => ({ d, n: derived.vajbaByDate[d] ?? board.vajbaByDate[d] ?? 0 }));
  const max = Math.max(1, ...perDay.map((x) => x.n));
  const save = (item: Partial<StockItem> & { remove?: boolean }, done?: string) => run(api.stock(item), done);
  const [day, setDay] = useState(board.today);
  const onlyVajba = me.role === 'vajba';

  const download = () => {
    const kinds = board.settings.vajbaPackets;
    const head = ['Date', 'Time', 'Movement', 'Place', 'Pax', 'Packet', 'Packets', ...board.stock.map((x) => `${x.name} (${x.unit})`)];
    const rows = derived.waves.filter((w) => days.includes(w.date) && w.vajba > 0).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)).map((w) => {
      const items = itemsFor(w.vajbaPacket, w.vajba, kinds, board.stock);
      return [w.date, w.time, KIND_LABEL[w.kind], w.place, w.pax, kinds.find((k) => k.id === w.vajbaPacket)?.name ?? w.vajbaPacket, w.vajba, ...board.stock.map((x) => items[x.id] ?? '')];
    });
    const cell = (v: unknown) => { const x = String(v ?? ''); return /[",\n]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x; };
    const csv = '\ufeff' + [head, ...rows].map((r) => r.map(cell).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: `najaf-vajba-${days[0] ?? board.today}-to-${days[days.length - 1] ?? board.today}.csv` });
    document.body.appendChild(a); a.click(); a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h2>{t.vTitle}</h2>
          <p>{t.vHelp(board.settings.staffPerVehicle)}{onlyVajba && <> <b>{t.vOnlyNote}</b></>}</p>
        </div>
        <span className="spacer" />
        <button className="btn" onClick={download} disabled={!days.length} title={t.vExcelHelp}><Icon name="download" size={17} />{t.excel}</button>
      </div>
      <div className="cols wide-right">
        <section className="panel panel-pad" aria-labelledby="vajba-days">
          <h3 className="title" id="vajba-days" style={{ marginBottom: 14 }}>{t.vPerDay}</h3>
          {!perDay.length && <p className="muted">{t.vNone}</p>}
          <div className="bars">
            {perDay.map(({ d, n }) => {
              const p = dayParts(d, board.today, lang);
              return (
                <button key={d} className={cx('dayrow', d === board.today && 'today')} aria-pressed={d === day} onClick={() => setDay(d)}>
                  <span>{p.name} {p.date}</span>
                  <span className="track" aria-hidden="true"><span className="fill" style={{ width: `${(n / max) * 100}%` }} /></span>
                  <b>{n}</b>
                </button>
              );
            })}
          </div>
        </section>

        <section className="panel panel-pad" aria-labelledby="vajba-stock">
          <h3 className="title" id="vajba-stock">{t.vStock}</h3>
          <p className="lede">
            {t.vStockHelp}
          </p>
          <div className="scroll-x">
            <table className="grid stock reflow">
              <thead><tr>{t.vHead.map((h, i) => <th key={h} className={i >= 5 ? 'n' : undefined}>{h}</th>)}<th><span className="sr">{t.remove}</span></th></tr></thead>
              <tbody>
                {board.stock.map((s) => {
                  const used = board.usedSince[s.id] ?? 0;
                  const left = s.counted + s.received - used;
                  const need = board.neededFor[s.id] ?? 0;
                  const order = Math.max(0, need - left);
                  return (
                    <tr key={s.id}>
                      <td className="full" data-label={t.vHead[0]}><Cell value={s.name} wide label={`Name of ${s.name}`} onSave={(v) => save({ id: s.id, name: String(v) })} /><small>{s.unit}</small></td>
                      <td data-label={t.vHead[1]}><Cell value={s.perPacket} num label={`${s.name} per packet`} onSave={(v) => save({ id: s.id, perPacket: Number(v) })} /></td>
                      <td data-label={t.vHead[2]}><Cell value={s.counted} num label={`${s.name} counted`} onSave={(v) => save({ id: s.id, counted: Number(v) })} /></td>
                      <td data-label={t.vHead[3]}><Cell value={s.countedOn} date label={`${s.name} counted on`} onSave={(v) => save({ id: s.id, countedOn: String(v) })} /></td>
                      <td data-label={t.vHead[4]}><Receive item={s} onAdd={(q) => save({ id: s.id, received: s.received + q }, `${s.name} +${q} ${s.unit}`)} /></td>
                      <td className="n" data-label={t.vHead[5]}>{used}</td>
                      <td className={`n ${left < 0 ? 'neg' : ''}`} data-label={t.vHead[6]}>{left}</td>
                      <td className="n" title={t.nextDays(s.reorderDays)} data-label={`${t.vHead[7]}, ${t.nextDays(s.reorderDays)}`}>{need}</td>
                      <td className={`n ${order ? 'order' : ''}`} data-label={t.vHead[8]}>{order || <span className="muted" aria-label="nothing">0</span>}</td>
                      <td className="full">{!onlyVajba && <button className="btn small quiet" onClick={() => save({ id: s.id, remove: true }, t.removed)} aria-label={`${t.remove} ${s.name}`}>{t.remove}</button>}</td>
                    </tr>
                  );
                })}
                {!board.stock.length && <tr><td colSpan={10} className="muted">{t.vNoItems}</td></tr>}
              </tbody>
            </table>
          </div>
          <AddItem today={board.today} onAdd={(i) => save(i, `${i.name} +`)} />
        </section>
      </div>
      <Pickups waves={derived.waves.filter((w) => w.date === day)} board={board} day={day} edit={edit} />
      <div className="cols" style={{ marginTop: 20 }}>
        <Kinds board={board} run={run} />
        <Files board={board} section="vajba" run={run} say={say} me={me} />
      </div>
    </>
  );
}

/** The kinds of packet and what goes into each; which kind each movement gives unless a pick-up says otherwise. */
function Kinds({ board, run }: { board: Board; run: Run }) {
  const { t, lang } = useT();
  const s = board.settings;
  const [packets, setPackets] = useState<VajbaPacket[]>(s.vajbaPackets);
  const [byKind, setByKind] = useState<Partial<Record<Kind, string>>>(s.vajbaPacketByKind);
  const [base, setBase] = useState(JSON.stringify([s.vajbaPackets, s.vajbaPacketByKind]));
  const now = JSON.stringify([s.vajbaPackets, s.vajbaPacketByKind]);
  // another desk (or the Sheet) changed them: take theirs when nothing here is unsaved
  if (now !== base) {
    if (JSON.stringify([packets, byKind]) === base) { setPackets(s.vajbaPackets); setByKind(s.vajbaPacketByKind); }
    setBase(now);
  }
  const dirty = JSON.stringify([packets, byKind]) !== now;
  const put = (i: number, p: Partial<VajbaPacket>) => setPackets((xs) => xs.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const tick = (i: number, id: string, on: boolean) => setPackets((xs) => xs.map((x, j) => (j === i ? { ...x, items: on ? [...x.items, id] : x.items.filter((y) => y !== id) } : x)));
  const save = () => run(api.vajbaPackets({ packets, byKind }), t.vKindsSaved);
  const shown = packets.filter((p) => p.name.trim());
  return (
    <section className="panel panel-pad" aria-labelledby="vajba-kinds">
      <h3 className="title" id="vajba-kinds">{t.vKinds}</h3>
      <p className="lede">{t.vKindsHelp}</p>
      <div className="kinds">
        {packets.map((p, i) => (
          <fieldset key={p.id} className="kind-row">
            <legend className="sr">{p.name || t.vKindName}</legend>
            <div className="kind-names">
              <input className="box wide" value={p.name} onChange={(e) => put(i, { name: e.target.value })} aria-label={t.vKindName} placeholder={t.vKindName} maxLength={40} />
              <input className="box wide" dir="rtl" value={p.ar ?? ''} onChange={(e) => put(i, { ar: e.target.value })} aria-label={t.vKindAr} placeholder={t.vKindAr} maxLength={40} />
              {packets.length > 1 && <button type="button" className="btn small quiet icon-btn" onClick={() => setPackets((xs) => xs.filter((_, j) => j !== i))} aria-label={`${t.remove} ${p.name}`} title={t.remove}><Icon name="trash" size={16} /></button>}
            </div>
            <div className="chips">
              <label className="chip strong"><input type="checkbox" checked={Boolean(p.all)} onChange={(e) => put(i, { all: e.target.checked || undefined })} />{t.vAllItems}</label>
              {board.stock.map((x) => (
                <label key={x.id} className={cx('chip', p.all && 'dim')}><input type="checkbox" disabled={p.all} checked={Boolean(p.all) || p.items.includes(x.id)} onChange={(e) => tick(i, x.id, e.target.checked)} />{x.name}</label>
              ))}
            </div>
          </fieldset>
        ))}
      </div>
      <button type="button" className="btn small" style={{ marginTop: 10 }} onClick={() => setPackets((xs) => [...xs, { id: `p${Date.now().toString(36)}`, name: '', items: [] }])}><Icon name="plus" size={15} />{t.vAddKind}</button>
      <h4 className="subtitle" style={{ marginTop: 18 }}>{t.vDefaultFor}</h4>
      <p className="muted small" style={{ marginBottom: 8 }}>{t.vDefaultHelp}</p>
      <div className="kind-defaults">
        {KINDS.map((k) => (
          <label key={k} className={`field small k-${k}`}><span><Icon name={kindIcon(k)} size={15} /> {t.kind[k]}</span>
            <select className="select" value={byKind[k] && shown.some((p) => p.id === byKind[k]) ? byKind[k] : ''} onChange={(e) => setByKind({ ...byKind, [k]: e.target.value || undefined })}>
              <option value="">{nameOf(shown[0], lang) || '—'}</option>
              {shown.slice(1).map((p) => <option key={p.id} value={p.id}>{nameOf(p, lang)}</option>)}
            </select>
          </label>
        ))}
      </div>
      <div className={cx('savebar', dirty && 'dirty')}>
        <button className="btn primary" disabled={!dirty || !shown.length} onClick={save}>{t.vSaveKinds}</button>
        {dirty && <button className="btn quiet" onClick={() => { setPackets(s.vajbaPackets); setByKind(s.vajbaPacketByKind); }}>{t.sUndo}</button>}
        {dirty && <span className="hint">{t.sDirty}</span>}
      </div>
    </section>
  );
}

/** One day's pick-ups and their vajba packets: switch vajba off on a pick-up, or set its packets. */
function Pickups({ waves, board, day, edit }: { waves: Wave[]; board: Board; day: string; edit: EditFn }) {
  const { t, lang } = useT();
  const s = board.settings;
  const p = dayParts(day, board.today, lang);
  const total = waves.reduce((a, w) => a + w.vajba, 0);
  const kinds = Object.entries(byPacket(waves));
  const items: Record<string, number> = {};
  for (const w of waves) for (const [id, n] of Object.entries(itemsFor(w.vajbaPacket, w.vajba, s.vajbaPackets, board.stock))) items[id] = (items[id] || 0) + n;
  return (
    <section className="panel panel-pad" style={{ marginTop: 20 }} aria-labelledby="vajba-pickups">
      <h3 className="title" id="vajba-pickups">{t.vPickups} · {p.name} {p.date} <span className="muted">({total})</span></h3>
      <p className="lede">{t.vPickupsHelp2}</p>
      {total > 0 && (
        <div className="day-items">
          {kinds.length > 1 && <p className="small">{t.vByKind(kinds.map(([id, n]) => `${nameOf(s.vajbaPackets.find((x) => x.id === id), lang) || id} ${n}`).join(' · '))}</p>}
          <p className="small"><b>{t.vDayItems}:</b>{' '}
            {board.stock.filter((x) => items[x.id]).map((x, i) => <span key={x.id} className="nowrap">{i ? ' · ' : ''}{x.name} <b>{items[x.id]}</b> <span className="muted">{x.unit}</span></span>)}
          </p>
        </div>
      )}
      {!waves.length && <p className="muted">{t.dayNone}</p>}
      <div className="vpicks">
        {[...waves].sort((a, b) => a.time.localeCompare(b.time)).map((w) => {
          const we = board.edits.waves[w.key] ?? {};
          const counted = w.vehicles.reduce((a, x) => a + x.vajba, 0);
          return (
            <div key={w.key} className={cx('vpick', `k-${w.kind}`, !w.vajbaOn && 'off')}>
              <span className="clock" dir="ltr">{w.time}</span>
              <span className="vp-what"><Icon name={kindIcon(w.kind)} size={16} /><b>{t.kind[w.kind]}</b> {t.where[w.kind](placeName(w.place, lang))}<small>{w.pax} {t.pax}</small></span>
              <label className="switch">
                <input type="checkbox" checked={w.vajbaOn} onChange={(e) => edit('wave', w.key, { vajba: e.target.checked === s.vajbaKinds.includes(w.kind) ? null : e.target.checked })} />
                <span className="switch-ui" aria-hidden="true" /><span className="sr">{t.vajbaOn}</span>
              </label>
              {w.vajbaOn ? (
                <span className="vajba-n">
                  <PacketPick w={w} board={board} edit={edit} label={`${t.vPacket} ${w.time}`} />
                  <Stepper value={w.vajba} max={999} onChange={(n) => edit('wave', w.key, { vajbaCount: n })} label={`${t.vajbaCount} ${w.time}`} />
                  {we.vajbaCount != null
                    ? <button className="btn small quiet" onClick={() => edit('wave', w.key, { vajbaCount: null })}>{t.vajbaReset} ({counted})</button>
                    : <small className="muted">{t.vajbaAuto}</small>}
                </span>
              ) : <span className="muted small"><s>{t.vajba}</s></span>}
            </div>
          );
        })}
      </div>
    </section>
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
  const { t } = useT();
  const [q, setQ] = useState('');
  const add = () => { if (Number(q) > 0) { onAdd(Number(q)); setQ(''); } };
  return (
    <span className="receive">
      <b>{item.received}</b>
      <input className="box num" style={{ width: 68 }} type="number" inputMode="decimal" min={0} placeholder={t.add} value={q} onChange={(e) => setQ(e.target.value)} aria-label={`${t.add} ${item.name}`}
        onKeyDown={(e) => e.key === 'Enter' && add()} />
      {Number(q) > 0 && <button className="btn small" onClick={add}>{t.add}</button>}
    </span>
  );
}

function AddItem({ today, onAdd }: { today: string; onAdd: (i: Omit<StockItem, 'id'> & { id: string }) => void }) {
  const { t } = useT();
  const [name, setName] = useState('');
  const [unit, setUnit] = useState('pcs');
  const add = () => { if (!name.trim()) return; onAdd({ id: '', name: name.trim(), unit, perPacket: 1, counted: 0, countedOn: today, received: 0, reorderDays: 3 }); setName(''); };
  return (
    <form className="row-actions" style={{ marginTop: 16 }} onSubmit={(e) => { e.preventDefault(); add(); }}>
      <input className="box wide" placeholder={t.newItem} value={name} onChange={(e) => setName(e.target.value)} aria-label={t.newItem} />
      <input className="box" style={{ width: 84 }} placeholder={t.unit} value={unit} onChange={(e) => setUnit(e.target.value)} aria-label={t.unit} />
      <button className="btn" type="submit" disabled={!name.trim()}>{t.addItem}</button>
    </form>
  );
}
