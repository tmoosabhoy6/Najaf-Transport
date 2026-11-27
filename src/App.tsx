import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { plan } from '../shared/plan.ts';
import type { Edits, Kind, Wave } from '../shared/types.ts';
import { api, type Board } from './api.ts';
import { BoardTab } from './Board.tsx';
import { CarsTab } from './Cars.tsx';
import { Icon, Mark, type IconName } from './icons.tsx';
import { waveView } from './live.ts';
import { PeopleDrawer, ZaereenTab } from './People.tsx';
import { Ribbon } from './Ribbon.tsx';
import { SettingsTab } from './Settings.tsx';
import { ago, dayParts } from './util.ts';
import { VajbaTab } from './Vajba.tsx';

type TabName = 'board' | 'zaereen' | 'cars' | 'vajba' | 'settings';
export type EditFn = (type: string, key: string, value: unknown, extra?: Record<string, unknown>) => void;
export type Derived = ReturnType<typeof plan>;
export type Run = (p: Promise<Board>, done?: string) => Promise<boolean>;

const TABS: { key: TabName; label: string; icon: IconName }[] = [
  { key: 'board', label: 'Board', icon: 'board' },
  { key: 'zaereen', label: 'Zaereen', icon: 'zaereen' },
  { key: 'cars', label: 'Cars', icon: 'car' },
  { key: 'vajba', label: 'Vajba', icon: 'vajba' },
  { key: 'settings', label: 'Settings', icon: 'settings' },
];
const savedTab = (): TabName => {
  try { const t = localStorage.getItem('tab') as TabName | null; return t && TABS.some((x) => x.key === t) ? t : 'board'; } catch { return 'board'; }
};

