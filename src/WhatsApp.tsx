import { useEffect, useMemo, useRef, useState } from 'react';
import { dayMessage, waLink, waNumber, waveMessage, type Lang } from '../shared/messages.ts';
import type { Wave } from '../shared/types.ts';
import type { Board } from './api.ts';
import type { Say } from './App.tsx';
import { useT } from './i18n.ts';
import { Icon } from './icons.tsx';
import { Band } from './Login.tsx';
import { cx } from './util.ts';

interface Who { key: string; label: string; sub?: string; phone: string }

/** Send one pick-up (to its drivers and staff) or the whole day (to the desk and KGS staff): open WhatsApp, or copy. */
export function WhatsAppDialog({ board, waves, date, single, say, onClose }: { board: Board; waves: Wave[]; date: string; single: boolean; say: Say; onClose: () => void }) {
  const { t, lang } = useT();
  const s = board.settings;
  const [msgLang, setMsgLang] = useState<Lang>(s.whatsapp.lang ?? lang);
  const ctx = useMemo(() => ({ legs: board.legs, settings: s, hotels: board.edits.hotels ?? {} }), [board.legs, s, board.edits.hotels]);
  const built = single ? waveMessage(waves[0], ctx, msgLang) : dayMessage(date, waves, ctx, msgLang);
  const [text, setText] = useState(built);
  useEffect(() => setText(built), [built]);

  const people: Who[] = [];
  if (s.whatsapp.number) people.push({ key: 'desk', label: t.waDefault, sub: s.whatsapp.number, phone: s.whatsapp.number });
  const drivers = new Map<string, Who>();
  for (const w of waves) for (const v of w.vehicles) if (v.driverPhone && waNumber(v.driverPhone)) drivers.set(waNumber(v.driverPhone), { key: 'd' + v.driverPhone, label: v.driver || v.driverPhone, sub: t.driver, phone: v.driverPhone });
  people.push(...[...drivers.values()].slice(0, single ? 12 : 6));
  for (const c of s.contacts) if (c.phone) people.push({ key: 'c' + c.id, label: c.name, sub: c.role || t.staff, phone: c.phone });
  people.push({ key: 'any', label: t.waChoose, phone: '' });
  const [to, setTo] = useState(people[0].key);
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

  return (
    <div className="modal-wrap" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal wa-modal" role="dialog" aria-modal="true" aria-label={single ? t.waTitleWave : t.waTitleDay} ref={box}>
        <header className="modal-head">
          <span className="wa-dot"><Icon name="whatsapp" size={20} /></span>
          <h3>{single ? t.waTitleWave : t.waTitleDay}</h3>
          <button className="btn quiet icon-btn" onClick={onClose} aria-label={t.close}><Icon name="close" /></button>
        </header>
        <Band height={12} />
        <div className="modal-body wa-body">
          <div className="wa-side">
            <div className="field-label">{t.waLang}</div>
            <div className="seg two" role="group" aria-label={t.waLang}>
              <button aria-pressed={msgLang === 'en'} onClick={() => setMsgLang('en')}>English</button>
              <button aria-pressed={msgLang === 'ar'} onClick={() => setMsgLang('ar')}>العربية</button>
            </div>
            <div className="field-label" style={{ marginTop: 16 }}>{t.waTo}</div>
            <div className="wa-people" role="radiogroup" aria-label={t.waTo}>
              {people.map((p) => (
                <button key={p.key} role="radio" aria-checked={to === p.key} className={cx('wa-person', to === p.key && 'on')} onClick={() => setTo(p.key)}>
                  <b>{p.label}</b>{p.sub && <small dir={p.sub === p.phone ? 'ltr' : undefined}>{p.sub}</small>}
                </button>
              ))}
            </div>
            {!s.whatsapp.number && <p className="muted small" style={{ marginTop: 10 }}>{t.waNoNumber}</p>}
          </div>
          <div className="wa-main">
            <textarea className="wa-text" value={text} onChange={(e) => setText(e.target.value)} dir={msgLang === 'ar' ? 'rtl' : 'ltr'} aria-label={t.waEdit} spellCheck={false} />
            <p className="muted small">{t.waEdit}</p>
          </div>
        </div>
        <footer className="modal-foot">
          <button className="btn" onClick={copy}><Icon name="copy" size={16} />{t.waCopy}</button>
          <a className="btn wa solid" href={waLink(who.phone, text)} target="_blank" rel="noreferrer" onClick={() => window.setTimeout(onClose, 300)}>
            <Icon name="whatsapp" size={17} />{t.waOpen}{who.phone ? <span className="wa-to">· {who.label}</span> : null}
          </a>
        </footer>
      </div>
    </div>
  );
}
