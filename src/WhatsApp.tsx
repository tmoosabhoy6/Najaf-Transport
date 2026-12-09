import { useEffect, useMemo, useRef, useState } from 'react';
import { dayMessage, waLink, waNumber, waveMessage, zaereenMessage, type Lang } from '../shared/messages.ts';
import type { Leg, Wave } from '../shared/types.ts';
import type { Board } from './api.ts';
import type { EditFn, Say } from './App.tsx';
import { useT } from './i18n.ts';
import { Icon } from './icons.tsx';
import { Band } from './Login.tsx';
import { cx } from './util.ts';

interface Who { key: string; label: string; sub?: string; phone: string }
type Audience = 'staff' | 'zaereen';

/**
 * Send one pick-up or the whole day: to its drivers and staff (the plan), or to the zaereen (each tour's arrival / departure
 * list: when to be ready, flight, vehicle and driver, hotel, names). Opens WhatsApp, or copies.
 */
export function WhatsAppDialog({ board, waves, date, single, say, edit, onClose }: {
  board: Board; waves: Wave[]; date: string; single: boolean; say: Say; edit: EditFn; onClose: () => void;
}) {
  const { t, lang } = useT();
  const s = board.settings;
  const [msgLang, setMsgLang] = useState<Lang>(s.whatsapp.lang ?? lang);
  const [audience, setAudience] = useState<Audience>('staff');
  const ctx = useMemo(() => ({ legs: board.legs, settings: s, hotels: board.edits.hotels ?? {} }), [board.legs, s, board.edits.hotels]);

  // the tours on these pick-ups, by tour number
  const tours = useMemo(() => {
    const byKey = new Map(board.legs.map((l) => [l.key, l]));
    const seen = new Map<number, Leg>();
    for (const w of waves) for (const k of w.legKeys) { const l = byKey.get(k); if (l && !seen.has(l.tourId)) seen.set(l.tourId, l); }
    return [...seen.values()].sort((a, b) => a.short.localeCompare(b.short, undefined, { numeric: true }));
  }, [board.legs, waves]);
  const [tourId, setTourId] = useState<number | undefined>(tours[0]?.tourId);
  const tour = tours.find((x) => x.tourId === tourId) ?? tours[0];

  const built = audience === 'staff'
    ? (single ? waveMessage(waves[0], ctx, msgLang) : dayMessage(date, waves, ctx, msgLang))
    : tour ? zaereenMessage(tour.tourId, waves, { ...ctx, tours: board.tours, edits: board.edits }, msgLang) : '';
  const [text, setText] = useState(built);
  useEffect(() => setText(built), [built]);

  const people: Who[] = [];
  if (audience === 'staff') {
    const drivers = new Map<string, Who>();
    for (const w of waves) for (const v of w.vehicles) if (v.driverPhone && waNumber(v.driverPhone)) drivers.set(waNumber(v.driverPhone), { key: 'd' + v.driverPhone, label: v.driver || v.driverPhone, sub: t.driver, phone: v.driverPhone });
    people.push(...[...drivers.values()].slice(0, single ? 12 : 6));
    for (const c of s.contacts) if (c.phone) people.push({ key: 'c' + c.id, label: c.name, sub: c.role || t.staff, phone: c.phone });
  } else if (tour) {
    const saved = board.edits.tourPhones?.[tour.short];
    if (saved) people.push({ key: 'g' + tour.short, label: t.groupWa, sub: saved, phone: saved });
    const zaereen = board.tours[String(tour.tourId)]?.people ?? [];
    for (const p of [...zaereen].sort((a, b) => Number(b.lead) - Number(a.lead))) {
      if (p.phone && waNumber(p.phone)) people.push({ key: 'p' + p.id, label: p.lead ? t.leaderWa(p.name) : p.name, sub: p.lead ? p.phone : `${t.zairWa} · ${p.phone}`, phone: p.phone });
    }
  }
  people.push({ key: 'any', label: t.waChoose, phone: '' });
  const [to, setTo] = useState(people[0].key);
  useEffect(() => setTo(people[0].key), [audience, tour?.tourId]); // eslint-disable-line react-hooks/exhaustive-deps
  const who = people.find((p) => p.key === to) ?? people[people.length - 1];

  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.querySelector<HTMLElement>('button')?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = overflow; before?.focus?.(); };
  }, [onClose]);
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); say(t.copied); } catch { say(t.copyFail, true); }
  };
  const title = audience === 'zaereen' ? t.waTitleZ : single ? t.waTitleWave : t.waTitleDay;

  return (
    <div className="modal-wrap" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal wa-modal" role="dialog" aria-modal="true" aria-label={title} ref={box}>
        <header className="modal-head">
          <span className="wa-dot"><Icon name="whatsapp" size={20} /></span>
          <h3>{title}</h3>
          <button className="btn quiet icon-btn" onClick={onClose} aria-label={t.close}><Icon name="close" /></button>
        </header>
        <Band height={12} />
        <div className="modal-body wa-body">
          <div className="wa-side">
            <div className="field-label">{t.waFor}</div>
            <div className="seg two" role="group" aria-label={t.waFor}>
              <button aria-pressed={audience === 'staff'} onClick={() => setAudience('staff')}>{t.waForStaff}</button>
              <button aria-pressed={audience === 'zaereen'} onClick={() => setAudience('zaereen')}>{t.waForZaereen}</button>
            </div>
            <div className="field-label" style={{ marginTop: 16 }}>{t.waLang}</div>
            <div className="seg two" role="group" aria-label={t.waLang}>
              <button aria-pressed={msgLang === 'en'} onClick={() => setMsgLang('en')}>English</button>
              <button aria-pressed={msgLang === 'ar'} onClick={() => setMsgLang('ar')}>العربية</button>
            </div>
            {audience === 'zaereen' && (
              tours.length ? <>
                <label className="field" style={{ marginTop: 16 }}><span>{t.waToursPick}</span>
                  <select value={tour?.tourId} onChange={(e) => setTourId(Number(e.target.value))}>
                    {tours.map((l) => <option key={l.tourId} value={l.tourId}>{l.short} · {l.group} ({board.tours[String(l.tourId)]?.people?.length ?? l.pax})</option>)}
                  </select>
                </label>
                {tour && <TourPhone key={tour.short} short={tour.short} value={board.edits.tourPhones?.[tour.short] ?? ''} edit={edit} say={say} />}
              </> : <p className="muted small" style={{ marginTop: 16 }}>{t.noTours}</p>
            )}
            <div className="field-label" style={{ marginTop: 16 }}>{t.waTo}</div>
            <div className="wa-people" role="radiogroup" aria-label={t.waTo}>
              {people.map((p) => (
                <button key={p.key} role="radio" aria-checked={to === p.key} className={cx('wa-person', to === p.key && 'on')} onClick={() => setTo(p.key)}>
                  <b>{p.label}</b>{p.sub && <small dir={p.sub === p.phone ? 'ltr' : undefined}>{p.sub}</small>}
                </button>
              ))}
            </div>
            {audience === 'zaereen' && <p className="muted small" style={{ marginTop: 10 }}>{t.zHelpSend}</p>}
          </div>
          <div className="wa-main">
            <textarea className="wa-text" value={text} onChange={(e) => setText(e.target.value)} dir={msgLang === 'ar' ? 'rtl' : 'ltr'} aria-label={t.waEdit} spellCheck={false} />
            <p className="muted small">{t.waEdit}</p>
          </div>
        </div>
        <footer className="modal-foot">
          <button className="btn" onClick={copy} disabled={!text}><Icon name="copy" size={16} />{t.waCopy}</button>
          <a className="btn wa solid" href={waLink(who.phone, text)} target="_blank" rel="noreferrer" onClick={() => window.setTimeout(onClose, 300)}>
            <Icon name="whatsapp" size={17} />{t.waOpen}{who.phone ? <span className="wa-to">· {who.label}</span> : null}
          </a>
        </footer>
      </div>
    </div>
  );
}

/** The WhatsApp number of a tour's leader or group, typed once and kept for the tour. */
function TourPhone({ short, value, edit, say }: { short: string; value: string; edit: EditFn; say: Say }) {
  const { t } = useT();
  const [v, setV] = useState(value);
  const keep = () => { if (v.trim() === value) return; edit('tourPhone', short, v.trim()); say(t.tourPhoneSaved); };
  return (
    <label className="field" style={{ marginTop: 12 }}><span>{t.tourPhone}</span>
      <span className="row-actions" style={{ flexWrap: 'nowrap' }}>
        <input dir="ltr" inputMode="tel" value={v} placeholder={t.tourPhonePh} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && keep()} autoComplete="off" />
        {v.trim() !== value && <button type="button" className="btn small" onClick={keep}>{t.tourPhoneSave}</button>}
      </span>
    </label>
  );
}
