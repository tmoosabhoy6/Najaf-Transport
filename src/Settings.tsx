import { useEffect, useState } from 'react';
import { fleetTypes } from '../shared/plan.ts';
import { ACCOUNT_COLUMNS, KINDS, ROLES, VEHICLE_ICONS, type Contact, type Driver, type FleetSpec, type Hotel, type Me, type Role, type Settings } from '../shared/types.ts';
import { api, type Board, type UsersReply } from './api.ts';
import type { Run, Say } from './App.tsx';
import { nameOf, useT } from './i18n.ts';
import { Icon, vehicleIcon, type IconName } from './icons.tsx';
import { ago, cx } from './util.ts';

type Section = 'general' | 'fleet' | 'routes' | 'columns' | 'hotels' | 'drivers' | 'contacts' | 'planner' | 'users' | 'log';
const SECTIONS: { key: Section; icon: IconName }[] = [
  { key: 'general', icon: 'whatsapp' }, { key: 'fleet', icon: 'bus' }, { key: 'routes', icon: 'route' }, { key: 'columns', icon: 'sheet' }, { key: 'hotels', icon: 'hotel' },
  { key: 'drivers', icon: 'driver' }, { key: 'contacts', icon: 'zaereen' }, { key: 'planner', icon: 'settings' }, { key: 'users', icon: 'lock' }, { key: 'log', icon: 'history' },
];
const uid = (p: string) => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

