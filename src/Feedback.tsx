import qrcode from 'qrcode-generator';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { answerText, feedbackCsv, summarize } from '../shared/feedback.ts';
import { QUESTION_TYPES, type FeedbackForm, type FeedbackQuestion, type FeedbackResponse, type QuestionType } from '../shared/types.ts';
import { api, publicApi, type Board, type FeedbackAdmin } from './api.ts';
import type { Say } from './App.tsx';
import logo from './assets/logo.png';
import logoWhite from './assets/logo-white.png';
import { useT } from './i18n.ts';
import { Icon } from './icons.tsx';
import { Band } from './Login.tsx';
import { ago, cx } from './util.ts';

/* ---------------- the QR code ---------------- */

/** The dark modules of a QR code as one SVG path, with a 4-module quiet zone. */
function qrPath(text: string) {
  const q = qrcode(0, 'M');
  q.addData(text);
  q.make();
  const n = q.getModuleCount();
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c + 4} ${r + 4}h1v1h-1z`;
  return { d, size: n + 8, q };
}

export function Qr({ text, label, className }: { text: string; label: string; className?: string }) {
  const { d, size } = useMemo(() => qrPath(text), [text]);
  return (
    <svg className={cx('qr', className)} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} shapeRendering="crispEdges">
      <rect width={size} height={size} fill="#fff" />
      <path d={d} fill="#0f3322" />
    </svg>
  );
}

const loadImg = (src: string) => new Promise<HTMLImageElement>((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });

/** A shareable picture: the society's name, the title in both languages, the QR code and the link. */
async function posterPng(link: string, form: FeedbackForm, tour: string | undefined) {
  const W = 1080, H = 1400;
  const cv = Object.assign(document.createElement('canvas'), { width: W, height: H });
  const g = cv.getContext('2d')!;
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#0f3322'; g.fillRect(0, 0, W, 190);
  try { const img = await loadImg(logoWhite); g.drawImage(img, 60, 40, 104, 104 * (img.height / img.width)); } catch { /* no logo */ }
  g.fillStyle = '#f1f7f3'; g.textBaseline = 'middle';
  g.font = '700 46px "Readex Pro", system-ui, sans-serif'; g.fillText('Najaf Transport', 190, 82);
  g.fillStyle = '#b5cdbf'; g.font = '500 30px "Readex Pro", system-ui, sans-serif'; g.fillText('Faiz-e-Husaini Society', 190, 132);
  g.textAlign = 'center'; g.fillStyle = '#16231c';
  g.font = '700 50px "Readex Pro", system-ui, sans-serif'; g.fillText(form.title, W / 2, 280);
  g.direction = 'rtl'; g.font = '700 46px "Readex Pro", Tahoma, sans-serif'; g.fillText(form.titleAr || 'امسح الرمز لتخبرنا عن تنقلكم', W / 2, 350); g.direction = 'ltr';
  const { q } = qrPath(link);
  const n = q.getModuleCount(), cell = Math.floor(760 / (n + 8)), side = cell * (n + 8), x0 = (W - side) / 2, y0 = 410;
  g.fillStyle = '#0f3322';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) g.fillRect(x0 + (c + 4) * cell, y0 + (r + 4) * cell, cell, cell);
  g.fillStyle = '#44554b'; g.font = '600 34px "Readex Pro", system-ui, sans-serif';
  g.fillText(tour ? `Tour ${tour}` : 'Scan with your phone camera', W / 2, y0 + side + 50);
  g.font = '500 26px ui-monospace, Menlo, monospace'; g.fillText(link.replace(/^https?:\/\//, ''), W / 2, y0 + side + 100);
  return new Promise<Blob>((ok) => cv.toBlob((b) => ok(b!), 'image/png'));
}

/* ---------------- the desk's page ---------------- */

export function FeedbackTab({ board, say }: { board: Board; say: Say }) {
  const { t, lang } = useT();
  const [data, setData] = useState<FeedbackAdmin | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [tour, setTour] = useState('');
  const [shown, setShown] = useState('');
  const load = useCallback(async () => {
    try { setData(await api.feedback()); setErr(null); } catch (e) { setErr((e as Error).message); }
  }, []);
  useEffect(() => {
    void load();
    const x = window.setInterval(() => document.visibilityState === 'visible' && void load(), 30_000);
    return () => clearInterval(x);
  }, [load]);

  const tours = useMemo(() => {
    const m = new Map<string, string>();
    for (const l of [...board.legs].sort((a, b) => a.short.localeCompare(b.short, undefined, { numeric: true }))) if (l.date >= board.today && !m.has(l.short)) m.set(l.short, l.group);
    return [...m];
  }, [board.legs, board.today]);
  const link = `${location.origin}/feedback${tour ? `?t=${encodeURIComponent(tour)}` : ''}`;
  const copy = async () => { try { await navigator.clipboard.writeText(link); say(t.fbLinkCopied); } catch { say(t.copyFail, true); } };
  const download = async () => {
    if (!data) return;
    const url = URL.createObjectURL(await posterPng(link, data.form, tour || undefined));
    const a = Object.assign(document.createElement('a'), { href: url, download: `feedback-qr${tour ? `-tour-${tour}` : ''}.png` });
    document.body.appendChild(a); a.click(); a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 2000);
  };
  const remove = async (id: string) => {
    try { setData(await api.saveFeedback({ remove: id })); say(t.fbRemoved); } catch (e) { say((e as Error).message, true); }
  };

  const responses = (data?.responses ?? []).filter((r) => !shown || r.tour === shown);
  const answeredTours = [...new Set((data?.responses ?? []).map((r) => r.tour).filter(Boolean) as string[])].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const sums = data ? summarize(data.form, responses) : [];
  const csv = () => {
    if (!data) return;
    const url = URL.createObjectURL(new Blob([feedbackCsv(data.form, responses)], { type: 'text/csv;charset=utf-8' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: `najaf-transport-feedback${shown ? `-tour-${shown}` : ''}.csv` });
    document.body.appendChild(a); a.click(); a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  return (
    <div className="feedback">
      <div className="page-head no-print">
        <div>
          <h2>{t.fbTitle}</h2>
          <p>{t.fbHelp}</p>
        </div>
      </div>
      {err && <div className="notice bad no-print" role="alert"><Icon name="alert" />{err === 'offline' ? t.offline : err}</div>}

      <div className="cols fb-top no-print">
        <section className="panel panel-pad fb-share" aria-labelledby="fb-share">
          <h3 className="title" id="fb-share"><Icon name="qr" /> {t.fbShare}</h3>
          <label className="field small"><span>{t.fbFor}</span>
            <select className="select" value={tour} onChange={(e) => setTour(e.target.value)}>
              <option value="">{t.fbAllTours}</option>
              {tours.map(([s, g]) => <option key={s} value={s}>{s} · {g}</option>)}
            </select>
          </label>
          <p className="muted small">{t.fbTourHelp}</p>
          <div className="fb-qr">
            <Qr text={link} label={`QR: ${link}`} />
            <a className="fb-link" href={link} target="_blank" rel="noreferrer" dir="ltr">{link.replace(/^https?:\/\//, '')}</a>
          </div>
          {data && !data.form.open && <p className="notice warn"><Icon name="alert" />{t.fbClosedNote}</p>}
          <div className="row-actions">
            <button className="btn primary" onClick={() => window.print()}><Icon name="print" size={17} />{t.fbPrint}</button>
            <button className="btn" onClick={download} disabled={!data}><Icon name="download" size={17} />{t.fbDownload}</button>
            <button className="btn" onClick={copy}><Icon name="copy" size={17} />{t.fbCopy}</button>
            <a className="btn wa" href={`https://wa.me/?text=${encodeURIComponent(`${data?.form.title ?? ''}\n${link}`)}`} target="_blank" rel="noreferrer"><Icon name="whatsapp" size={17} />{t.fbWhatsApp}</a>
          </div>
        </section>
        {data ? <Questions form={data.form} onSaved={(d) => { setData(d); say(t.fbSaved); }} say={say} /> : <div className="skel" style={{ height: 420 }} />}
      </div>

      <section className="panel panel-pad no-print" style={{ marginTop: 20 }} aria-labelledby="fb-answers">
        <div className="fb-answers-head">
          <h3 className="title" id="fb-answers">{t.fbAnswers} <span className="muted">({t.fbCount(responses.length)})</span></h3>
          <span className="spacer" />
          {answeredTours.length > 0 && (
            <label className="field small inline"><span>{t.fbTour}</span>
              <select className="select" value={shown} onChange={(e) => setShown(e.target.value)}>
                <option value="">{t.fbAllShown}</option>
                {answeredTours.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </label>
          )}
          <button className="btn" onClick={csv} disabled={!responses.length}><Icon name="download" size={17} />{t.excel}</button>
        </div>
        {!data ? <div className="skel" style={{ height: 160 }} /> : !responses.length ? <p className="empty">{t.fbNone}</p> : (
          <>
            <div className="fb-sums">
              {sums.map((q, i) => (
                <div key={q.id} className="fb-sum">
                  <small className="muted">{t.fbQ(i + 1)}</small>
                  <b className="fb-q" dir="auto">{lang === 'ar' ? data.form.questions[i].ar || q.text : q.text}</b>
                  {q.type === 'rating' && (
                    <>
                      <span className="fb-big">{q.average ?? '–'}<small> / 5 {t.fbAvg}</small></span>
                      <span className="fb-stars" aria-label={q.stars!.map((n, k) => `${k + 1}: ${n}`).join(', ')}>
                        {q.stars!.map((n, k) => <span key={k} style={{ ['--h' as string]: `${(n / Math.max(1, ...q.stars!)) * 100}%` }}><i /><small>{k + 1}</small></span>)}
                      </span>
                    </>
                  )}
                  {q.type === 'yesno' && <span className="fb-big">{q.answered ? Math.round((q.yes! / q.answered) * 100) : 0}%<small> {t.fbYes(q.yes!, q.answered)}</small></span>}
                  {q.type === 'text' && (q.recent!.length ? <ul className="fb-recent">{q.recent!.map((x, k) => <li key={k} dir="auto">“{x}”</li>)}</ul> : <span className="muted small">–</span>)}
                  <small className="muted">{t.fbAnswered(q.answered)}</small>
                </div>
              ))}
            </div>
            <div className="scroll-x">
              <table className="grid fb-table">
                <thead><tr><th>{t.fbTime}</th><th>{t.fbTour}</th>{data.form.questions.map((q, i) => <th key={q.id} title={q.text}>{i + 1}</th>)}<th><span className="sr">{t.remove}</span></th></tr></thead>
                <tbody>
                  {responses.slice(0, 300).map((r) => <Row key={r.id} r={r} form={data.form} onRemove={() => remove(r.id)} />)}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      {data && (
        <div className="fb-poster print-only">
          <div className="fb-poster-head"><img src={logo} alt="" /><div><b>Najaf Transport · نقل النجف</b><span>Faiz-e-Husaini Society · جمعية فيض حسيني</span></div></div>
          <Band height={14} />
          <h1>{data.form.title}</h1>
          <h1 dir="rtl">{data.form.titleAr || t.fbScanAr}</h1>
          <Qr text={link} label="" className="big" />
          <p className="fb-poster-scan">{t.fbScan}<br /><span dir="rtl">{t.fbScanAr}</span></p>
          {tour && <p className="fb-poster-tour">Tour {tour}</p>}
          <p className="fb-poster-link" dir="ltr">{link.replace(/^https?:\/\//, '')}</p>
        </div>
      )}
    </div>
  );
}

function Row({ r, form, onRemove }: { r: FeedbackResponse; form: FeedbackForm; onRemove: () => void }) {
  const { t, lang } = useT();
  const [ask, setAsk] = useState(false);
  return (
    <tr>
      <td className="nowrap" title={new Date(r.at).toLocaleString()}>{ago(r.at, lang)}</td>
      <td>{r.tour ?? <span className="muted">–</span>}</td>
      {form.questions.map((q) => {
        const a = r.answers.find((x) => x.id === q.id);
        return (
          <td key={q.id} dir="auto" className={cx(a?.type === 'text' && 'fb-text')}>
            {!a ? <span className="muted">–</span> : a.type === 'rating' ? <span className="nowrap">{'★'.repeat(Number(a.value))}<span className="muted">{'★'.repeat(5 - Number(a.value))}</span></span>
              : a.type === 'yesno' ? (a.value ? t.yes : t.no) : answerText(a)}
          </td>
        );
      })}
      <td className="end">
        {ask ? <button className="btn small danger" onClick={onRemove} onBlur={() => setAsk(false)} autoFocus>{t.removeConfirm}</button>
          : <button className="btn small quiet icon-btn" onClick={() => setAsk(true)} aria-label={t.remove} title={t.remove}><Icon name="trash" size={15} /></button>}
      </td>
    </tr>
  );
}

/** The four questions, in English and Arabic, and how each is answered. */
function Questions({ form, onSaved, say }: { form: FeedbackForm; onSaved: (d: FeedbackAdmin) => void; say: Say }) {
  const { t } = useT();
  const [f, setF] = useState(form);
  const [base, setBase] = useState(form);
  const [busy, setBusy] = useState(false);
  if (JSON.stringify(base) !== JSON.stringify(form)) {
    if (JSON.stringify(f) === JSON.stringify(base)) setF(form);
    setBase(form);
  }
  const dirty = JSON.stringify(f) !== JSON.stringify(form);
  const put = (i: number, q: Partial<FeedbackQuestion>) => setF((x) => ({ ...x, questions: x.questions.map((y, j) => (j === i ? { ...y, ...q } : y)) }));
  const save = async () => {
    setBusy(true);
    try { onSaved(await api.saveFeedback({ form: f })); } catch (e) { say((e as Error).message, true); }
    setBusy(false);
  };
  return (
    <section className="panel panel-pad" aria-labelledby="fb-questions">
      <h3 className="title" id="fb-questions">{t.fbQuestions}</h3>
      <p className="lede">{t.fbQHelp}</p>
      <div className="form">
        <label className="field">{t.fbFormTitle}<input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} maxLength={80} /></label>
        <label className="field">{t.fbFormTitleAr}<input dir="rtl" value={f.titleAr ?? ''} onChange={(e) => setF({ ...f, titleAr: e.target.value })} maxLength={80} /></label>
      </div>
      <ol className="fb-qs">
        {f.questions.map((q, i) => (
          <li key={q.id}>
            <span className="fb-n" aria-hidden="true">{i + 1}</span>
            <div className="fb-qfields">
              <input className="box wide" value={q.text} onChange={(e) => put(i, { text: e.target.value })} aria-label={`${t.fbQ(i + 1)}, ${t.fbEnglish}`} placeholder={t.fbQ(i + 1)} maxLength={200} />
              <input className="box wide" dir="rtl" value={q.ar ?? ''} onChange={(e) => put(i, { ar: e.target.value })} aria-label={`${t.fbQ(i + 1)}, ${t.fbArabic}`} placeholder={t.fbArabic} maxLength={200} />
              <div className="seg three" role="group" aria-label={`${t.fbQ(i + 1)}: ${t.fbType}`}>
                {QUESTION_TYPES.map((ty: QuestionType) => <button key={ty} type="button" aria-pressed={q.type === ty} onClick={() => put(i, { type: ty })}>{t.fbTypes[ty]}</button>)}
              </div>
            </div>
          </li>
        ))}
      </ol>
      <label className="switch fb-open">
        <input type="checkbox" checked={f.open} onChange={(e) => setF({ ...f, open: e.target.checked })} />
        <span className="switch-ui" aria-hidden="true" />{t.fbOpen}
      </label>
      <div className={cx('savebar', dirty && 'dirty')}>
        <button className="btn primary" disabled={!dirty || busy} onClick={save}>{busy ? t.saving : t.fbSave}</button>
        {dirty && <button className="btn quiet" onClick={() => setF(form)}>{t.sUndo}</button>}
        {dirty && <span className="hint">{t.sDirty}</span>}
      </div>
    </section>
  );
}

/* ---------------- the zaereen's form (no sign-in) ---------------- */

export function FeedbackForm() {
  const { t, lang, setLang } = useT();
  const [form, setForm] = useState<Pick<FeedbackForm, 'title' | 'titleAr' | 'open' | 'questions'> | null>(null);
  const [loadErr, setLoadErr] = useState(false);
  const [answers, setAnswers] = useState<Record<string, number | boolean | string>>({});
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [err, setErr] = useState<string | null>(null);
  const tour = new URLSearchParams(location.search).get('t')?.replace(/[^\d]/g, '').slice(0, 7) || undefined;
  useEffect(() => { publicApi.form().then(setForm).catch(() => setLoadErr(true)); }, []);
  const set = (id: string, v: number | boolean | string) => { setAnswers((a) => ({ ...a, [id]: v })); setErr(null); };
  const filled = Object.values(answers).some((v) => (typeof v === 'string' ? v.trim() : true));
  const send = async () => {
    if (!filled) { setErr(t.pfNeedOne); return; }
    setState('sending'); setErr(null);
    try { await publicApi.answer({ answers, tour, lang }); setState('sent'); window.scrollTo({ top: 0 }); }
    catch (e) {
      const x = e as Error & { code?: string };
      setErr(x.code === 'wait' ? t.pfWait : x.code === 'closed' ? t.pfClosed : x.code === 'empty' ? t.pfNeedOne : t.pfError);
      setState('idle');
    }
  };
  const title = form ? (lang === 'ar' && form.titleAr ? form.titleAr : form.title) : t.fbTitle;

  return (
    <div className="login pf">
      <div className="login-card pf-card">
        <div className="login-brand">
          <img src={logoWhite} alt="" width={64} height={69} />
          <span><b>{t.app}</b><small>{t.society}</small></span>
        </div>
        <Band dark height={14} />
        <div className="login-body">
          <h1><Icon name="star" size={20} />{title}</h1>
          {tour && <p className="pf-tour"><Icon name="zaereen" size={15} /> {t.pfTour(tour)}</p>}
          {loadErr ? <p className="login-err" role="alert"><Icon name="alert" size={16} />{t.pfError}</p>
            : !form ? <p className="muted" aria-busy="true">{t.pfLoading}</p>
              : state === 'sent' ? (
                <div className="pf-done" role="status">
                  <span className="pf-tick" aria-hidden="true"><Icon name="check" size={30} /></span>
                  <b>{t.pfThanks}</b>
                  <p>{t.pfThanksSub}</p>
                  <button className="btn quiet" onClick={() => { setAnswers({}); setState('idle'); }}>{t.pfAnother}</button>
                </div>
              ) : !form.open ? <p className="notice warn"><Icon name="alert" />{t.pfClosed}</p> : (
                <form className="pf-form" onSubmit={(e) => { e.preventDefault(); void send(); }}>
                  <p className="pf-intro">{t.pfIntro}</p>
                  {form.questions.map((q, i) => {
                    const text = lang === 'ar' && q.ar ? q.ar : q.text;
                    const v = answers[q.id];
                    return (
                      <fieldset key={q.id} className="pf-q">
                        <legend><span className="pf-n">{i + 1}</span>{text}</legend>
                        {q.type === 'rating' && (
                          <div className="pf-stars" role="radiogroup" aria-label={text}>
                            {[1, 2, 3, 4, 5].map((n) => (
                              <button key={n} type="button" role="radio" aria-checked={v === n} aria-label={t.pfStars(n)}
                                className={cx(typeof v === 'number' && n <= v && 'on')} onClick={() => set(q.id, n)}>
                                <Icon name="star" size={34} />
                              </button>
                            ))}
                          </div>
                        )}
                        {q.type === 'yesno' && (
                          <div className="seg two pf-yn" role="group" aria-label={text}>
                            <button type="button" aria-pressed={v === true} onClick={() => set(q.id, true)}>{t.yes}</button>
                            <button type="button" aria-pressed={v === false} className="none" onClick={() => set(q.id, false)}>{t.no}</button>
                          </div>
                        )}
                        {q.type === 'text' && (
                          <textarea className="pf-text" rows={3} maxLength={1000} value={typeof v === 'string' ? v : ''} placeholder={t.pfTypeHere} aria-label={text} dir="auto"
                            onChange={(e) => set(q.id, e.target.value)} />
                        )}
                      </fieldset>
                    );
                  })}
                  {err && <p className="login-err" role="alert"><Icon name="alert" size={16} />{err}</p>}
                  <button type="submit" className="btn primary login-go" disabled={state === 'sending'}>{state === 'sending' ? t.pfSending : t.pfSend}</button>
                </form>
              )}
        </div>
      </div>
      <button type="button" className="lang-switch on-ground" onClick={() => setLang(lang === 'en' ? 'ar' : 'en')} aria-label={t.languageLabel}>
        <Icon name="globe" size={16} />{t.language}
      </button>
    </div>
  );
}
