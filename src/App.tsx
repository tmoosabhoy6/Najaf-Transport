import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { plan } from '../shared/plan.ts';
import type { DayView, Edits, Kind, Me, Wave } from '../shared/types.ts';
import { Accounts } from './Accounts.tsx';
import { api, AuthError, whenSignedOut, type Board } from './api.ts';
import { BarnamajTab } from './Barnamaj.tsx';
import { BoardTab } from './Board.tsx';
import { CarsTab } from './Cars.tsx';
import { FeedbackForm, FeedbackTab } from './Feedback.tsx';
import { DICTS, LangCtx, useT, type Lang } from './i18n.ts';
import { Icon, Mark, type IconName } from './icons.tsx';
import { waveView } from './live.ts';
import { Band, Login } from './Login.tsx';
import { PeopleDrawer, ZaereenTab } from './People.tsx';
import { Ribbon } from './Ribbon.tsx';
import { SearchTab } from './Search.tsx';
import { SettingsTab } from './Settings.tsx';
import { addDays, ago, cx, dayLong, dayParts } from './util.ts';
import { VajbaTab } from './Vajba.tsx';
import { WhatsAppDialog } from './WhatsApp.tsx';

type TabName = 'board' | 'search' | 'zaereen' | 'barnamaj' | 'cars' | 'vajba' | 'accounts' | 'feedback' | 'settings';
export type EditFn = (type: string, key: string, value: unknown, extra?: Record<string, unknown>) => void;
export type Derived = ReturnType<typeof plan>;
export type Run = (p: Promise<Board>, done?: string) => Promise<boolean>;
export type Say = (text: string, isError?: boolean) => void;
/** Open a day on the board (today's window or a past day), optionally with one pick-up shown. */
export type GoTo = (date: string, waveKey?: string) => void;

const TABS: { key: TabName; icon: IconName }[] = [
  { key: 'board', icon: 'board' }, { key: 'search', icon: 'search' }, { key: 'zaereen', icon: 'zaereen' }, { key: 'barnamaj', icon: 'departure' }, { key: 'cars', icon: 'car' },
  { key: 'vajba', icon: 'vajba' }, { key: 'accounts', icon: 'money' }, { key: 'feedback', icon: 'star' }, { key: 'settings', icon: 'settings' },
];
const stored = <T extends string>(key: string, ok: readonly T[], fallback: T): T => {
  try { const v = localStorage.getItem(key) as T | null; return v && ok.includes(v) ? v : fallback; } catch { return fallback; }
};
const keep = (key: string, v: string) => { try { localStorage.setItem(key, v); } catch { /* private mode */ } };

/** The zaereen's feedback form: opened from a QR code, without signing in. */
const PUBLIC_FORM = /^\/feedback\/?$/.test(location.pathname);

export default function App() {
  const [lang, setLang] = useState<Lang>(() => stored('lang', ['en', 'ar'] as const, PUBLIC_FORM && navigator.language?.startsWith('ar') ? 'ar' : 'en'));
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    document.title = DICTS[lang].app;
    keep('lang', lang);
  }, [lang]);
  useEffect(() => {
    if (PUBLIC_FORM) return;
    whenSignedOut(() => setMe(null));
    api.session().then(setMe).catch(() => setMe(null));
  }, []);
  const ctx = useMemo(() => ({ lang, t: DICTS[lang], setLang }), [lang]);
  return (
    <LangCtx.Provider value={ctx}>
      {PUBLIC_FORM ? <FeedbackForm /> : me === undefined ? <div className="boot" aria-busy="true"><Mark size={56} /></div>
        : me === null ? <Login onIn={setMe} />
          : <Desk me={me} onOut={() => setMe(null)} />}
    </LangCtx.Provider>
  );
}

