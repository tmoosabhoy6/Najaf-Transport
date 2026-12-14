import { useEffect, useMemo, useRef, useState } from 'react';
import { barnamajCards, barnamajText } from '../shared/barnamaj.ts';
import type { Lang } from '../shared/messages.ts';
import type { BarnamajDay, BarnamajNotice } from '../shared/types.ts';
import type { Board } from './api.ts';
import type { Derived, EditFn, Say } from './App.tsx';
import { drawBarnamaj, pngOf } from './barnamajImage.ts';
import { useT } from './i18n.ts';
import { Icon } from './icons.tsx';
import { waveView } from './live.ts';
import { cx, dayParts } from './util.ts';

/**
 * The departure barnamaj: the day's departing flights (transport, time to leave Najaf, groups and pax) and the desk's notices,
 * drawn as one picture to send to every zaereen on WhatsApp. What the desk types is kept for the day and shared by the desk.
 */
export function BarnamajTab({ board, derived, edit, say }: { board: Board; derived: Derived; edit: EditFn; say: Say }) {
  const { t, lang } = useT();
  const [msgLang, setMsgLang] = useState<Lang>(board.settings.whatsapp.lang ?? lang);

  // the days with departures from today on; the first one still to leave is chosen first
  const departures = derived.waves.filter((w) => w.kind === 'departure' && w.date >= board.today);
  const dates = [...new Set(departures.map((w) => w.date))].sort();
  const first = departures.filter((w) => !waveView(w, board).past).map((w) => w.date).sort()[0] ?? dates[0] ?? board.today;
  const [date, setDate] = useState(first);
  if (!dates.includes(date)) dates.unshift(date);

  const stored = board.edits.barnamaj?.[date];
  const [draft, setDraft] = useState<BarnamajDay>(stored ?? {});
  const editor = useRef<HTMLDivElement>(null);
  const storedJson = JSON.stringify(stored ?? {});
  // take what the server holds unless someone is typing here
  useEffect(() => {
    if (editor.current?.contains(document.activeElement)) return;
    setDraft(JSON.parse(storedJson));
  }, [storedJson, date]);

  const save = (next: BarnamajDay) => {
    setDraft(next);
    if (JSON.stringify(next) === storedJson) return;
    edit('barnamaj', date, Object.keys(next.cards ?? {}).length || next.notices?.length ? next : null);
  };
  const setCard = (key: string, patch: Partial<{ transport: string; time: string; hide: boolean }>, keep = true) => {
    const cards = { ...draft.cards };
    const c = { ...cards[key], ...patch };
    for (const k of Object.keys(c) as (keyof typeof c)[]) if (!c[k]) delete c[k];
    if (Object.keys(c).length) cards[key] = c; else delete cards[key];
    const next = { ...draft, cards };
    if (keep) save(next); else setDraft(next);
  };
  const notices = draft.notices ?? [];
  const setNotices = (list: BarnamajNotice[], keep = true) => (keep ? save : setDraft)({ ...draft, notices: list });

  const cards = useMemo(() => barnamajCards({
    date, today: board.today, waves: derived.waves, legs: board.legs, seatsByLeg: derived.seatsByLeg, settings: board.settings, day: draft, lang: msgLang,
    when: (w) => { const v = waveView(w, board); return { flightAt: v.at, pickup: v.pickup }; },
  }), [date, board, derived, draft, msgLang]);
  const shown = cards.filter((c) => !c.hide);
  const live = notices.filter((n) => n.title.trim() || n.text.trim());
  const empty = !shown.length && !live.length;
  const text = barnamajText(date, cards, notices, msgLang);

  // the picture, redrawn a moment after the last change
  const [png, setPng] = useState<{ url: string; blob: Blob } | null>(null);
  const [drawing, setDrawing] = useState(false);
  const picKey = JSON.stringify({ date, msgLang, shown, live });
  useEffect(() => {
    if (empty) { setPng(null); return; }
    let gone = false;
    setDrawing(true);
    const timer = window.setTimeout(async () => {
      try {
        const blob = await pngOf(await drawBarnamaj({ date, lang: msgLang, cards: shown, notices: live }));
        if (!gone) setPng((old) => { if (old) URL.revokeObjectURL(old.url); return { url: URL.createObjectURL(blob), blob }; });
      } catch (e) { if (!gone) say((e as Error).message, true); }
      if (!gone) setDrawing(false);
    }, 250);
    return () => { gone = true; window.clearTimeout(timer); };
  }, [picKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const fileName = `najaf-barnamaj-${date}.png`;
  const file = png ? new File([png.blob], fileName, { type: 'image/png' }) : null;
  const canShare = Boolean(file && navigator.canShare?.({ files: [file] }));
  const share = async () => {
    if (!file) return;
    try { await navigator.share({ files: [file] }); } catch (e) { if ((e as Error).name !== 'AbortError') say((e as Error).message, true); }
  };
  const copyPic = async () => {
    if (!png) return;
    try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': png.blob })]); say(t.bPicCopied); } catch { say(t.copyFail, true); }
  };
  const copyText = async () => {
    try { await navigator.clipboard.writeText(text); say(t.bTextCopied); } catch { say(t.copyFail, true); }
  };
  const download = () => {
    if (!png) return;
    const a = Object.assign(document.createElement('a'), { href: png.url, download: fileName });
    document.body.appendChild(a); a.click(); a.remove();
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h2>{t.bTitle}</h2>
          <p>{t.bHelp}</p>
        </div>
      </div>
      <div className="barnamaj">
        <div className="stack" ref={editor}>
          <section className="panel panel-pad b-controls" aria-label={t.bDay}>
            <label className="field"><span>{t.bDay}</span>
              <select value={date} onChange={(e) => setDate(e.target.value)}>
                {dates.map((d) => {
                  const p = dayParts(d, board.today, lang);
                  const n = departures.filter((w) => w.date === d).reduce((a, w) => a + w.seats, 0);
                  return <option key={d} value={d}>{p.name === p.weekday ? '' : `${p.name}, `}{p.weekday} {p.date}{n ? ` · ${t.bPax(n)}` : ''}</option>;
                })}
              </select>
            </label>
            <div>
              <div className="field-label">{t.bLang}</div>
              <div className="seg two" role="group" aria-label={t.bLang}>
                <button aria-pressed={msgLang === 'en'} onClick={() => setMsgLang('en')}>English</button>
                <button aria-pressed={msgLang === 'ar'} onClick={() => setMsgLang('ar')}>العربية</button>
              </div>
            </div>
          </section>

          <section className="panel" aria-labelledby="b-flights">
            <div className="panel-head"><h3 id="b-flights">{t.bFlights}</h3><span className={cx('count', !shown.length && 'zero')}>{shown.length}</span></div>
            {!cards.length && <p className="muted panel-pad" style={{ paddingTop: 0 }}>{t.bNoFlights}</p>}
            <ul className="b-cards">
              {cards.map((c) => {
                const e = draft.cards?.[c.key] ?? {};
                return (
                  <li key={c.key} className={cx('b-card', c.hide && 'off')}>
                    <div className="b-card-head">
                      <b dir="ltr">{c.flight || c.place}</b>
                      {c.flight && <span>{c.place}</span>}
                      <label className="check b-show"><input type="checkbox" checked={!c.hide} onChange={(ev) => setCard(c.key, { hide: !ev.target.checked })} />{t.bShow}</label>
                    </div>
                    <div className="b-card-groups">{c.groups.map((g) => <span key={g.name}>{g.name} <b>{g.pax}</b></span>)}</div>
                    <div className="b-fields">
                      <label className="field"><span>{t.bTransport}</span>
                        <input className="cell" value={e.transport ?? ''} placeholder={c.autoTransport || t.bNotPlanned}
                          onChange={(ev) => setCard(c.key, { transport: ev.target.value }, false)} onBlur={() => save(draft)} />
                      </label>
                      <label className="field"><span>{t.bTime}</span>
                        <input className="cell" value={e.time ?? ''} placeholder={c.autoTime}
                          onChange={(ev) => setCard(c.key, { time: ev.target.value }, false)} onBlur={() => save(draft)} />
                      </label>
                    </div>
                    {e.time && e.time.trim() !== c.autoTime && (
                      <p className="b-planned muted small">{t.bPlanned(c.autoTime)} <button className="btn quiet small" onClick={() => setCard(c.key, { time: '' })}>{t.bUsePlanned}</button></p>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>

          <section className="panel panel-pad" aria-labelledby="b-notices">
            <h3 className="title" id="b-notices">{t.bNotices}</h3>
            <p className="lede">{t.bNoticesHelp}</p>
            <div className="b-notices">
              {notices.map((n, i) => {
                const put = (patch: Partial<BarnamajNotice>) => setNotices(notices.map((x, j) => (j === i ? { ...x, ...patch } : x)), false);
                return (
                  <div key={n.id} className="b-notice">
                    <label className="field"><span>{t.bNoticeTitle}</span>
                      <input className="cell" value={n.title} placeholder={t.bNoticeTitlePh} onChange={(e) => put({ title: e.target.value })} onBlur={() => save(draft)} />
                    </label>
                    <label className="field"><span>{t.bNoticeText}</span>
                      <textarea className="cell" rows={3} value={n.text} placeholder={t.bNoticeTextPh} onChange={(e) => put({ text: e.target.value })} onBlur={() => save(draft)} />
                    </label>
                    <div className="b-notice-foot">
                      <label className="field"><span>{t.bNoticeTime}</span>
                        <input className="cell" value={n.time ?? ''} placeholder={t.bNoticeTimePh} onChange={(e) => put({ time: e.target.value })} onBlur={() => save(draft)} />
                      </label>
                      <button className="btn quiet" onClick={() => setNotices(notices.filter((_, j) => j !== i))}><Icon name="trash" size={16} />{t.remove}</button>
                    </div>
                  </div>
                );
              })}
            </div>
            {notices.length < 6 && (
              <button className="btn" style={{ marginTop: notices.length ? 14 : 0 }}
                onClick={() => setNotices([...notices, { id: `n${Date.now().toString(36)}`, title: '', text: '' }])}>
                <Icon name="plus" size={16} />{t.bAddNotice}
              </button>
            )}
          </section>
        </div>

        <section className="panel panel-pad b-preview" aria-labelledby="b-pic">
          <h3 className="title" id="b-pic">{t.bPicture}</h3>
          {empty ? <p className="empty" style={{ marginTop: 12 }}>{t.bEmpty}</p> : (
            <>
              <div className="b-frame" aria-busy={drawing}>
                {png ? <img src={png.url} alt={text} /> : <div className="skel" style={{ height: 420 }} aria-label={t.bMaking} />}
              </div>
              <div className="b-actions">
                {canShare && <button className="btn wa solid" onClick={share} disabled={!png}><Icon name="whatsapp" size={17} />{t.bShare}</button>}
                <button className={cx('btn', !canShare && 'wa solid')} onClick={copyPic} disabled={!png}><Icon name="copy" size={16} />{t.bCopyPic}</button>
                <button className="btn" onClick={download} disabled={!png}><Icon name="download" size={16} />{t.bDownload}</button>
                <button className="btn quiet" onClick={copyText}><Icon name="copy" size={16} />{t.bCopyText}</button>
              </div>
              <p className="muted small">{t.bSendHelp}</p>
            </>
          )}
        </section>
      </div>
    </>
  );
}
