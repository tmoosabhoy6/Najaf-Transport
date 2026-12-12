import { useRef, useState } from 'react';
import type { FileSection, Me } from '../shared/types.ts';
import { api, type Board } from './api.ts';
import type { Run, Say } from './App.tsx';
import { useT } from './i18n.ts';
import { Icon } from './icons.tsx';
import { ago } from './util.ts';

const MAX = 15 * 1024 * 1024;
const size = (n?: number) => (!n ? '' : n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
const host = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };

/** Files kept with one page: links to files online (OneDrive, Google Sheets …) and files uploaded to the app. */
export function Files({ board, section, run, say, me }: { board: Board; section: FileSection; run: Run; say: Say; me: Me }) {
  const { t, lang } = useT();
  const files = board.files.filter((f) => f.section === section).sort((a, b) => a.name.localeCompare(b.name));
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const canRemove = me.role !== 'vajba';

  const addLink = async () => {
    if (!name.trim() || !url.trim()) return;
    const link = /^https?:\/\//i.test(url.trim()) ? url.trim() : `https://${url.trim()}`;
    if (await run(api.file({ section, name: name.trim(), url: link }), t.fileAdded)) { setName(''); setUrl(''); }
  };
  const upload = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > MAX) { say(t.fileTooBig, true); return; }
    setBusy(true);
    if (await run(api.upload(section, file, name.trim() || file.name.replace(/\.[^.]+$/, '')), t.fileAdded)) setName('');
    setBusy(false);
    if (input.current) input.current.value = '';
  };

  return (
    <section className="panel panel-pad files no-print" aria-labelledby={`files-${section}`}>
      <h3 className="title" id={`files-${section}`}><Icon name="file" size={18} /> {t.filesTitle}</h3>
      <p className="lede">{t.filesHelp[section]}</p>
      {files.length > 0 ? (
        <ul className="file-list">
          {files.map((f) => (
            <li key={f.id}>
              <Icon name={f.url ? 'link' : 'file'} size={18} />
              <span className="file-what">
                <b>{f.name}</b>
                <small dir="auto">{f.url ? host(f.url) : `${f.fileName} · ${size(f.size)}`} · {f.by}, {ago(f.at, lang)}</small>
              </span>
              {f.url
                ? <a className="btn small" href={f.url} target="_blank" rel="noreferrer noopener">{t.fileOpen}</a>
                : <a className="btn small" href={api.fileUrl(f.id)} download={f.fileName}><Icon name="download" size={15} />{t.fileDownload}</a>}
              {canRemove && <RemoveFile onYes={() => run(api.file({ id: f.id, remove: true }), t.fileRemoved)} label={`${t.remove} ${f.name}`} />}
            </li>
          ))}
        </ul>
      ) : <p className="muted small">{t.noFiles}</p>}
      <form className="file-add" onSubmit={(e) => { e.preventDefault(); void addLink(); }}>
        <label className="field"><span>{t.fileName}</span>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder={t.fileNamePh[section]} maxLength={80} />
        </label>
        <label className="field grow"><span>{t.fileLink}</span>
          <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder={t.fileLinkPh} dir="ltr" inputMode="url" autoComplete="off" />
        </label>
        <button className="btn" type="submit" disabled={!name.trim() || !url.trim()}><Icon name="link" size={16} />{t.addLink}</button>
        <span className="or-upload">
          <span className="muted small or">{t.linkOrUpload}</span>
          <label className={`btn primary upload${busy ? ' busy' : ''}`}>
            <Icon name="upload" size={16} />{busy ? t.uploading : t.uploadFile}
            <input ref={input} type="file" className="sr" disabled={busy} onChange={(e) => void upload(e.target.files?.[0])}
              accept=".xlsx,.xls,.xlsm,.csv,.pdf,.docx,.doc,.png,.jpg,.jpeg,.ods,.txt" />
          </label>
        </span>
      </form>
    </section>
  );
}

function RemoveFile({ onYes, label }: { onYes: () => void; label: string }) {
  const { t } = useT();
  const [ask, setAsk] = useState(false);
  return ask
    ? <button className="btn small danger" onClick={onYes} onBlur={() => setAsk(false)} autoFocus>{t.removeConfirm}</button>
    : <button className="btn small quiet icon-btn" onClick={() => setAsk(true)} aria-label={label} title={t.remove}><Icon name="trash" size={16} /></button>;
}