function Desk({ me, onOut }: { me: Me; onOut: () => void }) {
  const { t, lang, setLang } = useT();
  const [board, setBoard] = useState<Board | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const [past, setPast] = useState<{ date: string; view: DayView | null; error?: string } | null>(null);
  const vajbaOnly = me.role === 'vajba';
  const tabs = vajbaOnly ? TABS.filter((x) => x.key === 'vajba') : TABS;
  const [tab, setTab] = useState<TabName>(() => (vajbaOnly ? 'vajba' : stored('tab', TABS.map((x) => x.key), 'board')));
  const [drawer, setDrawer] = useState<{ tourId: number; kind?: Kind } | null>(null);
  const [wa, setWa] = useState<{ date: string; wave?: Wave } | null>(null);
  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const [showPast, setShowPast] = useState(false);
  const [picker, setPicker] = useState(false);
  const [, tickClock] = useState(0);
  const version = useRef(0);
  const toastTimer = useRef(0);

  const say: Say = useCallback((text, isError = false) => {
    setToast({ text: text === 'offline' ? t.offline : text, error: isError });
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), isError ? 6000 : 2600);
  }, [t]);

  const load = useCallback(async () => {
    const v = version.current;
    try {
      const b = await api.board();
      if (v === version.current) { setBoard(b); setError(null); }
    } catch (e) { if (!(e instanceof AuthError)) setError((e as Error).message); }
  }, []);

  const loadPast = useCallback(async (date: string) => {
    try { const view = await api.day(date); setPast((p) => (p?.date === date ? { date, view } : p)); }
    catch (e) { setPast((p) => (p?.date === date ? { date, view: null, error: (e as Error).message } : p)); }
  }, []);

  useEffect(() => {
    void load();
    const poll = window.setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 15_000);
    const clock = window.setInterval(() => tickClock((n) => n + 1), 20_000);
    const onVis = () => document.visibilityState === 'visible' && void load();
    document.addEventListener('visibilitychange', onVis);
    return () => { clearInterval(poll); clearInterval(clock); document.removeEventListener('visibilitychange', onVis); };
  }, [load]);
  useEffect(() => { if (!vajbaOnly) keep('tab', tab); }, [tab, vajbaOnly]);
  // "/" opens search from anywhere (not while typing)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (vajbaOnly || e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable) return;
      e.preventDefault();
      setTab('search');
      window.setTimeout(() => document.getElementById('q')?.focus(), 30);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [vajbaOnly]);

  /** Apply an edit at once (the planner runs here too), then save it. */
  const edit: EditFn = useCallback((type, key, value, extra = {}) => {
    version.current++;
    setBoard((b) => (b ? { ...b, edits: applyEdit(b.edits, type, key, value, extra) } : b));
    api.edit(type, key, value, extra).then((b) => {
      version.current++; setBoard(b);
      setPast((p) => { if (p) void loadPast(p.date); return p; });
    }).catch((e) => { say(e.message, true); void load(); });
  }, [load, loadPast, say]);

  const run: Run = useCallback(async (p, done) => {
    version.current++;
    try { const b = await p; setBoard(b); if (done) say(done); return true; }
    catch (e) { say((e as Error).message, true); return false; }
  }, [say]);

  const syncNow = async () => {
    setSyncing(true);
    await run(api.sync(), t.syncedDone);
    setSyncing(false);
  };
  const signOut = async () => { await api.logout().catch(() => null); onOut(); };

  const live = useMemo(() => (board ? plan({ legs: board.legs, tours: board.tours, edits: board.edits, settings: board.settings }) : null), [board]);
  const dayTotals = useMemo(() => {
    const m = new Map<string, { ins: number; outs: number }>();
    for (const l of board?.legs ?? []) {
      if (l.kind !== 'arrival' && l.kind !== 'departure') continue;
      const d = m.get(l.date) ?? m.set(l.date, { ins: 0, outs: 0 }).get(l.date)!;
      if (l.kind === 'arrival') d.ins += l.pax; else d.outs += l.pax;
    }
    return m;
  }, [board?.legs]);
  const toggle = useCallback((key: string) => setOpen((s) => { const n = new Set(s); if (n.has(key)) n.delete(key); else n.add(key); return n; }), []);

  if (!board || !live) {
    return (
      <>
        <header className="masthead">
          <div className="wrap">
            <div className="bar"><div className="brand"><Mark /><h1>{t.app}</h1></div></div>
            {!error && <div className="skel dark" style={{ height: 250, marginBottom: 18 }} />}
          </div>
          <Band dark height={14} />
        </header>
        <main className="wrap" aria-busy={!error}>
          {error
            ? <div className="empty" role="alert">{t.loadFail(error === 'offline' ? t.offline : error)}<div><button className="btn primary" onClick={load}>{t.tryAgain}</button></div></div>
            : <><div className="skel" style={{ height: 34, width: 'min(320px, 70%)', marginBottom: 14 }} /><div className="skel" style={{ height: 360 }} /></>}
        </main>
      </>
    );
  }

  const today = board.today;
  const yesterday = addDays(today, -1);
  const pastMode = past !== null;
  const selected = past?.date ?? day ?? today;
  const days = [...new Set(board.legs.map((l) => l.date))].filter((d) => d >= today).sort();
  if (!days.includes(today)) days.unshift(today);
  if (day === yesterday) days.unshift(yesterday);
  // a past day is planned on the server from its record; the board shows it like any other day
  const view: Board = past?.view ? { ...board, legs: past.view.legs, tours: { ...past.view.tours, ...board.tours } } : board;
  const derived: Derived = past?.view
    ? { waves: past.view.waves, seatsByLeg: past.view.seatsByLeg, vehicleOfLeg: {}, vajbaByDate: {} }
    : live;
  const waves = pastMode ? (past?.view?.waves ?? []) : live.waves.filter((w) => w.date === selected);
  const lastOk = board.sync.lastOk ?? board.sync.nkerpOk;
  const stale = !lastOk || Date.now() - lastOk > 4 * 60_000;
  const busy = syncing || board.sync.running;
  const carCount = board.cars.filter((c) => c.date >= today && c.status !== 'Cancelled' && c.status !== 'Done').length;
  const counts: Partial<Record<TabName, number>> = { cars: carCount };

  const openDay = (date: string) => {
    setPicker(false);
    setTab('board');
    if (date >= yesterday) { setPast(null); setDay(date); return; }
    setPast({ date, view: null });
    void loadPast(date);
  };
  const flash = (key: string) => {
    setOpen((s) => new Set(s).add(key));
    let tries = 0;
    const find = () => {
      const el = document.getElementById('w-' + key);
      if (!el) { if (tries++ < 20) window.setTimeout(find, 100); return; }
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      el.classList.add('flash');
      window.setTimeout(() => el.classList.remove('flash'), 1900);
      el.querySelector<HTMLElement>('.mv-head')?.focus({ preventScroll: true });
    };
    window.setTimeout(find, 60);
  };
  /** Bring one pick-up into view on the board, opened. */
  const reveal = (w: Wave) => {
    setTab('board');
    if (!pastMode && w.date !== selected) setDay(w.date);
    if (!pastMode && waveView(w, board).past) setShowPast(true);
    flash(w.key);
  };
  const goTo: GoTo = (date, waveKey) => {
    openDay(date);
    setShowPast(true);
    if (waveKey) flash(waveKey);
  };
  const go = (k: TabName) => { setTab(k); window.scrollTo({ top: 0 }); };
  const tabButtons = (withIcons: boolean) => tabs.map((x) => (
    <button key={x.key} aria-current={tab === x.key ? 'page' : undefined} onClick={() => go(x.key)}>
      {withIcons && <Icon name={x.icon} size={21} />}
      <span>{t.tabs[x.key]}</span>{counts[x.key] ? <span className="count">{counts[x.key]}</span> : null}
    </button>
  ));
  const pastLabel = past ? dayParts(past.date, today, lang) : null;

  return (
    <>
      <a className="skip" href="#main">{t.skip}</a>
      <header className="masthead">
        <div className="wrap">
          <div className="bar">
            <div className="brand"><Mark /><h1>{t.app}<small>{t.society}</small></h1></div>
            <nav className="nav" aria-label={t.app}>{tabButtons(false)}</nav>
            <div className="sync">
              <span className={cx('pulse', busy ? 'busy' : stale && 'stale')} role="status" title={board.sync.error || 'NKERP, NJF - 26, flights'}>
                <i /><span>{syncing ? t.syncing : stale ? t.lastSynced(ago(lastOk, lang)) : t.synced(ago(lastOk, lang))}</span>
              </span>
              {!vajbaOnly && <button className="btn sky icon-only-phone" onClick={syncNow} disabled={syncing} aria-label={t.syncNow} title={t.syncNow}><Icon name="sync" className={syncing ? 'spin' : ''} /><span>{t.syncNow}</span></button>}
              <button className="btn sky" onClick={() => setLang(lang === 'en' ? 'ar' : 'en')} aria-label={t.languageLabel} title={t.languageLabel}><Icon name="globe" /><span className="lang-word">{t.language}</span></button>
              <details className="menu">
                <summary className="btn sky" aria-label={me.name}><Icon name="user" /><span className="who">{me.name}</span></summary>
                <div className="menu-pop">
                  <div className="menu-who"><b>{me.name}</b><small dir="ltr">{me.user}</small></div>
                  {board.sync.sheetUrl && <a className="menu-item" href={board.sync.sheetUrl} target="_blank" rel="noreferrer"><Icon name="sheet" />{t.openSheet}</a>}
                  <button className="menu-item" onClick={signOut}><Icon name="logout" />{t.signOut}</button>
                </div>
              </details>
            </div>
          </div>

          {tab === 'board' && (
            <>
              <div className="days-row">
                <div className="past-wrap">
                  <button className={cx('day past-btn', pastMode && 'on')} aria-expanded={picker} aria-haspopup="dialog" onClick={() => setPicker(!picker)}>
                    <b><Icon name="history" size={16} />{pastLabel ? pastLabel.weekday : t.pastDays}</b>
                    <small>{pastLabel ? pastLabel.date : `${board.history.length + 1}`}</small>
                  </button>
                  {picker && <PastPicker board={board} selected={past?.date} onPick={openDay} onClose={() => setPicker(false)} />}
                </div>
                <div className="days" role="group" aria-label={t.pickDay}>
                {days.map((d) => {
                  const p = dayParts(d, today, lang);
                  const x = dayTotals.get(d) ?? { ins: 0, outs: 0 };
                  return (
                    <button key={d} className="day" aria-pressed={!pastMode && d === selected} onClick={() => openDay(d)}>
                      <b>{p.name} <span>{p.date}</span></b>
                      <small><span title={t.arriving}><b>{x.ins}</b> {t.in}</span><span title={t.leaving}><b>{x.outs}</b> {t.out}</span></small>
                    </button>
                  );
                })}
                </div>
              </div>
              <Ribbon waves={waves} board={view} date={selected} isToday={!pastMode && selected === today} onPick={reveal} />
            </>
          )}
        </div>
        <Band dark height={14} />
      </header>

      <main className="wrap" id="main" tabIndex={-1}>
        {tab === 'board' && pastMode && (
          <div className="past-banner" role="status">
            <Icon name="history" />
            <span>{t.pastBanner(dayLong(past!.date, today, lang))}{past?.view?.source === 'desk' && <span className="badge quiet">{t.fromDesk}</span>}</span>
            <button className="btn small" onClick={() => openDay(today)}>{t.backToday}</button>
          </div>
        )}
        {tab === 'board' && pastMode && !past?.view
          ? (past?.error ? <div className="empty">{t.dayMissing}</div> : <div className="skel" style={{ height: 320, marginTop: 18 }} aria-label={t.loadingDay} />)
          : tab === 'board' && <BoardTab board={view} derived={derived} day={selected} waves={waves} edit={edit} openTour={(tourId, kind) => setDrawer({ tourId, kind })}
            open={open} toggle={toggle} showPast={showPast || pastMode} setShowPast={setShowPast} reveal={reveal} isPast={pastMode}
            onWhatsApp={(date, wave) => setWa({ date, wave })} />}
        {tab === 'search' && <SearchTab board={board} goTo={goTo} openTour={(tourId) => setDrawer({ tourId })} />}
        {tab === 'zaereen' && <ZaereenTab board={board} openTour={(tourId) => setDrawer({ tourId })} />}
        {tab === 'barnamaj' && <BarnamajTab board={board} derived={live} edit={edit} say={say} />}
        {tab === 'cars' && <CarsTab board={board} run={run} say={say} />}
        {tab === 'vajba' && <VajbaTab board={board} run={run} edit={edit} me={me} say={say}
          derived={vajbaOnly ? { waves: board.waves, vajbaByDate: board.vajbaByDate, seatsByLeg: {}, vehicleOfLeg: {} } : live} />}
        {tab === 'accounts' && <Accounts board={board} say={say} goTo={goTo} run={run} me={me} />}
        {tab === 'feedback' && <FeedbackTab board={board} say={say} />}
        {tab === 'settings' && <SettingsTab board={board} run={run} say={say} me={me} />}

        <footer className="foot">
          <span>{t.foot1}</span>
          <span>{t.foot2}</span>
          {board.sync.error && <span className="err">{board.sync.error}</span>}
        </footer>
      </main>

      <nav className="tabbar" aria-label={t.app}>{tabButtons(true)}</nav>
      {drawer && <PeopleDrawer board={board} derived={live} tourId={drawer.tourId} kind={drawer.kind} edit={edit} run={run} onClose={() => setDrawer(null)} />}
      {wa && <WhatsAppDialog board={view} waves={wa.wave ? [wa.wave] : waves} date={wa.date} single={Boolean(wa.wave)} say={say} edit={edit} onClose={() => setWa(null)} />}
      {toast && <div className={cx('toast', toast.error && 'error')} role={toast.error ? 'alert' : 'status'}>{toast.text}</div>}
    </>
  );
}

