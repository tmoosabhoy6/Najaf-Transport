import { useState } from 'react';
import type { Me } from '../shared/types.ts';
import { api } from './api.ts';
import logoWhite from './assets/logo-white.png';
import { useT } from './i18n.ts';
import { Icon } from './icons.tsx';

/** One tile of the desk's arabesque scroll, as an SVG string (ink on ground). */
export function tile(ink: string, ground: string) {
  return `<svg xmlns='http://www.w3.org/2000/svg' width='72' height='28' viewBox='0 0 72 28'>`
    + `<rect width='72' height='28' fill='${ground}'/><rect width='72' height='3.4' fill='${ink}'/><rect y='24.6' width='72' height='3.4' fill='${ink}'/>`
    + `<g fill='none' stroke='${ink}' stroke-linecap='round'><path d='M0 14 C 9 3.5, 27 3.5, 36 14 S 63 24.5, 72 14' stroke-width='3'/>`
    + `<path d='M24 7.2 C 30 10, 29.5 18.5, 23 18.5 C 18.6 18.5, 17.6 14.2, 20.8 13.1' stroke-width='2.4'/><path d='M12.6 9.2 C 11 7, 12 5.6, 14.4 5.4' stroke-width='2'/>`
    + `<path d='M48 20.8 C 42 18, 42.5 9.5, 49 9.5 C 53.4 9.5, 54.4 13.8, 51.2 14.9' stroke-width='2.4'/><path d='M59.4 18.8 C 61 21, 60 22.4, 57.6 22.6' stroke-width='2'/></g>`
    + `<g fill='${ink}'><path d='M5 22.5 C 4.6 17.2, 10 14.6, 14.6 16.4 C 12.6 19.4, 10 21.8, 5 22.5 Z'/><path d='M67 5.5 C 67.4 10.8, 62 13.4, 57.4 11.6 C 59.4 8.6, 62 6.2, 67 5.5 Z'/></g></svg>`;
}
const uri = (svg: string) => `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
const BAND_LIGHT = uri(tile('#1e5a3c', '#ffffff'));
const BAND_DARK = uri(tile('#2c7350', '#0f3322'));

/** The arabesque scroll band, the desk's ornament. `dark` is the version on the green masthead. */
export function Band({ className, height = 16, dark }: { className?: string; height?: number; dark?: boolean }) {
  return <div className={`band ${className ?? ''}`} aria-hidden="true" style={{ height, backgroundImage: dark ? BAND_DARK : BAND_LIGHT }} />;
}

/** The lock: sign in with a desk login or an NKERP user name and password. */
export function Login({ onIn }: { onIn: (me: Me) => void }) {
  const { t, lang, setLang } = useT();
  const [id, setId] = useState('');
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const submit = async () => {
    setBusy(true); setErr(null);
    try { onIn(await api.login(id.trim(), pw)); }
    catch (e) {
      const x = e as Error & { code?: string };
      setErr(t.loginErr[x.code ?? (x.message === 'offline' ? 'offline' : '')] ?? x.message);
      setPw('');
    }
    setBusy(false);
  };
  return (
    <div className="login">
      <form className="login-card" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <div className="login-brand">
          <img src={logoWhite} alt="" width={64} height={69} />
          <span><b>{t.app}</b><small>{t.society}</small></span>
        </div>
        <Band dark height={14} />
        <div className="login-body">
          <h1><Icon name="lock" size={20} />{t.locked}</h1>
          <p>{t.signInHelp}</p>
          <label className="field"><span>{t.user}</span>
            <input value={id} onChange={(e) => setId(e.target.value)} autoComplete="username" autoCapitalize="none" spellCheck={false} required dir="ltr" autoFocus />
          </label>
          <label className="field"><span>{t.password}</span>
            <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" required dir="ltr" />
          </label>
          {err && <p className="login-err" role="alert"><Icon name="alert" size={16} />{err}</p>}
          <button type="submit" className="btn primary login-go" disabled={busy || !id.trim() || !pw}>{busy ? t.signingIn : t.signIn}</button>
        </div>
      </form>
      <button type="button" className="lang-switch on-ground" onClick={() => setLang(lang === 'en' ? 'ar' : 'en')} aria-label={t.languageLabel}>
        <Icon name="globe" size={16} />{t.language}
      </button>
    </div>
  );
}
