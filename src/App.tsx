import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { diffMin, flightKey, liveTime, plan } from '../shared/plan.ts';
import type { Edits, Kind, Wave } from '../shared/types.ts';
import { api, type Board } from './api.ts';
import { BoardTab } from './Board.tsx';
import { CarsTab } from './Cars.tsx';
import { PeopleDrawer, ZaereenTab } from './People.tsx';
import { Ribbon } from './Ribbon.tsx';
import { SettingsTab } from './Settings.tsx';
import { ago, dayLong, dayParts, nowLocal, plural } from './util.ts';
import { VajbaTab } from './Vajba.tsx';

type TabName = 'board' | 'zaereen' | 'cars' | 'vajba' | 'settings';
export type EditFn = (type: string, key: string, value: unknown, extra?: Record<string, unknown>) => void;
export type Derived = ReturnType<typeof plan>;

export default function App() {
  const [board, setBoard] = useState<Board | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const [tab, setTab] = useState<TabName>(() => (localStorage.getItem('tab') as TabName) || 'board');
  const [drawer, setDrawer] = useState<{ tourId: number; kind?: Kind } | null>(null);
  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [, tickClock] = useState(0);
  const version = useRef(0);

  const say = useCallback((text: string, isError = false) => {
    setToast({ text, error: isError });
    window.setTimeout(() => setToast(null), isError ? 6000 : 2600);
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

  const run = useCallback(async (p: Promise<Board>, done?: string) => {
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

  if (!board || !derived) {
    return (
      <div className="wrap">
        <header className="top"><div className="mark"><h1>Najaf Transport</h1></div></header>
        {error ? <div className="empty">The board could not load: {error}. <button className="btn" onClick={load}>Try again</button></div> : <div className="skeleton" />}
      </div>
    );
  }

  const today = board.today;
  const selected = day ?? today;
  const days = [...new Set(board.legs.map((l) => l.date))].filter((d) => d >= today).sort();
  if (!days.includes(today)) days.unshift(today);
  const waves = derived.waves.filter((w) => w.date === selected);
  const lastOk = board.sync.lastOk ?? board.sync.nkerpOk;
  const stale = !lastOk || Date.now() - lastOk > 4 * 60_000;

  return (
    <>
      <div className="wrap">
        <header className="top">
          <div className="mark"><h1>Najaf Transport</h1><span>Arrivals, departures, Karbala and Atraf</span></div>
          <span className={`pulse ${syncing || board.sync.running ? 'busy' : stale ? 'stale' : ''}`} title={board.sync.error || 'NKERP, flights and the Sheet'}>
            <i />{syncing ? 'Syncing…' : stale ? `Last synced ${ago(lastOk)}` : `Synced ${ago(lastOk)}`}
          </span>
          <button className="btn" onClick={syncNow} disabled={syncing}>Sync now</button>
          {board.sync.sheetUrl && <a className="btn" href={board.sync.sheetUrl} target="_blank" rel="noreferrer">Open the Sheet</a>}
        </header>

        <nav className="days" aria-label="Day">
          {days.map((d) => {
            const p = dayParts(d, today);
            const ins = board.legs.filter((l) => l.date === d && l.kind === 'arrival').reduce((a, l) => a + l.pax, 0);
            const outs = board.legs.filter((l) => l.date === d && l.kind === 'departure').reduce((a, l) => a + l.pax, 0);
            return (
              <button key={d} className="day" aria-pressed={d === selected} onClick={() => setDay(d)}>
                <b>{p.name} <span style={{ fontWeight: 400 }}>{p.date}</span></b>
                <small><em className="a" title="Arriving">in {ins}</em><em className="d" title="Leaving">out {outs}</em></small>
              </button>
            );
          })}
        </nav>

        <Ribbon waves={waves} board={board} isToday={selected === today} onPick={(w) => {
          setTab('board');
          window.setTimeout(() => {
            const el = document.getElementById('w-' + w.key);
            el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            el?.classList.add('flash');
            window.setTimeout(() => el?.classList.remove('flash'), 1700);
          }, 30);
        }} />

        <Summary waves={waves} board={board} day={selected} />
        <Needs board={board} derived={derived} day={selected} onOpenTour={(tourId, kind) => setDrawer({ tourId, kind })} />

        <div className="tabs" role="tablist">
          {([['board', 'Board', waves.length], ['zaereen', 'Zaereen', null], ['cars', 'Cars', board.cars.filter((c) => c.date >= today && c.status !== 'Cancelled' && c.status !== 'Done').length],
            ['vajba', 'Vajba', null], ['settings', 'Settings', null]] as [TabName, string, number | null][]).map(([k, label, n]) => (
            <button key={k} role="tab" className="tab" aria-selected={tab === k} onClick={() => setTab(k)}>
              {label}{n ? <span className="count">{n}</span> : null}
            </button>
          ))}
        </div>

        {tab === 'board' && <BoardTab board={board} derived={derived} waves={waves} edit={edit} openTour={(tourId, kind) => setDrawer({ tourId, kind })} />}
        {tab === 'zaereen' && <ZaereenTab board={board} openTour={(tourId) => setDrawer({ tourId })} />}
        {tab === 'cars' && <CarsTab board={board} run={run} say={say} />}
        {tab === 'vajba' && <VajbaTab board={board} derived={derived} run={run} />}
        {tab === 'settings' && <SettingsTab board={board} run={run} />}

        <footer className="foot">
          <span>NKERP and NJF - 26 are read every minute; nothing is written back to either.</span>
          <span>Flight times from the airline schedule via Flightradar24.</span>
          {board.sync.error && <span style={{ color: 'var(--alert)' }}>{board.sync.error}</span>}
        </footer>
      </div>
      {drawer && <PeopleDrawer board={board} derived={derived} tourId={drawer.tourId} kind={drawer.kind} edit={edit} run={run} onClose={() => setDrawer(null)} />}
      {toast && <div className={`toast ${toast.error ? 'error' : ''}`} role="status">{toast.text}</div>}
    </>
  );
}

function Summary({ waves, board, day }: { waves: Wave[]; board: Board; day: string }) {
  const pax = (k: Kind[]) => waves.filter((w) => k.includes(w.kind)).reduce((a, w) => a + w.pax, 0);
  const flights = new Set(waves.filter((w) => w.kind === 'arrival').flatMap((w) => w.flights)).size;
  const count = (t: string) => waves.reduce((a, w) => a + w.vehicles.filter((v) => v.type === t).length, 0);
  const vajba = waves.reduce((a, w) => a + w.vajba, 0);
  const priv = waves.reduce((a, w) => a + w.privatePax, 0);
  const arr = pax(['arrival']), dep = pax(['departure']), kar = pax(['toKarbala', 'fromKarbala']), atr = pax(['atraf1', 'atraf2']);
  if (!waves.length) return <section className="summary"><h2>{dayLong(day, board.today)}</h2><p>No movements in NKERP for this day yet.</p></section>;
  const fleet = [count('bus') && plural(count('bus'), 'bus', 'buses'), count('coaster') && plural(count('coaster'), 'coaster'), count('car') && plural(count('car'), 'car')].filter(Boolean) as string[];
  return (
    <section className="summary">
      <h2>{dayLong(day, board.today)}</h2>
      <p>
        {arr > 0 && <><b className="a">{arr}</b> zaereen arrive{flights ? ` on ${plural(flights, 'flight')}` : ''}</>}
        {arr > 0 && dep > 0 && ' and '}
        {dep > 0 && <><b className="d">{dep}</b> leave</>}
        {(arr > 0 || dep > 0) && '. '}
        {kar > 0 && <><b className="t">{kar}</b> move between Najaf and Karbala{atr ? ', ' : '. '}</>}
        {atr > 0 && <><b className="z">{atr}</b> go on Atraf. </>}
        {fleet.length > 0 && <>That takes {fleet.map((f, i) => <span key={f}>{i ? (i === fleet.length - 1 ? ' and ' : ', ') : ''}<b>{f.split(' ')[0]}</b> {f.split(' ').slice(1).join(' ')}</span>)}, with <b>{vajba}</b> vajba packets</>}
        {priv > 0 && <>; {priv} travel privately</>}.
      </p>
    </section>
  );
}

function Needs({ board, derived, day, onOpenTour }: { board: Board; derived: Derived; day: string; onOpenTour: (t: number, k?: Kind) => void }) {
  const now = nowLocal();
  const items: { key: string; alert?: boolean; num: string; text: React.ReactNode; action?: React.ReactNode }[] = [];
  const seen = new Set<string>();
  for (const l of board.legs) {
    if (!l.flight || (l.date !== day && l.date !== board.today) || `${l.date}T${l.time}` < now.slice(0, 11) + '00:00') continue;
    const f = board.flights[flightKey(l.flight, l.date, l.kind)];
    const live = liveTime(f);
    if (!live) continue;
    const d = diffMin(`${l.date}T${l.time}`, live);
    const k = flightKey(l.flight, l.date, l.kind);
    if (Math.abs(d) < 15 || seen.has(k)) continue;
    seen.add(k);
    const tours = board.legs.filter((x) => x.flight && flightKey(x.flight, x.date, x.kind) === k);
    items.push({ key: k, alert: true, num: `${d > 0 ? '+' : ''}${d}`,
      text: <><b>{l.flight}</b> {l.kind === 'arrival' ? 'lands' : 'leaves'} at <b>{live.slice(11, 16)}</b>, not {l.time} as in NKERP ({dayParts(l.date, board.today).name.toLowerCase()}, {f?.status}). Tours {tours.map((t) => t.short).join(', ')}.</> });
  }
  const fresh = board.legs.filter((l) => l.date >= board.today && board.firstSeen[l.key] && Date.now() - board.firstSeen[l.key] < 12 * 3600_000);
  const byTour = new Map<string, typeof fresh>();
  for (const l of fresh) (byTour.get(l.short) ?? byTour.set(l.short, []).get(l.short)!).push(l);
  if (byTour.size && byTour.size <= 8) for (const [short, ls] of byTour) {
    items.push({ key: 'n' + short, num: 'New', text: <>Tour <b>{short}</b> {ls[0].group} came into NKERP {ago(board.firstSeen[ls[0].key])}: {ls.map((l) => `${l.kind === 'atraf1' ? 'Atraf 1' : l.kind === 'atraf2' ? 'Atraf 2' : l.kind === 'toKarbala' ? 'to Karbala' : l.kind === 'fromKarbala' ? 'from Karbala' : l.kind} ${dayParts(l.date, board.today).name.toLowerCase()} ${l.time}`).join(', ')}.</>,
      action: <button className="btn quiet" onClick={() => onOpenTour(ls[0].tourId)}>Zaereen</button> });
  } else if (byTour.size > 8) items.push({ key: 'new', num: String(byTour.size), text: <>{byTour.size} tours came into NKERP in the last 12 hours. They are on the Board.</> });
  const soon = derived.waves.filter((w) => w.date === board.today && `${w.date}T${w.time}` > now && diffMin(now, `${w.date}T${w.time}`) < 360)
    .flatMap((w) => w.vehicles.filter((v) => !v.driver).map((v) => ({ w, v })));
  if (soon.length) items.push({ key: 'drivers', num: String(soon.length), text: <>{plural(soon.length, 'vehicle')} in the next 6 hours {soon.length === 1 ? 'has' : 'have'} no driver yet.</> });
  if (board.sync.error) items.unshift({ key: 'err', alert: true, num: '!', text: board.sync.error });
  if (!items.length) return null;
  return <section className="needs" aria-label="Needs you">{items.slice(0, 8).map((i) => (
    <div key={i.key} className={`need ${i.alert ? 'alert' : ''}`}><span className="num">{i.num}</span><span>{i.text}</span>{i.action}</div>
  ))}</section>;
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
