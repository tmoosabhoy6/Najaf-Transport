import { useEffect, useMemo, useRef, useState } from 'react';
import { choiceOf } from '../shared/plan.ts';
import { CHOICE_LABEL, KIND_LABEL, KINDS, type Choice, type Kind, type Leg } from '../shared/types.ts';
import { api, type Board } from './api.ts';
import type { Derived, EditFn, Run } from './App.tsx';
import { Icon, kindIcon } from './icons.tsx';
import { ago, dayParts } from './util.ts';

const CHOICES: Choice[] = ['general', 'private', 'none'];

export function PeopleDrawer({ board, derived, tourId, kind, edit, run, onClose }: {
  board: Board; derived: Derived; tourId: number; kind?: Kind; edit: EditFn; run: Run; onClose: () => void;
}) {
  const tour = board.tours[String(tourId)];
  const legs = board.legs.filter((l) => l.tourId === tourId && l.date >= board.today);
  const kinds = KINDS.filter((k) => legs.some((l) => l.kind === k));
  const [active, setActive] = useState<Kind | undefined>(kind && kinds.includes(kind) ? kind : kinds[0]);
  const [loading, setLoading] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const load = async () => { setLoading(true); await run(api.people(tourId)); setLoading(false); };

  // A side sheet over the page: take the focus, keep Tab inside, give the focus back on close.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    panel.current?.querySelector<HTMLElement>('button')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { onClose(); return; }
      if (e.key !== 'Tab' || !panel.current) return;
      const f = [...panel.current.querySelectorAll<HTMLElement>('button:not(:disabled), [href], input, select, textarea')].filter((el) => el.offsetParent !== null);
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = overflow; before?.focus?.(); };
  }, [onClose]);
  useEffect(() => { if (tour && !tour.people?.length) void load(); }, [tourId]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!tour) return null;
  const people = tour.people ?? [];
  const leg = legs.find((l) => l.kind === active);
  const seats = leg ? derived.seatsByLeg[leg.key] : undefined;
  const mismatch = leg && people.length > 0 && people.length !== leg.pax;
  const setAll = (c: Choice) => {
    if (!active) return;
    for (const p of people) if (choiceOf(board.edits, p.id, active) !== c) edit('person', String(p.id), { [active]: c });
  };

  return (
    <>
      <div className="scrim" onClick={onClose} />
      <aside className="drawer" role="dialog" aria-modal="true" aria-label={`Zaereen of tour ${tour.short}`} ref={panel}>
        <header>
          <div>
            <h3>Tour {tour.short}, {tour.group}</h3>
            <p>{tour.leader}, {people.length || tour.pax} zaereen{tour.peopleAt ? `. List read ${ago(tour.peopleAt)}` : ''}</p>
          </div>
          <button className="btn" onClick={onClose}><Icon name="close" size={16} />Close</button>
        </header>
        <div className="body">
          {kinds.length > 0 && (
            <div className="legs" role="group" aria-label="Movement">
              {kinds.map((k) => {
                const l = legs.find((x) => x.kind === k)!;
                const p = dayParts(l.date, board.today);
                return <button key={k} className={`chip k-${k}`} aria-pressed={active === k} onClick={() => setActive(k)}><Icon name={kindIcon(k)} size={16} />{KIND_LABEL[k]}, {p.name} {l.time}</button>;
              })}
            </div>
          )}
          {mismatch && <p className="note">NKERP lists {people.length} zaereen on this tour but {leg!.pax} on this movement, so only part of the group moves. The ticks below are saved, but the seats come from the Private and Not going numbers on the board.</p>}
          {active && seats && (
            <div className="bulk">
              <span><b>{seats.seats}</b> seats in general transport, {seats.privatePax} private, {seats.skipped} not going{seats.infants ? `, ${seats.infants} infants on laps` : ''}</span>
              <span className="right">
                <button className="btn small quiet" onClick={() => setAll('general')}>Everyone general</button>
                {(active === 'atraf1' || active === 'atraf2') && <button className="btn small quiet" onClick={() => setAll('none')}>Nobody goes</button>}
              </span>
            </div>
          )}
          {!people.length && (
            <div className="empty" style={{ margin: 20 }} aria-live="polite">
              {loading ? 'Reading the zaereen list from NKERP…' : 'NKERP did not return a zaereen list for this tour.'}
              {!loading && <div><button className="btn primary" onClick={load}>Try again</button></div>}
            </div>
          )}
          {active && people.map((p) => {
            const c = choiceOf(board.edits, p.id, active);
            return (
              <div key={p.id} className="person">
                <div className="name"><b><span>{p.name}</span>{p.lead && <span className="badge quiet">Leader</span>}</b>
                  <small>ITS {p.its}, {p.gender}{p.age !== undefined ? `, ${p.age}` : ''}{p.infant ? ', infant' : ''}</small></div>
                <span className="seg" role="group" aria-label={`${KIND_LABEL[active]} for ${p.name}`}>
                  {CHOICES.map((x) => (
                    <button key={x} className={x} aria-pressed={c === x} onClick={() => edit('person', String(p.id), { [active]: x })}>{CHOICE_LABEL[x]}</button>
                  ))}
                </span>
              </div>
            );
          })}
          {people.length > 0 && <div style={{ padding: '14px 20px 0' }}><button className="btn small" onClick={load} disabled={loading}><Icon name="sync" size={16} className={loading ? 'spin' : ''} />{loading ? 'Reading NKERP…' : 'Refresh from NKERP'}</button></div>}
        </div>
      </aside>
    </>
  );
}

