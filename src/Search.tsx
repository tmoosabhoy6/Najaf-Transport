import { useEffect, useRef, useState } from 'react';
import { placeName } from '../shared/messages.ts';
import type { Move, SearchResult, TourHit } from '../shared/search.ts';
import { api, type Board } from './api.ts';
import type { GoTo } from './App.tsx';
import { useT } from './i18n.ts';
import { Icon, kindIcon } from './icons.tsx';
import { cx, dayParts } from './util.ts';

/** One box for everything: a tour, a zair, a flight, a date, a hotel, a driver or a voucher; each tour with its whole stay. */
export function SearchTab({ board, goTo, openTour }: { board: Board; goTo: GoTo; openTour: (tourId: number) => void }) {
  const { t, lang } = useT();
  const [q, setQ] = useState(() => { try { return sessionStorage.getItem('q') ?? ''; } catch { return ''; } });
  const [res, setRes] = useState<SearchResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const seq = useRef(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => { input.current?.focus(); }, []);
  useEffect(() => {
    try { sessionStorage.setItem('q', q); } catch { /* private mode */ }
    const query = q.trim();
    if (!query) { setRes(null); setBusy(false); return; }
    const n = ++seq.current;
    setBusy(true);
    const timer = window.setTimeout(async () => {
      try { const r = await api.search(query); if (n === seq.current) { setRes(r); setErr(null); } }
      catch (e) { if (n === seq.current) setErr((e as Error).message); }
      if (n === seq.current) setBusy(false);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [q]);

  const fmtDay = (d: string) => { const p = dayParts(d, board.today, lang); return p.name === p.weekday ? `${p.weekday} ${p.date}` : `${p.name}, ${p.date}`; };

  return (
    <div className="search-page">
      <div className="page-head">
        <div>
          <h2>{t.searchTitle}</h2>
          <p>{t.searchHelp}</p>
        </div>
      </div>
      <form className="bigsearch" role="search" onSubmit={(e) => e.preventDefault()}>
        <Icon name="search" size={22} />
        <label htmlFor="q" className="sr">{t.searchTitle}</label>
        <input id="q" ref={input} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t.searchPh} autoComplete="off" spellCheck={false} enterKeyHint="search" />
        {busy && <span className="spinner" aria-label={t.searching} />}
        {q && <button type="button" className="btn quiet icon-btn" onClick={() => { setQ(''); input.current?.focus(); }} aria-label={t.close}><Icon name="close" size={16} /></button>}
      </form>
      {!q.trim() && (
        <div className="hints">
          <span className="muted">{t.searchTry}</span>
          {t.searchHints.map((h) => <button key={h} className="chip" onClick={() => setQ(h)} dir="auto">{h}</button>)}
          <span className="muted small kbd-hint"><kbd>/</kbd> {t.slash}</span>
        </div>
      )}
      {err && <div className="empty" role="alert">{err === 'offline' ? t.offline : err}</div>}
      {res && q.trim() && (
        <div aria-live="polite">
          <div className="result-head">
            <b>{t.hits(res.tours.length, res.more)}</b>
            {res.date && <span className="badge">{t.onDate(fmtDay(res.date))}</span>}
            {res.date && <button className="btn small" onClick={() => goTo(res.date!)}><Icon name="calendar" size={16} />{t.openDay}</button>}
          </div>
          {!res.tours.length && !res.cars.length && <div className="empty"><b>{t.noHits(q.trim())}</b><p>{t.noHitsHelp}</p></div>}
          <div className="hits">
            {res.tours.map((h) => <Hit key={h.tourId} h={h} board={board} goTo={goTo} openTour={openTour} fmtDay={fmtDay} only={res.date} />)}
          </div>
          {res.cars.length > 0 && (
            <section className="panel panel-pad" style={{ marginTop: 18 }}>
              <h3 className="title">{t.carsFound}</h3>
              <div className="bookings">
                {res.cars.map((c) => (
                  <div key={c.id} className="booking">
                    <div><span className="clock" dir="ltr">{c.time}</span><small>{fmtDay(c.date)}</small></div>
                    <div><b>{c.passenger}</b>{c.pax > 1 ? `, ${c.pax} ${t.pax}` : ''}<small>{c.from} → {c.to}{c.driver ? `, ${t.driverIs(c.driver)}` : ''}{c.voucher ? `, #${c.voucher}` : ''}</small></div>
                    <span className={`status ${c.status}`}>{t.statuses[c.status]}</span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}

function Hit({ h, board, goTo, openTour, fmtDay, only }: { h: TourHit; board: Board; goTo: GoTo; openTour: (id: number) => void; fmtDay: (d: string) => string; only?: string }) {
  const { t, lang } = useT();
  const next = h.moves.find((m) => !m.past);
  const first = h.moves[0], last = h.moves[h.moves.length - 1];
  const inBoard = board.tours[String(h.tourId)];
  return (
    <article className={cx('hit', h.exact && 'exact')}>
      <header className="hit-head">
        <span className="hit-id" dir="ltr">{h.short}</span>
        <div className="hit-who">
          <b>{h.group}</b>
          <small>{[h.leader && `${t.leader}: ${h.leader}`, h.office].filter(Boolean).join(' · ')}</small>
        </div>
        <div className="hit-meta">
          <span><b>{h.pax}</b> {t.pax}</span>
          {h.hotel && <span><Icon name="hotel" size={15} />{h.hotel}</span>}
          {first && last && <span><Icon name="calendar" size={15} />{fmtDay(first.date)}{last.date !== first.date ? ` → ${fmtDay(last.date)}` : ''}</span>}
        </div>
        {inBoard && <button className="btn small quiet" onClick={() => openTour(h.tourId)}><Icon name="zaereen" size={16} />{t.zaereen}</button>}
      </header>
      {h.people.length > 0 && (
        <div className="hit-people"><span className="muted">{t.matched}</span>
          {h.people.map((p) => <span key={p.its + p.name} className="person-chip">{p.name} <small dir="ltr">ITS {p.its}</small></span>)}
        </div>
      )}
      <ol className="moves-line">
        {h.moves.map((m) => <MoveRow key={m.legKey} m={m} next={m === next} dim={Boolean(only && m.date !== only)} fmtDay={fmtDay} goTo={goTo} lang={lang} />)}
      </ol>
    </article>
  );
}

function MoveRow({ m, next, dim, fmtDay, goTo, lang }: { m: Move; next: boolean; dim: boolean; fmtDay: (d: string) => string; goTo: GoTo; lang: 'en' | 'ar' }) {
  const { t } = useT();
  return (
    <li className={cx('move-row', `k-${m.kind}`, m.past && 'done', next && 'next', dim && 'dim')}>
      <button onClick={() => goTo(m.date, m.waveKey)}>
        <span className="mr-dot" aria-hidden="true"><Icon name={kindIcon(m.kind)} size={15} /></span>
        <span className="mr-when"><b>{fmtDay(m.date)}</b><span className="clock" dir="ltr">{m.time}</span></span>
        <span className="mr-what"><b>{t.kind[m.kind]}</b> {placeName(m.place, lang)}{m.flight && <> · <span dir="ltr">{m.flight}</span></>} · {m.pax} {t.pax}
          {m.vehicles.length > 0 && <small>{m.vehicles.join(', ')}</small>}
        </span>
        {next ? <span className="badge next">{t.nextMove}</span> : m.past ? <Icon name="check" size={16} className="mr-done" /> : null}
        <Icon name="chevron" size={16} className="go" />
      </button>
    </li>
  );
}
