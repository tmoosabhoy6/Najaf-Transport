import { useEffect, useMemo, useRef, useState } from 'react';
import { choiceOf } from '../shared/plan.ts';
import { fold, queryWords } from '../shared/search.ts';
import { KINDS, type Choice, type Kind, type Leg, type Person } from '../shared/types.ts';
import { api, type Board } from './api.ts';
import type { Derived, EditFn, Run } from './App.tsx';
import { useT } from './i18n.ts';
import { Icon, kindIcon } from './icons.tsx';
import { ago, cx, dayParts } from './util.ts';

const CHOICES: Choice[] = ['general', 'private', 'none'];

export function PeopleDrawer({ board, derived, tourId, kind, edit, run, onClose }: {
  board: Board; derived: Derived; tourId: number; kind?: Kind; edit: EditFn; run: Run; onClose: () => void;
}) {
  const { t, lang } = useT();
  const tour = board.tours[String(tourId)];
  const legs = board.legs.filter((l) => l.tourId === tourId && l.date >= board.today);
  const kinds = KINDS.filter((k) => legs.some((l) => l.kind === k));
  const [active, setActive] = useState<Kind | undefined>(kind && kinds.includes(kind) ? kind : kinds[0]);
  const [loading, setLoading] = useState(false);
  const [mode, setMode] = useState<'grid' | 'list'>('grid');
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
      <aside className="drawer" role="dialog" aria-modal="true" aria-label={t.zOf(tour.short, tour.group)} ref={panel}>
        <header>
          <div>
            <h3>{t.zOf(tour.short, tour.group)}</h3>
            <p>{t.zMeta(tour.leader, people.length || tour.pax, tour.peopleAt ? ago(tour.peopleAt, lang) : undefined)}</p>
          </div>
          <button className="btn" onClick={onClose}><Icon name="close" size={16} />{t.close}</button>
        </header>
        <div className="body">
          {kinds.length > 0 && people.length > 0 && (
            <div className="zmode">
              <div className="seg two" role="group" aria-label={t.whoTravels}>
                <button aria-pressed={mode === 'grid'} onClick={() => setMode('grid')}>{t.whoTravels}</button>
                <button aria-pressed={mode === 'list'} onClick={() => setMode('list')}>{t.byMovement}</button>
              </div>
            </div>
          )}
          {mode === 'grid' && kinds.length > 0 && people.length > 0 && (
            <CrossGrid board={board} legs={legs} kinds={kinds} people={people} edit={edit} />
          )}
          {mode === 'list' && <>
          {kinds.length > 0 && (
            <div className="legs" role="group" aria-label={t.toursHead}>
              {kinds.map((k) => {
                const l = legs.find((x) => x.kind === k)!;
                const p = dayParts(l.date, board.today, lang);
                return <button key={k} className={`chip k-${k}`} aria-pressed={active === k} onClick={() => setActive(k)}><Icon name={kindIcon(k)} size={16} />{t.kind[k]}, {p.name} {l.time}</button>;
              })}
            </div>
          )}
          {mismatch && <p className="note">{t.partly(people.length, leg!.pax)}</p>}
          {active && seats && (
            <div className="bulk">
              <span>{t.bulk(seats.seats, seats.privatePax, seats.skipped, seats.infants)}</span>
              <span className="right">
                <button className="btn small quiet" onClick={() => setAll('general')}>{t.allGeneral}</button>
                {(active === 'atraf1' || active === 'atraf2') && <button className="btn small quiet" onClick={() => setAll('none')}>{t.nobody}</button>}
              </span>
            </div>
          )}
          {active && people.map((p) => {
            const c = choiceOf(board.edits, p.id, active);
            return (
              <div key={p.id} className="person">
                <div className="name"><b><span>{p.name}</span>{p.lead && <span className="badge quiet">{t.leaderBadge}</span>}</b>
                  <small><span dir="ltr">ITS {p.its}</span>, {p.gender}{p.age !== undefined ? `, ${p.age}` : ''}{p.infant ? `, ${t.infant}` : ''}</small></div>
                <span className="seg" role="group" aria-label={`${t.kind[active]}: ${p.name}`}>
                  {CHOICES.map((x) => (
                    <button key={x} className={x} aria-pressed={c === x} onClick={() => edit('person', String(p.id), { [active]: x })}>{t.choice[x]}</button>
                  ))}
                </span>
              </div>
            );
          })}
          </>}
          {!people.length && (
            <div className="empty" style={{ margin: 20 }} aria-live="polite">
              {loading ? t.reading : t.noList}
              {!loading && <div><button className="btn primary" onClick={load}>{t.tryAgain}</button></div>}
            </div>
          )}
          {people.length > 0 && <div style={{ padding: '14px 20px 0' }}><button className="btn small" onClick={load} disabled={loading}><Icon name="sync" size={16} className={loading ? 'spin' : ''} />{loading ? t.readingShort : t.refresh}</button></div>}
        </div>
      </aside>
    </>
  );
}

/**
 * Every zair of the tour against every movement it has: a box per movement, crossed out (✕) when the zair will not travel
 * on it. Crossed zaereen get no seat and no vajba, and are listed apart in the message to the zaereen.
 */
