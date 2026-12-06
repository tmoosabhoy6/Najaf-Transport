import { useCallback, useEffect, useMemo, useState } from 'react';
import { accountsCsv, sheetDate, type AccountRow } from '../shared/accounts.ts';
import { api, type Board } from './api.ts';
import type { GoTo, Say } from './App.tsx';
import logo from './assets/logo.png';
import { useT } from './i18n.ts';
import { Icon, kindIcon } from './icons.tsx';
import { Band } from './Login.tsx';
import { addDays, cx, dayParts, fmt } from './util.ts';

/** The accounts sheet for a date range: every vehicle on every pick-up and priced car bookings, ready to print or open in Excel. */
export function Accounts({ board, say, goTo }: { board: Board; say: Say; goTo: GoTo }) {
  const { t, lang } = useT();
  const [from, setFrom] = useState(() => addDays(board.today, -6));
  const [to, setTo] = useState(board.today);
  const [rows, setRows] = useState<AccountRow[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!from || !to || from > to) return;
    setLoading(true);
    try { setRows((await api.accounts(from, to)).rows); setErr(null); } catch (e) { setErr((e as Error).message); }
    setLoading(false);
  }, [from, to]);
  useEffect(() => { void load(); }, [load]);

  const save = async (keys: string[], v: Parameters<typeof api.account>[1]) => {
    try { await api.account(keys, v); say(t.saved); void load(); }
    catch (e) { say((e as Error).message, true); }
  };

  const list = rows ?? [];
  const byDay = useMemo(() => {
    const m = new Map<string, AccountRow[]>();
    for (const r of list) (m.get(r.date) ?? m.set(r.date, []).get(r.date)!).push(r);
    return m;
  }, [list]);
  const total = list.reduce((s, r) => s + r.iqd, 0);
  const missing = list.filter((r) => r.price == null).length;
  const vouchered = list.filter((r) => r.voucher).length;
  const byVehicle = useMemo(() => {
    const m = new Map<string, { qty: number; iqd: number }>();
    for (const r of list) { const x = m.get(r.vehicle) ?? { qty: 0, iqd: 0 }; x.qty += r.qty; x.iqd += r.amount; m.set(r.vehicle, x); }
    return [...m].sort((a, b) => b[1].iqd - a[1].iqd);
  }, [list]);
  const nida = list.reduce((s, r) => s + r.nida, 0);
  const month = (n: number) => {
    const d = new Date(Date.parse(board.today + 'T12:00:00Z'));
    d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + n);
    const a = d.toISOString().slice(0, 10);
    d.setUTCMonth(d.getUTCMonth() + 1); d.setUTCDate(0);
    return [a, n === 0 ? board.today : d.toISOString().slice(0, 10)];
  };
  const preset = (a: string, b: string) => { setFrom(a); setTo(b); };
  const download = () => {
    const blob = new Blob([accountsCsv(list)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = Object.assign(document.createElement('a'), { href: url, download: `najaf-transport-accounts-${from}-to-${to}.csv` });
    document.body.appendChild(a); a.click(); a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  return (
    <div className="accounts">
      <div className="page-head no-print">
        <div>
          <h2>{t.accTitle}</h2>
          <p>{t.accHelp}</p>
        </div>
      </div>
      <div className="acc-tools no-print">
        <label className="field small"><span>{t.from}</span><input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="field small"><span>{t.to}</span><input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} /></label>
        <div className="presets">
          <button className="chip" onClick={() => preset(addDays(board.today, -6), board.today)}>{t.thisWeek}</button>
          <button className="chip" onClick={() => preset(...(month(0) as [string, string]))}>{t.thisMonth}</button>
          <button className="chip" onClick={() => preset(...(month(-1) as [string, string]))}>{t.lastMonth}</button>
        </div>
        <span className="spacer" />
        <button className="btn" onClick={download} disabled={!list.length}><Icon name="download" size={17} />{t.excel}</button>
        <button className="btn primary" onClick={() => window.print()} disabled={!list.length}><Icon name="print" size={17} />{t.print}</button>
      </div>

      <dl className="acc-stats no-print">
        <div><dt>{t.lines}</dt><dd>{list.length}</dd></div>
        <div><dt>{t.vouchers}</dt><dd>{vouchered}<small>/{list.length}</small></dd></div>
        <div className="money"><dt>{t.total}</dt><dd>{fmt(total)}</dd></div>
        {byVehicle.slice(0, 4).map(([v, x]) => <div key={v} className="minor"><dt>{v}</dt><dd>{x.qty}<small> · {fmt(x.iqd)}</small></dd></div>)}
        {nida > 0 && <div className="minor"><dt>NIDA</dt><dd>{fmt(nida)}</dd></div>}
      </dl>

      {err && <div className="notice bad no-print" role="alert"><Icon name="alert" />{err === 'offline' ? t.offline : err}</div>}
      {missing > 0 && <div className="notice warn no-print"><Icon name="alert" />{t.missing(missing)}</div>}

      <div className="print-area">
        <div className="print-head print-only">
          <img src={logo} alt="" />
          <div><b>Najaf Transport · نقل النجف</b><span>{sheetDate(from)} — {sheetDate(to)}</span></div>
        </div>
        <Band className="print-only" height={12} />
        {loading && !rows ? <div className="skel" style={{ height: 320 }} /> : !list.length ? (
          <div className="empty acc-empty"><img src={logo} alt="" width={56} /><div><b>{t.noRows}</b></div></div>
        ) : (
          <div className="table-scroll">
            <table className="ledger" dir="ltr">
              <thead>
                <tr><th>DATE</th><th>GROUP</th><th>TOUR ID</th><th>ROUTE</th><th>VEHICLE</th><th className="n">PAX</th><th className="n">QTY</th>
                  <th className="n">PRICE</th><th className="n">AMOUNT</th><th className="n">NIDA</th><th>VOUCHER NO.</th><th className="n">IQD</th><th>USD</th></tr>
              </thead>
              <tbody>
                {[...byDay].map(([d, rs]) => {
                  const p = dayParts(d, board.today, lang);
                  const sum = rs.reduce((s, r) => s + r.iqd, 0);
                  return [
                    <tr key={d} className="day-row no-print">
                      <td colSpan={11}>
                        <div className="day-row-in">
                          <button className="linkish" onClick={() => goTo(d)} dir={lang === 'ar' ? 'rtl' : 'ltr'}><Icon name="calendar" size={15} /><b>{p.weekday}</b> {p.date}</button>
                          <span className="muted small">{t.linesOn(rs.length)}</span>
                          <DayVoucher onApply={(v) => save(rs.flatMap((r) => r.keys), { voucher: v })} />
                        </div>
                      </td>
                      <td className="n"><b>{fmt(sum)}</b></td><td />
                    </tr>,
                    ...rs.map((r) => <Line key={r.id} r={r} onSave={save} />),
                  ];
                })}
              </tbody>
              <tfoot>
                <tr><td colSpan={11} className="r">TOTAL · {list.length} lines</td><td className="n total">{fmt(total)}</td><td /></tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function Line({ r, onSave }: { r: AccountRow; onSave: (keys: string[], v: Parameters<typeof api.account>[1]) => void }) {
  const { t } = useT();
  const [voucher, setVoucher] = useState(r.voucher);
  const [price, setPrice] = useState(r.listed || r.price == null ? '' : String(r.price));
  useEffect(() => { setVoucher(r.voucher); setPrice(r.listed || r.price == null ? '' : String(r.price)); }, [r.voucher, r.price, r.listed]);
  const enter = (e: React.KeyboardEvent<HTMLInputElement>) => e.key === 'Enter' && e.currentTarget.blur();
  return (
    <tr className={cx(r.price == null && 'missing', r.kind === 'car' && 'car-row')}>
      <td className="nowrap"><Icon name={r.kind === 'car' ? 'car' : kindIcon(r.kind)} size={14} className="k-ic no-print" />{sheetDate(r.date)}</td>
      <td className="grp">{r.group.split('/').join('/\u200b')}</td>
      <td className="ids">{r.tourIds.split('/').join('/\u200b')}</td>
      <td className="nowrap">{r.route}</td>
      <td className="nowrap">{r.vehicle}</td>
      <td className="n">{r.pax ?? ''}</td>
      <td className="n">{r.qty}</td>
      <td className="n">
        <input className="no-print cell price" inputMode="numeric" value={price} placeholder={r.price != null ? fmt(r.price) : '?'} aria-label={t.price}
          title={r.listed ? t.fromRouteList : undefined} onChange={(e) => setPrice(e.target.value.replace(/[^\d]/g, ''))} onKeyDown={enter}
          onBlur={() => price !== (r.listed || r.price == null ? '' : String(r.price)) && onSave(r.keys, { price: price ? Number(price) : null })} />
        <span className="print-only">{r.price != null ? fmt(r.price) : ''}</span>
      </td>
      <td className="n">{r.amount ? fmt(r.amount) : ''}</td>
      <td className="n">{r.nida ? fmt(r.nida) : ''}</td>
      <td>
        <input className="no-print cell voucher" value={voucher} placeholder="—" aria-label={t.voucher} onChange={(e) => setVoucher(e.target.value)} onKeyDown={enter}
          onBlur={() => voucher !== r.voucher && onSave(r.keys, { voucher })} />
        <span className="print-only">{r.voucher}</span>
      </td>
      <td className="n strong">{r.iqd ? fmt(r.iqd) : ''}</td>
      <td />
    </tr>
  );
}

function DayVoucher({ onApply }: { onApply: (v: string) => void }) {
  const { t } = useT();
  const [v, setV] = useState('');
  return (
    <span className="day-voucher">
      <input className="cell" value={v} placeholder={t.dayVoucher} aria-label={t.dayVoucher} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && v.trim() && (onApply(v.trim()), setV(''))} />
      {v.trim() && <button className="btn small" onClick={() => { onApply(v.trim()); setV(''); }}>{t.apply}</button>}
    </span>
  );
}