export function SettingsTab({ board, run, say, me }: { board: Board; run: Run; say: Say; me: Me }) {
  const { t, lang } = useT();
  const [s, setS] = useState<Settings>(board.settings);
  const [sec, setSec] = useState<Section>('general');
  const [saving, setSaving] = useState(false);
  const [base, setBase] = useState(board.settings);
  // the server changed Settings (another desk): take it when nothing here is unsaved
  if (JSON.stringify(base) !== JSON.stringify(board.settings)) {
    if (JSON.stringify(s) === JSON.stringify(base)) setS(board.settings);
    setBase(board.settings);
  }
  const dirty = JSON.stringify(s) !== JSON.stringify(board.settings);
  const save = async () => { setSaving(true); await run(api.settings(s), t.sSaved); setSaving(false); };
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setS((x) => ({ ...x, [k]: v }));
  const editsSettings = sec !== 'users' && sec !== 'log';

  return (
    <>
      <div className="page-head">
        <div>
          <h2>{t.sTitle}</h2>
          <p>{t.sHelp}</p>
        </div>
      </div>
      <div className="settings">
        <nav className="set-nav" aria-label={t.sTitle}>
          {SECTIONS.filter((x) => x.key !== 'users' || me.admin).map((x) => (
            <button key={x.key} aria-current={sec === x.key ? 'true' : undefined} onClick={() => setSec(x.key)}>
              <Icon name={x.icon} size={17} />{t.sNav[x.key]}
              {x.key === 'hotels' && <small>{s.hotels.length}</small>}
              {x.key === 'drivers' && <small>{s.drivers.length}</small>}
              {x.key === 'contacts' && <small>{s.contacts.length}</small>}
              {x.key === 'fleet' && <small>{Object.keys(s.fleet).length}</small>}
              {x.key === 'routes' && <small>{s.routes.length}</small>}
              {x.key === 'columns' && <small>{ACCOUNT_COLUMNS.length - s.columns.hidden.length + s.columns.custom.length}</small>}
            </button>
          ))}
        </nav>
        <section className="panel panel-pad set-body">
          {sec === 'general' && (
            <>
              <h3 className="title">{t.sNav.general}</h3>
              <div className="form" style={{ marginTop: 14 }}>
                <div className="field">{t.waLangDefault}
                  <div className="seg two" role="group" aria-label={t.waLangDefault}>
                    <button type="button" aria-pressed={s.whatsapp.lang === 'en'} onClick={() => set('whatsapp', { ...s.whatsapp, lang: 'en' })}>{t.english}</button>
                    <button type="button" aria-pressed={s.whatsapp.lang === 'ar'} onClick={() => set('whatsapp', { ...s.whatsapp, lang: 'ar' })}>{t.arabic}</button>
                  </div>
                </div>
              </div>
            </>
          )}

          {sec === 'fleet' && <Fleet s={s} setS={setS} />}
          {sec === 'routes' && <><Routes s={s} setS={setS} /><DukhuliyaRates s={s} setS={setS} /></>}
          {sec === 'columns' && <Columns s={s} setS={setS} />}
          {sec === 'hotels' && <ListEditor<Hotel> title={t.sNav.hotels} help={t.hotelsHelp} rows={s.hotels} onChange={(v) => set('hotels', v)} prefix="H"
            cols={[{ k: 'name', w: 2 }, { k: 'ar', w: 2, rtl: true }, { k: 'area', w: 1.4 }, { k: 'phone', w: 1.3, ltr: true }, { k: 'map', w: 1.6, ltr: true }]} />}
          {sec === 'drivers' && <ListEditor<Driver> title={t.sNav.drivers} help={t.driversHelp} rows={s.drivers} onChange={(v) => set('drivers', v)} prefix="D"
            cols={[{ k: 'name', w: 2 }, { k: 'ar', w: 2, rtl: true }, { k: 'phone', w: 1.4, ltr: true }, { k: 'car', w: 1.6 }]} />}
          {sec === 'contacts' && <ListEditor<Contact> title={t.sNav.contacts} help={t.contactsHelp} rows={s.contacts} onChange={(v) => set('contacts', v)} prefix="P"
            cols={[{ k: 'name', w: 2 }, { k: 'role', w: 1.6 }, { k: 'phone', w: 1.4, ltr: true }]} />}

          {sec === 'planner' && (
            <>
              <h3 className="title">{t.sNav.planner}</h3>
              <p className="lede">{t.plannerHelp}</p>
              <div className="form">
                <label className="field">{t.waveMinutes}<input type="number" inputMode="numeric" min={0} value={s.waveMinutes} onChange={(e) => set('waveMinutes', Number(e.target.value) || 0)} /></label>
                <label className="field">{t.staffPer}<input type="number" inputMode="numeric" min={0} value={s.staffPerVehicle} onChange={(e) => set('staffPerVehicle', Number(e.target.value) || 0)} /></label>
                <label className="field">{t.daysAhead}<input type="number" inputMode="numeric" min={2} max={30} value={s.daysAhead} onChange={(e) => set('daysAhead', Math.min(30, Math.max(2, Number(e.target.value) || 10)))} /></label>
                <label className="check"><input type="checkbox" checked={s.infantsTakeSeat} onChange={(e) => set('infantsTakeSeat', e.target.checked)} />{t.infants}</label>
                <div className="field full">{t.vajbaKinds}
                  <div className="chips">
                    {KINDS.map((k) => (
                      <label key={k} className={cx('chip', `k-${k}`)}><input type="checkbox" checked={s.vajbaKinds.includes(k)}
                        onChange={(e) => set('vajbaKinds', e.target.checked ? [...s.vajbaKinds, k] : s.vajbaKinds.filter((x) => x !== k))} />{t.kind[k]}</label>
                    ))}
                  </div>
                </div>
              </div>
              <h3 className="title" style={{ marginTop: 26 }}>{t.transferTitle}</h3>
              <p className="lede">{t.transferHelp}</p>
              <div className="form">
                <label className="field">{t.toNajafAt}<input type="time" value={s.transferTimes.fromKarbala ?? ''} onChange={(e) => set('transferTimes', { ...s.transferTimes, fromKarbala: e.target.value })} /></label>
                <label className="field">{t.toKarbalaAt}<input type="time" value={s.transferTimes.toKarbala ?? ''} onChange={(e) => set('transferTimes', { ...s.transferTimes, toKarbala: e.target.value })} /></label>
              </div>
              <h3 className="title" id="set-timing" style={{ marginTop: 26, marginBottom: 6 }}>{t.timing}</h3>
              <div className="scroll-x">
                <table className="grid reflow" aria-labelledby="set-timing">
                  <thead><tr><th>{t.place}</th><th>{t.leadCol}</th><th>{t.meetCol}</th></tr></thead>
                  <tbody>
                    {Object.keys({ ...s.pickupLead, ...s.arrivalMeet }).map((p) => (
                      <tr key={p}>
                        <td className="full"><b>{p}</b></td>
                        <td data-label={t.leadCol}><input className="box num" type="number" inputMode="numeric" value={s.pickupLead[p] ?? 0} onChange={(e) => set('pickupLead', { ...s.pickupLead, [p]: Number(e.target.value) || 0 })} aria-label={`${p}: ${t.leadCol}`} /></td>
                        <td data-label={t.meetCol}><input className="box num" type="number" inputMode="numeric" value={s.arrivalMeet[p] ?? 0} onChange={(e) => set('arrivalMeet', { ...s.arrivalMeet, [p]: Number(e.target.value) || 0 })} aria-label={`${p}: ${t.meetCol}`} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {sec === 'users' && me.admin && <Users me={me} say={say} />}
          {sec === 'log' && (
            <>
              <h3 className="title">{t.sNav.log}</h3>
              <p className="lede">{t.logHelp}</p>
              <ul className="facts">
                <li>{board.sync.syncUser ? t.syncUser(board.sync.syncUser) : t.noSyncUser}</li>
                {board.sync.importedAt && <li>{t.importedAt(ago(board.sync.importedAt, lang))}</li>}
              </ul>
              <div className="log" tabIndex={0} role="log" aria-label={t.sNav.log}>
                {board.log.map((e, i) => {
                  const at = new Date(e.at + 3 * 3600_000).toISOString();
                  return <div key={i} className={e.level}><time dateTime={new Date(e.at).toISOString()} dir="ltr">{at.slice(8, 10)}/{at.slice(5, 7)} {at.slice(11, 16)}</time><span dir="auto">{e.text}</span></div>;
                })}
                {!board.log.length && <div><span className="muted">{t.noLog}</span></div>}
              </div>
            </>
          )}

          {editsSettings && (
            <div className={cx('savebar', dirty && 'dirty')}>
              <button className="btn primary" disabled={!dirty || saving} onClick={save}>{saving ? t.saving : t.sSave}</button>
              {dirty && <button className="btn quiet" onClick={() => setS(board.settings)}>{t.sUndo}</button>}
              {dirty && <span className="hint">{t.sDirty}</span>}
            </div>
          )}
        </section>
      </div>
    </>
  );
}

/* ---------------- vehicles ---------------- */

function Fleet({ s, setS }: { s: Settings; setS: (f: (x: Settings) => Settings) => void }) {
  const { t } = useT();
  const put = (id: string, f: Partial<FleetSpec>) => setS((x) => ({ ...x, fleet: { ...x.fleet, [id]: { ...x.fleet[id], ...f } } }));
  const drop = (id: string) => setS((x) => { const fleet = { ...x.fleet }; delete fleet[id]; return { ...x, fleet }; });
  const add = () => setS((x) => {
    let id = 'vehicle'; for (let i = 2; x.fleet[id]; i++) id = `vehicle-${i}`;
    return { ...x, fleet: { ...x.fleet, [id]: { name: '', icon: 'car', seats: 4, luggageSeats: 3, cost: 0.5, auto: false } } };
  });
  const num = (v: string) => Math.max(0, Number(v) || 0);
  return (
    <>
      <h3 className="title">{t.sNav.fleet}</h3>
      <p className="lede">{t.fleetHelp}</p>
      <div className="scroll-x">
        <table className="grid reflow fleet-grid">
          <thead><tr>
            <th>{t.fleetCols.name}</th><th>{t.fleetCols.ar}</th><th>{t.fleetCols.icon}</th><th>{t.fleetCols.seats}</th><th>{t.fleetCols.luggage}</th>
            <th>{t.fleetCols.cost}</th><th>{t.fleetCols.auto}</th><th>{t.fleetCols.own}</th><th>{t.fleetCols.nida}</th><th><span className="sr">{t.remove}</span></th>
          </tr></thead>
          <tbody>
            {fleetTypes(s).map((id) => {
              const f = s.fleet[id];
              return (
                <tr key={id}>
                  <td className="full" data-label={t.fleetCols.name}><span className="named"><Icon name={vehicleIcon(id, s)} /><input className="box wide" value={f.name} onChange={(e) => put(id, { name: e.target.value })} aria-label={t.fleetCols.name} /></span></td>
                  <td data-label={t.fleetCols.ar}><input className="box" dir="rtl" value={f.ar ?? ''} onChange={(e) => put(id, { ar: e.target.value })} aria-label={t.fleetCols.ar} /></td>
                  <td data-label={t.fleetCols.icon}>
                    <select className="select" value={f.icon} onChange={(e) => put(id, { icon: e.target.value as FleetSpec['icon'] })} aria-label={t.fleetCols.icon}>
                      {VEHICLE_ICONS.map((i) => <option key={i} value={i}>{t.icons[i]}</option>)}
                    </select>
                  </td>
                  <td data-label={t.fleetCols.seats}><input className="box num" type="number" min={0} value={f.seats} onChange={(e) => put(id, { seats: num(e.target.value) })} aria-label={t.fleetCols.seats} /></td>
                  <td data-label={t.fleetCols.luggage}><input className="box num" type="number" min={0} value={f.luggageSeats} onChange={(e) => put(id, { luggageSeats: num(e.target.value) })} aria-label={t.fleetCols.luggage} /></td>
                  <td data-label={t.fleetCols.cost}><input className="box num" type="number" step={0.05} min={0.05} value={f.cost} onChange={(e) => put(id, { cost: num(e.target.value) || 0.05 })} aria-label={t.fleetCols.cost} /></td>
                  <td data-label={t.fleetCols.auto}><input type="checkbox" checked={f.auto} onChange={(e) => put(id, { auto: e.target.checked })} aria-label={t.fleetCols.auto} /></td>
                  <td data-label={t.fleetCols.own}><input type="checkbox" checked={Boolean(f.own)} onChange={(e) => put(id, { own: e.target.checked || undefined })} aria-label={t.fleetCols.own} /></td>
                  <td data-label={t.fleetCols.nida}><input className="box num" type="number" min={0} step={1000} value={f.nida ?? ''} onChange={(e) => put(id, { nida: num(e.target.value) || undefined })} aria-label={t.fleetCols.nida} /></td>
                  <td className="full end"><RemoveBtn onYes={() => drop(id)} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <button className="btn" style={{ marginTop: 12 }} onClick={add}><Icon name="plus" size={16} />{t.addKind}</button>
    </>
  );
}

/* ---------------- routes and prices ---------------- */

function Routes({ s, setS }: { s: Settings; setS: (f: (x: Settings) => Settings) => void }) {
  const { t, lang } = useT();
  const types = fleetTypes(s);
  const put = (i: number, r: Partial<Settings['routes'][number]>) => setS((x) => ({ ...x, routes: x.routes.map((y, j) => (j === i ? { ...y, ...r } : y)) }));
  return (
    <>
      <h3 className="title">{t.sNav.routes}</h3>
      <p className="lede">{t.routesHelp}</p>
      <div className="scroll-x price-scroll">
        <table className="grid prices" dir="ltr">
          <thead><tr>
            <th className="sticky">{t.routeCols.code}</th><th>{t.routeCols.name}</th>
            {types.map((ty) => <th key={ty} className="n"><span className="vh"><Icon name={vehicleIcon(ty, s)} size={16} />{nameOf(s.fleet[ty], lang)}</span></th>)}
            <th><span className="sr">{t.remove}</span></th>
          </tr></thead>
          <tbody>
            {s.routes.map((r, i) => (
              <tr key={i}>
                <td className="sticky"><input className="box code" value={r.code} onChange={(e) => put(i, { code: e.target.value.toUpperCase() })} aria-label={t.routeCols.code} /></td>
                <td>
                  <input className="box wide" value={r.name ?? ''} onChange={(e) => put(i, { name: e.target.value })} aria-label={t.routeCols.name} placeholder={t.routeCols.name} />
                  <input className="box wide" dir="rtl" value={r.ar ?? ''} onChange={(e) => put(i, { ar: e.target.value })} aria-label={t.routeCols.ar} placeholder={t.routeCols.ar} />
                </td>
                {types.map((ty) => (
                  <td key={ty} className="n">
                    <input className="box num price" inputMode="numeric" value={r.prices[ty] ? r.prices[ty].toLocaleString('en-US') : ''} placeholder="—"
                      aria-label={`${r.code} ${s.fleet[ty].name}`}
                      onChange={(e) => { const n = Number(e.target.value.replace(/[^\d]/g, '')); const prices = { ...r.prices }; if (n) prices[ty] = n; else delete prices[ty]; put(i, { prices }); }} />
                  </td>
                ))}
                <td className="end"><RemoveBtn onYes={() => setS((x) => ({ ...x, routes: x.routes.filter((_, j) => j !== i) }))} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button className="btn" style={{ marginTop: 12 }} onClick={() => setS((x) => ({ ...x, routes: [...x.routes, { code: '', prices: {} }] }))}><Icon name="plus" size={16} />{t.addRoute}</button>
    </>
  );
}

/* ---------------- dukhuliya (airport entry), departures only ---------------- */

function DukhuliyaRates({ s, setS }: { s: Settings; setS: (f: (x: Settings) => Settings) => void }) {
  const { t, lang } = useT();
  const types = fleetTypes(s);
  const put = (i: number, d: Partial<Settings['dukhuliya'][number]>) => setS((x) => ({ ...x, dukhuliya: x.dukhuliya.map((y, j) => (j === i ? { ...y, ...d } : y)) }));
  return (
    <>
      <h3 className="title" style={{ marginTop: 28 }}>{t.dukTitle}</h3>
      <p className="lede">{t.dukHelp}</p>
      <div className="scroll-x price-scroll">
        <table className="grid prices" dir="ltr">
          <thead><tr>
            <th className="sticky">{t.dukPlace}</th>
            {types.map((ty) => <th key={ty} className="n"><span className="vh"><Icon name={vehicleIcon(ty, s)} size={16} />{nameOf(s.fleet[ty], lang)}</span></th>)}
            <th><span className="sr">{t.remove}</span></th>
          </tr></thead>
          <tbody>
            {s.dukhuliya.map((d, i) => (
              <tr key={i}>
                <td className="sticky"><input className="box wide" value={d.place} onChange={(e) => put(i, { place: e.target.value })} aria-label={t.dukPlace} list="duk-places" /></td>
                {types.map((ty) => (
                  <td key={ty} className="n">
                    <input className="box num price" inputMode="numeric" value={d.prices[ty] ? d.prices[ty].toLocaleString('en-US') : ''} placeholder="—"
                      aria-label={`${t.dukhuliya} ${d.place} ${s.fleet[ty].name}`}
                      onChange={(e) => { const n = Number(e.target.value.replace(/[^\d]/g, '')); const prices = { ...d.prices }; if (n) prices[ty] = n; else delete prices[ty]; put(i, { prices }); }} />
                  </td>
                ))}
                <td className="end"><RemoveBtn onYes={() => setS((x) => ({ ...x, dukhuliya: x.dukhuliya.filter((_, j) => j !== i) }))} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        <datalist id="duk-places">{Object.keys(s.pickupLead).filter((p) => /airport/i.test(p)).map((p) => <option key={p} value={p} />)}</datalist>
      </div>
      <button className="btn" style={{ marginTop: 12 }} onClick={() => setS((x) => ({ ...x, dukhuliya: [...x.dukhuliya, { place: '', prices: {} }] }))}><Icon name="plus" size={16} />{t.addAirport}</button>
    </>
  );
}

/* ---------------- columns of the accounts sheet ---------------- */

function Columns({ s, setS }: { s: Settings; setS: (f: (x: Settings) => Settings) => void }) {
  const { t } = useT();
  const hidden = new Set(s.columns.hidden);
  const show = (c: string, on: boolean) => setS((x) => ({ ...x, columns: { ...x.columns, hidden: on ? x.columns.hidden.filter((h) => h !== c) : [...x.columns.hidden, c] } }));
  const putCustom = (i: number, name: string) => setS((x) => ({ ...x, columns: { ...x.columns, custom: x.columns.custom.map((c, j) => (j === i ? { ...c, name } : c)) } }));
  return (
    <>
      <h3 className="title">{t.sNav.columns}</h3>
      <p className="lede">{t.colsHelp}</p>
      <h4 className="subtitle">{t.colsBuiltIn}</h4>
      <div className="chips cols-chips" role="group" aria-label={t.colsBuiltIn}>
        {ACCOUNT_COLUMNS.map((c) => (
          <label key={c} className="chip"><input type="checkbox" checked={!hidden.has(c)} onChange={(e) => show(c, e.target.checked)} />{c}</label>
        ))}
      </div>
      <h4 className="subtitle" style={{ marginTop: 22 }}>{t.colsCustom}</h4>
      <div className="scroll-x">
        <table className="grid list-grid">
          <thead><tr><th>{t.colName}</th><th><span className="sr">{t.remove}</span></th></tr></thead>
          <tbody>
            {s.columns.custom.map((c, i) => (
              <tr key={c.id}>
                <td className="full"><input className="box wide" value={c.name} onChange={(e) => putCustom(i, e.target.value)} aria-label={t.colName} autoFocus={!c.name} /></td>
                <td className="full end"><RemoveBtn onYes={() => setS((x) => ({ ...x, columns: { ...x.columns, custom: x.columns.custom.filter((_, j) => j !== i) } }))} /></td>
              </tr>
            ))}
            {!s.columns.custom.length && <tr><td colSpan={2} className="muted">{t.noCustom}</td></tr>}
          </tbody>
        </table>
      </div>
      <button className="btn" style={{ marginTop: 12 }} onClick={() => setS((x) => ({ ...x, columns: { ...x.columns, custom: [...x.columns.custom, { id: uid('X'), name: '' }] } }))}><Icon name="plus" size={16} />{t.addColumn}</button>
      <p className="muted small" style={{ marginTop: 14 }}>{t.colsOthers}</p>
    </>
  );
}

/* ---------------- hotels, drivers, staff ---------------- */

function ListEditor<T extends { id: string; name: string }>({ title, help, rows, onChange, cols, prefix }: {
  title: string; help: string; rows: T[]; onChange: (rows: T[]) => void; prefix: string;
  cols: { k: keyof T & string; w: number; ltr?: boolean; rtl?: boolean }[];
}) {
  const { t } = useT();
  const put = (i: number, k: string, v: string) => onChange(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  return (
    <>
      <h3 className="title">{title}</h3>
      <p className="lede">{help}</p>
      <div className="scroll-x">
        <table className="grid reflow list-grid">
          <thead><tr>{cols.map((c) => <th key={c.k} style={{ width: `${c.w * 10}%` }}>{t.listCols[c.k]}</th>)}<th><span className="sr">{t.remove}</span></th></tr></thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.id}>
                {cols.map((c, ci) => (
                  <td key={c.k} className={ci === 0 ? 'full' : undefined} data-label={t.listCols[c.k]}>
                    <input className="box wide" dir={c.ltr ? 'ltr' : c.rtl ? 'rtl' : undefined} value={String((r as Record<string, unknown>)[c.k] ?? '')}
                      onChange={(e) => put(i, c.k, e.target.value)} aria-label={t.listCols[c.k]} autoFocus={ci === 0 && !r.name && i === rows.length - 1} />
                  </td>
                ))}
                <td className="full end"><RemoveBtn onYes={() => onChange(rows.filter((_, j) => j !== i))} /></td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={cols.length + 1} className="muted">{t.emptyList}</td></tr>}
          </tbody>
        </table>
      </div>
      <button className="btn" style={{ marginTop: 12 }} onClick={() => onChange([...rows, { id: uid(prefix), name: '' } as T])}><Icon name="plus" size={16} />{t.addRow}</button>
    </>
  );
}

function RemoveBtn({ onYes }: { onYes: () => void }) {
  const { t } = useT();
  const [ask, setAsk] = useState(false);
  useEffect(() => { if (!ask) return; const x = window.setTimeout(() => setAsk(false), 3000); return () => clearTimeout(x); }, [ask]);
  return ask
    ? <button className="btn small danger" onClick={onYes}>{t.removeConfirm}</button>
    : <button className="btn small quiet icon-btn" onClick={() => setAsk(true)} aria-label={t.remove} title={t.remove}><Icon name="trash" size={16} /></button>;
}

/* ---------------- users ---------------- */

function Users({ me, say }: { me: Me; say: Say }) {
  const { t, lang } = useT();
  const [data, setData] = useState<UsersReply | null>(null);
  const [form, setForm] = useState<{ id: string; name: string; password: string; role: Role }>({ id: '', name: '', password: '', role: 'desk' });
  const [pw, setPw] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.users().then(setData).catch((e) => say(e.message, true)); }, [say]);
  const save = async (u: Parameters<typeof api.saveUser>[0], done: string) => {
    setBusy(true);
    try { setData(await api.saveUser(u)); say(done); return true; } catch (e) { say((e as Error).message, true); return false; } finally { setBusy(false); }
  };
  return (
    <>
      <h3 className="title">{t.sNav.users}</h3>
      <p className="lede">{t.usersHelp}</p>
      {!data ? <div className="skel" style={{ height: 160 }} /> : (
        <>
          <div className="users">
            {data.users.map((u) => (
              <div key={u.id} className="user-row">
                <span className="avatar" aria-hidden="true">{u.name.slice(0, 1).toUpperCase()}</span>
                <div className="user-who"><b>{u.name}{u.id.toLowerCase() === me.user.toLowerCase() && <span className="badge quiet">{t.you}</span>}</b><small dir="ltr">{u.id}</small></div>
                <select className="select" value={u.role} aria-label={`${t.role} ${u.name}`} disabled={busy || u.id.toLowerCase() === me.user.toLowerCase()} onChange={(e) => save({ id: u.id, role: e.target.value as Role }, t.userSaved)}>
                  {ROLES.map((r) => <option key={r} value={r}>{t.roles[r]}</option>)}
                </select>
                <span className="pw-set">
                  <input className="box" type="password" autoComplete="new-password" placeholder={t.newPassword} value={pw[u.id] ?? ''} onChange={(e) => setPw({ ...pw, [u.id]: e.target.value })} aria-label={`${t.newPassword} ${u.name}`} dir="ltr" />
                  {(pw[u.id] ?? '').length > 0 && <button className="btn small" disabled={busy} onClick={async () => { if (await save({ id: u.id, password: pw[u.id] }, t.userSaved)) setPw({ ...pw, [u.id]: '' }); }}>{t.setPassword}</button>}
                </span>
                {u.id.toLowerCase() !== me.user.toLowerCase() ? <RemoveBtn onYes={() => save({ id: u.id, remove: true }, t.userRemoved)} /> : <span />}
              </div>
            ))}
          </div>
          <form className="form add-user" onSubmit={async (e) => {
            e.preventDefault();
            if (await save(form, t.userSaved)) setForm({ id: '', name: '', password: '', role: 'desk' });
          }}>
            <label className="field">{t.userId}<input value={form.id} onChange={(e) => setForm({ ...form, id: e.target.value.replace(/\s/g, '') })} autoComplete="off" dir="ltr" required /></label>
            <label className="field">{t.userName}<input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoComplete="off" /></label>
            <label className="field">{t.password}<input type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} autoComplete="new-password" minLength={6} required dir="ltr" /></label>
            <label className="field">{t.role}
              <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}>
                {ROLES.map((r) => <option key={r} value={r}>{t.roles[r]}</option>)}
              </select>
            </label>
            <p className="muted small full">{t.roleHelp}</p>
            <div className="row-actions full"><button className="btn primary" type="submit" disabled={busy || !form.id || form.password.length < 6}><Icon name="plus" size={16} />{t.addUser}</button></div>
          </form>
          {data.nkerp.length > 0 && (
            <>
              <h4 className="subtitle">{t.nkerpLogins}</h4>
              <ul className="facts">
                {data.nkerp.map((l) => <li key={l.id}><b dir="ltr">{l.id}</b> · {ago(l.at, lang)}{l.sync && <span className="badge ok">{t.syncsWith}</span>}{l.failed && <span className="badge bad">{t.failed}</span>}</li>)}
              </ul>
            </>
          )}
          {data.appLogins.length > 0 && <p className="muted small">{t.appLoginsNote(data.appLogins.join(', '))}</p>}
        </>
      )}
    </>
  );
}