/** The past days kept on the server, newest first, by month; and any date. */
function PastPicker({ board, selected, onPick, onClose }: { board: Board; selected?: string; onPick: (d: string) => void; onClose: () => void }) {
  const { t, lang } = useT();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const away = (e: MouseEvent) => { if (ref.current && !ref.current.parentElement!.contains(e.target as Node)) onClose(); };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('mousedown', away);
    window.addEventListener('keydown', esc);
    ref.current?.querySelector<HTMLElement>('button, input')?.focus();
    return () => { document.removeEventListener('mousedown', away); window.removeEventListener('keydown', esc); };
  }, [onClose]);
  const dates = [addDays(board.today, -1), ...board.history];
  const months = new Map<string, string[]>();
  for (const d of dates) (months.get(d.slice(0, 7)) ?? months.set(d.slice(0, 7), []).get(d.slice(0, 7))!).push(d);
  const monthName = (m: string) => new Date(m + '-15T12:00:00Z').toLocaleDateString(lang === 'ar' ? 'ar-IQ-u-nu-latn' : 'en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  return (
    <div className="past-pop" role="dialog" aria-label={t.pastDays} ref={ref}>
      <p className="past-help">{t.pastHelp}</p>
      <label className="field"><span>{t.pickDay}</span>
        <input type="date" max={board.today} onChange={(e) => e.target.value && onPick(e.target.value)} />
      </label>
      {!board.history.length && <p className="muted small">{t.noPast}</p>}
      <div className="past-list">
        {[...months].map(([m, ds]) => (
          <div key={m}>
            <h4>{monthName(m)}</h4>
            <div className="past-days">
              {ds.map((d) => {
                const p = dayParts(d, board.today, lang);
                return <button key={d} aria-pressed={d === selected} onClick={() => onPick(d)}><b>{d.slice(8)}</b><small>{p.weekday.slice(0, lang === 'ar' ? 6 : 3)}</small></button>;
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function applyEdit(e: Edits, type: string, key: string, value: any, extra: Record<string, unknown>): Edits {
  const next: Edits = structuredClone(e);
  next.hotels ??= {};
  if (type === 'leg') next.legs[key] = { ...next.legs[key], ...value };
  if (type === 'person') next.people[key] = { ...next.people[key], ...value };
  if (type === 'vehicle') {
    const v = { ...next.vehicles[key], ...value };
    for (const k of Object.keys(v)) if (v[k] === null || v[k] === '') delete v[k];
    next.vehicles[key] = v;
  }
  if (type === 'pin') { if (value) next.pins[key] = value; else delete next.pins[key]; }
  if (type === 'wave') {
    if (!value) delete next.waves[key];
    else {
      const w = { ...next.waves[key], ...value };
      for (const k of Object.keys(w)) if (w[k] === null || w[k] === undefined) delete w[k];
      if (Object.keys(w).length) next.waves[key] = w; else delete next.waves[key];
    }
  }
  if (type === 'hotel') for (const s of key.split(',')) { if (value) next.hotels[s] = value; else delete next.hotels[s]; }
  if (type === 'barnamaj') { next.barnamaj = { ...next.barnamaj }; if (value) next.barnamaj[key] = value; else delete next.barnamaj[key]; }
  if (type === 'tourPhone') { next.tourPhones ??= {}; if (value) next.tourPhones[key] = value; else delete next.tourPhones[key]; }
  if (type === 'reset-wave') {
    delete next.waves[key];
    for (const k of Object.keys(next.vehicles)) if (k.startsWith(key + '#')) delete next.vehicles[k];
    for (const l of (extra.legKeys as string[]) ?? []) delete next.pins[l];
  }
  return next;
}
