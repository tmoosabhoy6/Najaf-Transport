import { useEffect, useMemo, useState } from 'react';
import { choiceOf } from '../shared/plan.ts';
import { CHOICE_LABEL, KIND_LABEL, KINDS, type Choice, type Kind } from '../shared/types.ts';
import type { Board } from './api.ts';
import type { Derived, EditFn } from './App.tsx';
import { ago, dayParts } from './util.ts';
import { api } from './api.ts';

const CHOICES: Choice[] = ['general', 'private', 'none'];

export function PeopleDrawer({ board, derived, tourId, kind, edit, run, onClose }: {
  board: Board; derived: Derived; tourId: number; kind?: Kind; edit: EditFn;
  run: (p: Promise<Board>, done?: string) => Promise<boolean>; onClose: () => void;
}) {
  const tour = board.tours[String(tourId)];
  const legs = board.legs.filter((l) => l.tourId === tourId && l.date >= board.today);
  const kinds = KINDS.filter((k) => legs.some((l) => l.kind === k));
  const [active, setActive] = useState<Kind | undefined>(kind && kinds.includes(kind) ? kind : kinds[0]);
  const [loading, setLoading] = useState(false);
  const load = async () => { setLoading(true); await run(api.people(tourId)); setLoading(false); };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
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
      <aside className="drawer" role="dialog" aria-modal="true" aria-label={`Zaereen of tour ${tour.short}`}>
        <header>
          <div>
            <h3>Tour {tour.short}, {tour.group}</h3>
            <p>{tour.leader}, {people.length || tour.pax} zaereen{tour.peopleAt ? `, list read ${ago(tour.peopleAt)}` : ''}</p>
          </div>
          <button className="btn" onClick={onClose}>Close</button>
        </header>
        {kinds.length > 0 && (
          <div className="filters" style={{ padding: '12px 20px 0', marginBottom: 0 }}>
            {kinds.map((k) => {
              const l = legs.find((x) => x.kind === k)!;
              const p = dayParts(l.date, board.today);
              return <button key={k} className={`chip k-${k}`} aria-pressed={active === k} onClick={() => setActive(k)}>{KIND_LABEL[k]}, {p.name} {l.time}</button>;
            })}
          </div>
        )}
        {active && seats && (
          <div className="bulk">
            <span><b className="num" style={{ fontSize: 18, color: 'var(--ink)' }}>{seats.seats}</b> seats in general transport, {seats.privatePax} private, {seats.skipped} not going{seats.infants ? `, ${seats.infants} infants on laps` : ''}</span>
            <span style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
              <button className="btn quiet" onClick={() => setAll('general')}>Everyone general</button>
              {(active === 'atraf1' || active === 'atraf2') && <button className="btn quiet" onClick={() => setAll('none')}>Nobody goes</button>}
            </span>
          </div>
        )}
        {mismatch && <p className="bulk" style={{ color: 'var(--alert)' }}>NKERP lists {people.length} zaereen on this tour but {leg!.pax} on this movement, so it is a part of the group. The ticks below are saved, but the seats come from the Private and Not going numbers on the Board.</p>}
        <div className="body">
          {!people.length && (
            <div className="empty" style={{ margin: 20 }}>
              {loading ? 'Reading the zaereen list from NKERP…' : 'NKERP did not return a zaereen list for this tour.'}
              {!loading && <div style={{ marginTop: 10 }}><button className="btn primary" onClick={load}>Try again</button></div>}
            </div>
          )}
          {active && people.map((p) => {
            const c = choiceOf(board.edits, p.id, active);
            return (
              <div key={p.id} className="person">
                <div className="name"><b>{p.name}{p.lead && <span className="tag">Leader</span>}</b>
                  <small>ITS {p.its}, {p.gender}{p.age !== undefined ? `, ${p.age}` : ''}{p.infant ? ', infant' : ''}</small></div>
                <span className="seg" role="group" aria-label={`${KIND_LABEL[active]} for ${p.name}`}>
                  {CHOICES.map((x) => (
                    <button key={x} className={x} aria-pressed={c === x} onClick={() => edit('person', String(p.id), { [active]: x })}>{CHOICE_LABEL[x]}</button>
                  ))}
                </span>
              </div>
            );
          })}
          {people.length > 0 && <div className="bulk"><button className="btn quiet" onClick={load} disabled={loading}>{loading ? 'Reading NKERP…' : 'Refresh from NKERP'}</button></div>}
        </div>
      </aside>
    </>
  );
}

export function ZaereenTab({ board, openTour }: { board: Board; openTour: (tourId: number) => void }) {
  const [q, setQ] = useState('');
  const tours = useMemo(() => {
    const ids = new Set(board.legs.filter((l) => l.date >= board.today).map((l) => l.tourId));
    return [...ids].map((id) => board.tours[String(id)]).filter(Boolean).sort((a, b) => a.short.localeCompare(b.short, undefined, { numeric: true }));
  }, [board]);
  const needle = q.trim().toLowerCase();
  const shown = needle ? tours.filter((t) => [t.short, t.group, t.office, t.leader].some((v) => v?.toLowerCase().includes(needle)) ||
    t.people?.some((p) => p.name.toLowerCase().includes(needle) || p.its.includes(needle))) : tours;
  const changed = (id: number) => (board.tours[String(id)]?.people ?? []).filter((p) => Object.values(board.edits.people[String(p.id)] ?? {}).some((c) => c && c !== 'general')).length;
  return (
    <>
      <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', marginBottom: 14 }}>
        <input className="search" placeholder="Search tour, group, leader, name or ITS" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search zaereen" />
        <span style={{ color: 'var(--ink-3)', fontSize: 14 }}>{shown.length} tours moving from today. Tap one to mark who travels privately or is not going.</span>
      </div>
      <div className="tourlist">
        {shown.map((t) => {
          const kinds = KINDS.filter((k) => board.legs.some((l) => l.tourId === t.tourId && l.kind === k && l.date >= board.today));
          const n = changed(t.tourId);
          return (
            <button key={t.tourId} className="tourcard" onClick={() => openTour(t.tourId)}>
              <span className="num">{t.short}</span> <b>{t.group}</b>
              <small>{t.leader}</small>
              <small>{t.people ? `${t.people.length} zaereen` : `${t.pax} pax, list not read yet`}{n ? `, ${n} not in general transport` : ''}</small>
              <span className="kinds">{kinds.map((k) => <span key={k} className={`k-${k}`}>{KIND_LABEL[k]}</span>)}</span>
            </button>
          );
        })}
      </div>
    </>
  );
}