export function ZaereenTab({ board, openTour }: { board: Board; openTour: (tourId: number) => void }) {
  const [q, setQ] = useState('');
  const tours = useMemo(() => {
    const legs = new Map<number, Leg[]>();
    for (const l of board.legs) if (l.date >= board.today) (legs.get(l.tourId) ?? legs.set(l.tourId, []).get(l.tourId)!).push(l);
    return [...legs.keys()].map((id) => board.tours[String(id)]).filter(Boolean)
      .sort((a, b) => a.short.localeCompare(b.short, undefined, { numeric: true }))
      .map((t) => ({ t, legs: legs.get(t.tourId)!.sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)) }));
  }, [board.legs, board.tours, board.today]);
  const needle = q.trim().toLowerCase();
  const shown = needle ? tours.filter(({ t }) => [t.short, t.group, t.office, t.leader].some((v) => v?.toLowerCase().includes(needle)) ||
    t.people?.some((p) => p.name.toLowerCase().includes(needle) || p.its.includes(needle))) : tours;
  const changed = (id: number) => (board.tours[String(id)]?.people ?? []).filter((p) => Object.values(board.edits.people[String(p.id)] ?? {}).some((c) => c && c !== 'general')).length;
  const dayOf = (date: string) => { const p = dayParts(date, board.today); return p.name === p.weekday ? `${p.weekday} ${p.date.split(' ')[0]}` : p.name; };
  return (
    <>
      <div className="page-head">
        <div>
          <h2>Zaereen</h2>
          <p>{needle ? `${shown.length} of ${tours.length} tours match.` : `${tours.length} tours move from today.`} Open one to mark who travels privately or is not going.</p>
        </div>
        <span className="spacer" />
        <label className="search-wrap">
          <span className="sr">Search zaereen</span>
          <Icon name="search" />
          <input className="search" type="search" placeholder="Tour, group, leader, name or ITS" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
      </div>
      {!shown.length && <div className="empty">{needle ? `Nothing matches “${q.trim()}”. Search by tour number, group, leader, a zair's name or ITS number.` : 'No tours are moving from today. They appear here as soon as NKERP has them.'}</div>}
      {shown.length > 0 && (
        <div className="tourtable">
          <div className="trow head" aria-hidden="true"><span>Tour</span><span>Group and leader</span><span>Zaereen</span><span>Moves</span></div>
          {shown.map(({ t, legs }) => {
            const n = changed(t.tourId);
            return (
              <button key={t.tourId} className="trow" onClick={() => openTour(t.tourId)}>
                <span className="id">{t.short}</span>
                <span className="who"><b>{t.group}</b><small>{t.leader}</small></span>
                <span className="cnt">{t.people ? t.people.length : t.pax}{!t.people && <small>list not read yet</small>}{n > 0 && <small className="warn">{n} not in general</small>}</span>
                <span className="moves">
                  {legs.map((l) => <span key={l.key} className={`move k-${l.kind}`}><Icon name={kindIcon(l.kind)} size={15} /><span className="sr">{KIND_LABEL[l.kind]} </span>{dayOf(l.date)}</span>)}
                </span>
                <Icon name="chevron" size={16} className="go" />
              </button>
            );
          })}
        </div>
      )}
    </>
  );
}