export default function App() {
  const [board, setBoard] = useState<Board | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const [tab, setTab] = useState<TabName>(savedTab);
  const [drawer, setDrawer] = useState<{ tourId: number; kind?: Kind } | null>(null);
  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const [showPast, setShowPast] = useState(false);
  const [, tickClock] = useState(0);
  const version = useRef(0);
  const toastTimer = useRef(0);

  const say = useCallback((text: string, isError = false) => {
    setToast({ text, error: isError });
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), isError ? 6000 : 2600);
  }, []);

  const load = useCallback(async () => {
    const v = version.current;
    try {
      const b = await api.board();
      if (v === version.current) { setBoard(b); setError(null); }
    } catch (e) { setError((e as Error).message); }
  }, []);

  useEffect(() => {
    void load();
    const poll = window.setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 15_000);
    const clock = window.setInterval(() => tickClock((n) => n + 1), 20_000);
    const onVis = () => document.visibilityState === 'visible' && void load();
    document.addEventListener('visibilitychange', onVis);
    return () => { clearInterval(poll); clearInterval(clock); document.removeEventListener('visibilitychange', onVis); };
  }, [load]);
  useEffect(() => { try { localStorage.setItem('tab', tab); } catch { /* private mode */ } }, [tab]);

  /** Apply an edit at once (the planner runs here too), then save it; the Sheet follows within seconds. */
  const edit: EditFn = useCallback((type, key, value, extra = {}) => {
    version.current++;
    setBoard((b) => (b ? { ...b, edits: applyEdit(b.edits, type, key, value, extra) } : b));
    api.edit(type, key, value, extra).then((b) => { version.current++; setBoard(b); }).catch((e) => { say(e.message, true); void load(); });
  }, [load, say]);

  const run: Run = useCallback(async (p, done) => {
    version.current++;
    try { const b = await p; setBoard(b); if (done) say(done); return true; }
    catch (e) { say((e as Error).message, true); return false; }
  }, [say]);

  const syncNow = async () => {
    setSyncing(true);
    await run(api.sync(), 'Synced with NKERP and the Sheet');
    setSyncing(false);
  };

  const derived = useMemo(() => (board ? plan({ legs: board.legs, tours: board.tours, edits: board.edits, settings: board.settings }) : null), [board]);
  const dayTotals = useMemo(() => {
    const t = new Map<string, { ins: number; outs: number }>();
    for (const l of board?.legs ?? []) {
      if (l.kind !== 'arrival' && l.kind !== 'departure') continue;
      const d = t.get(l.date) ?? t.set(l.date, { ins: 0, outs: 0 }).get(l.date)!;
      if (l.kind === 'arrival') d.ins += l.pax; else d.outs += l.pax;
    }
    return t;
  }, [board?.legs]);

  const toggle = useCallback((key: string) => setOpen((s) => { const n = new Set(s); if (n.has(key)) n.delete(key); else n.add(key); return n; }), []);

  if (!board || !derived) {
    return (
      <>
        <header className="masthead">
          <div className="wrap">
            <div className="bar"><div className="brand"><Mark /><h1>Najaf Transport</h1></div></div>
            {!error && <div className="skel" style={{ height: 250, marginBottom: 18 }} />}
          </div>
        </header>
        <main className="wrap" aria-busy={!error}>
          {error
            ? <div className="empty" role="alert">The board could not load: {error}.<div><button className="btn primary" onClick={load}>Try again</button></div></div>
            : <><div className="skel" style={{ height: 34, width: 'min(320px, 70%)', marginBottom: 14 }} /><div className="skel" style={{ height: 360 }} /></>}
        </main>
      </>
    );
  }

  const today = board.today;
  const selected = day ?? today;
  const days = [...new Set(board.legs.map((l) => l.date))].filter((d) => d >= today).sort();
  if (!days.includes(today)) days.unshift(today);
  const waves = derived.waves.filter((w) => w.date === selected);
  const lastOk = board.sync.lastOk ?? board.sync.nkerpOk;
  const stale = !lastOk || Date.now() - lastOk > 4 * 60_000;
  const busy = syncing || board.sync.running;
  const carCount = board.cars.filter((c) => c.date >= today && c.status !== 'Cancelled' && c.status !== 'Done').length;
  const counts: Partial<Record<TabName, number>> = { cars: carCount };

  /** Bring one pick-up into view on the board, opened. */
  const reveal = (w: Wave) => {
    setTab('board');
    if (w.date !== selected) setDay(w.date);
    if (waveView(w, board).past) setShowPast(true);
    setOpen((s) => new Set(s).add(w.key));
    window.setTimeout(() => {
      const el = document.getElementById('w-' + w.key);
      if (!el) return;
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      el.classList.add('flash');
      window.setTimeout(() => el.classList.remove('flash'), 1900);
      el.querySelector<HTMLElement>('.mv-head')?.focus({ preventScroll: true });
    }, 60);
  };
  const go = (k: TabName) => { setTab(k); window.scrollTo({ top: 0 }); };
  const tabButtons = (withIcons: boolean) => TABS.map((t) => (
    <button key={t.key} aria-current={tab === t.key ? 'page' : undefined} onClick={() => go(t.key)}>
      {withIcons && <Icon name={t.icon} size={22} />}
      {t.label}{counts[t.key] ? <span className="count" aria-label={`${counts[t.key]} open`}>{counts[t.key]}</span> : null}
    </button>
  ));

  return (
    <>
      <a className="skip" href="#main">Skip to {tab === 'board' ? 'the timetable' : 'the page'}</a>
      <header className="masthead">
        <div className="wrap">
          <div className="bar">
            <div className="brand"><Mark /><h1>Najaf Transport</h1></div>
            <nav className="nav" aria-label="Sections">{tabButtons(false)}</nav>
            <div className="sync">
              <span className={`pulse ${busy ? 'busy' : stale ? 'stale' : ''}`} role="status" title={board.sync.error || 'NKERP, flights and the Sheet'}>
                <i /><span>{syncing ? 'Syncing…' : stale ? `Last synced ${ago(lastOk)}` : `Synced ${ago(lastOk)}`}</span>
              </span>
              <button className="btn sky" onClick={syncNow} disabled={syncing} aria-label="Sync now"><Icon name="sync" className={syncing ? 'spin' : ''} /><span>Sync now</span></button>
              {board.sync.sheetUrl && <a className="btn sky" href={board.sync.sheetUrl} target="_blank" rel="noreferrer" aria-label="Open the Sheet"><Icon name="sheet" /><span>Open the Sheet</span></a>}
            </div>
          </div>

          {tab === 'board' && (
            <>
              <div className="days" role="group" aria-label="Day">
                {days.map((d) => {
                  const p = dayParts(d, today);
                  const t = dayTotals.get(d) ?? { ins: 0, outs: 0 };
                  return (
                    <button key={d} className="day" aria-pressed={d === selected} onClick={() => setDay(d)}>
                      <b>{p.name} <span>{p.date}</span></b>
                      <small><span title="Arriving"><b>{t.ins}</b> in</span><span title="Leaving"><b>{t.outs}</b> out</span></small>
                    </button>
                  );
                })}
              </div>
              <Ribbon waves={waves} board={board} date={selected} isToday={selected === today} onPick={reveal} />
            </>
          )}
        </div>
      </header>

      <main className="wrap" id="main" tabIndex={-1}>
        {tab === 'board' && <BoardTab board={board} derived={derived} day={selected} waves={waves} edit={edit} openTour={(tourId, kind) => setDrawer({ tourId, kind })}
          open={open} toggle={toggle} showPast={showPast} setShowPast={setShowPast} reveal={reveal} />}
        {tab === 'zaereen' && <ZaereenTab board={board} openTour={(tourId) => setDrawer({ tourId })} />}
        {tab === 'cars' && <CarsTab board={board} run={run} say={say} />}
        {tab === 'vajba' && <VajbaTab board={board} derived={derived} run={run} />}
        {tab === 'settings' && <SettingsTab board={board} run={run} />}

        <footer className="foot">
          <span>NKERP and NJF - 26 are read every minute; nothing is written back to either.</span>
          <span>Flight times from the airline schedule via Flightradar24.</span>
          {board.sync.error && <span className="err">{board.sync.error}</span>}
        </footer>
      </main>

      <nav className="tabbar" aria-label="Sections">{tabButtons(true)}</nav>
      {drawer && <PeopleDrawer board={board} derived={derived} tourId={drawer.tourId} kind={drawer.kind} edit={edit} run={run} onClose={() => setDrawer(null)} />}
      {toast && <div className={`toast ${toast.error ? 'error' : ''}`} role={toast.error ? 'alert' : 'status'}>{toast.text}</div>}
    </>
  );
}

function applyEdit(e: Edits, type: string, key: string, value: any, extra: Record<string, unknown>): Edits {
  const next: Edits = structuredClone(e);
  if (type === 'leg') next.legs[key] = { ...next.legs[key], ...value };
  if (type === 'person') next.people[key] = { ...next.people[key], ...value };
  if (type === 'vehicle') next.vehicles[key] = { ...next.vehicles[key], ...value };
  if (type === 'pin') { if (value) next.pins[key] = value; else delete next.pins[key]; }
  if (type === 'wave') { if (value) next.waves[key] = value; else delete next.waves[key]; }
  if (type === 'reset-wave') {
    delete next.waves[key];
    for (const k of Object.keys(next.vehicles)) if (k.startsWith(key + '#')) delete next.vehicles[k];
    for (const l of (extra.legKeys as string[]) ?? []) delete next.pins[l];
  }
  return next;
}