function CrossGrid({ board, legs, kinds, people, edit }: { board: Board; legs: Leg[]; kinds: Kind[]; people: Person[]; edit: EditFn }) {
  const { t, lang } = useT();
  const set = (k: Kind, c: Choice, who: Person[]) => { for (const p of who) if (choiceOf(board.edits, p.id, k) !== c) edit('person', String(p.id), { [k]: c }); };
  return (
    <div className="cross">
      <p className="cross-help">{t.crossHelp}</p>
      <div className="cross-scroll">
        <table className="cross-grid">
          <thead>
            <tr>
              <th scope="col" className="nm">{t.zaereen} <small>{people.length}</small></th>
              {kinds.map((k) => {
                const l = legs.find((x) => x.kind === k)!;
                const p = dayParts(l.date, board.today, lang);
                const off = people.filter((x) => choiceOf(board.edits, x.id, k) === 'none').length;
                const partly = people.length !== l.pax;
                return (
                  <th key={k} scope="col" className={`k-${k}`}>
                    <span className="kh"><Icon name={kindIcon(k)} size={15} />{t.kind[k]}</span>
                    <small>{p.name} {l.time}</small>
                    {partly && <small className="warn" title={t.partlyCol}>!</small>}
                    <button className="linkish small" onClick={() => set(k, off === people.length ? 'general' : 'none', people)}>
                      {off === people.length ? t.clearAll : off ? t.crossed(off) : t.crossAll}
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {people.map((p) => (
              <tr key={p.id}>
                <th scope="row" className="nm">
                  <b>{p.name}</b>{p.lead && <span className="badge quiet">{t.leaderBadge}</span>}
                  <small dir="ltr">{p.its}{p.infant ? ` · ${t.infant}` : ''}</small>
                </th>
                {kinds.map((k) => {
                  const c = choiceOf(board.edits, p.id, k);
                  return (
                    <td key={k}>
                      <button className={cx('xbox', c)} aria-pressed={c === 'none'} aria-label={`${p.name}, ${t.kind[k]}: ${c === 'none' ? t.notTravelling : c === 'private' ? t.choice.private : t.travels}`}
                        title={c === 'none' ? t.notTravelling : c === 'private' ? t.choice.private : t.travels}
                        onClick={() => edit('person', String(p.id), { [k]: c === 'none' ? 'general' : 'none' })}>
                        {c === 'none' ? <Icon name="close" size={18} /> : c === 'private' ? t.privShort : null}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function ZaereenTab({ board, openTour }: { board: Board; openTour: (tourId: number) => void }) {
  const { t: tr, lang } = useT();
  const [q, setQ] = useState('');
  const tours = useMemo(() => {
    const legs = new Map<number, Leg[]>();
    for (const l of board.legs) if (l.date >= board.today) (legs.get(l.tourId) ?? legs.set(l.tourId, []).get(l.tourId)!).push(l);
    return [...legs.keys()].map((id) => board.tours[String(id)]).filter(Boolean)
      .sort((a, b) => a.short.localeCompare(b.short, undefined, { numeric: true }))
      .map((t) => ({ t, legs: legs.get(t.tourId)!.sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)) }));
  }, [board.legs, board.tours, board.today]);
  const needle = q.trim();
  const words = needle ? queryWords(needle) : [];
  // every word must match the tour, or one zair in it, by name or ITS
  const shown = words.length ? tours.filter(({ t }) => {
    const hay = fold([t.short, t.tourId, t.ref, t.group, t.office, t.leader].filter(Boolean).join(' | '));
    return words.every((w) => hay.includes(w)) || (t.people ?? []).some((p) => { const n = fold(p.name); return words.every((w) => n.includes(w) || String(p.its).startsWith(w)); });
  }) : tours;
  const changed = (id: number) => (board.tours[String(id)]?.people ?? []).filter((p) => Object.values(board.edits.people[String(p.id)] ?? {}).some((c) => c && c !== 'general')).length;
  const dayOf = (date: string) => { const p = dayParts(date, board.today, lang); return p.name === p.weekday ? `${p.weekday} ${p.date.split(' ')[0]}` : p.name; };
  return (
    <>
      <div className="page-head">
        <div>
          <h2>{tr.zTitle}</h2>
          <p>{tr.zCount(shown.length, tours.length, Boolean(needle))} {tr.zHelp}</p>
        </div>
        <span className="spacer" />
        <label className="search-wrap">
          <span className="sr">{tr.zSearch}</span>
          <Icon name="search" />
          <input className="search" type="search" placeholder={tr.zSearch} value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
      </div>
      {!shown.length && <div className="empty">{needle ? tr.zNoMatch(q.trim()) : tr.zNone}</div>}
      {shown.length > 0 && (
        <div className="tourtable">
          <div className="trow head" aria-hidden="true">{tr.zHead.map((h) => <span key={h}>{h}</span>)}</div>
          {shown.map(({ t, legs }) => {
            const n = changed(t.tourId);
            return (
              <button key={t.tourId} className="trow" onClick={() => openTour(t.tourId)}>
                <span className="id" dir="ltr">{t.short}</span>
                <span className="who"><b>{t.group}</b><small>{t.leader}</small></span>
                <span className="cnt">{t.people ? t.people.length : t.pax}{!t.people && <small>{tr.notRead}</small>}{n > 0 && <small className="warn">{tr.notGeneral(n)}</small>}</span>
                <span className="moves">
                  {legs.map((l) => <span key={l.key} className={`move k-${l.kind}`}><Icon name={kindIcon(l.kind)} size={15} /><span className="sr">{tr.kind[l.kind]} </span>{dayOf(l.date)}</span>)}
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
