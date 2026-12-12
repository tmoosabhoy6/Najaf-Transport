/**
 * The app's lock. People sign in with a user made in Settings → Users, an app-only login (APP_LOGINS), or their own
 * NKERP user name and password: the Worker checks those against NKERP and keeps the login (encrypted with APP_SECRET)
 * so the once-a-minute NKERP sync can go on signing in with it. The browser gets a session cookie.
 */

export const COOKIE = '__Host-nt';
export const SESSION_DAYS = 14;

export interface Session { user: string; name: string; admin: boolean; role?: 'admin' | 'desk' | 'vajba'; kind?: 'user' | 'app' | 'nkerp'; at: number; exp: number }
export interface StoredLogin { id: string; secret: string; at: number; failedAt?: number }

const enc = new TextEncoder();
const hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export const newToken = () => hex(crypto.getRandomValues(new Uint8Array(32)));
export const hashToken = async (t: string) => hex(await crypto.subtle.digest('SHA-256', enc.encode(t)));

export function readCookie(req: Request, name = COOKIE) {
  for (const part of (req.headers.get('cookie') ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}

export const setCookie = (token: string) => `${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}`;
export const clearCookie = () => `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;

async function aesKey(secret: string) {
  const raw = await crypto.subtle.digest('SHA-256', enc.encode(`najaf-transport:${secret}`));
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

/** Seal a password for storage: AES-GCM with APP_SECRET when it is set, plain otherwise (the Durable Object is private). */
export async function seal(password: string, secret?: string): Promise<string> {
  if (!secret) return `p:${b64(enc.encode(password))}`;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(secret), enc.encode(password)));
  return `g:${b64(iv)}:${b64(ct)}`;
}

export async function unseal(sealed: string, secret?: string): Promise<string | null> {
  try {
    if (sealed.startsWith('p:')) return new TextDecoder().decode(unb64(sealed.slice(2)));
    if (sealed.startsWith('g:') && secret) {
      const [, iv, ct] = sealed.split(':');
      const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, await aesKey(secret), unb64(ct));
      return new TextDecoder().decode(pt);
    }
  } catch { /* the secret changed: this login has to be typed again */ }
  return null;
}

/**
 * App-only logins for people without an NKERP account (APP_LOGINS="id:password:Name,id2:password2:Name 2").
 * Returns the person's name when the id and password match one of them, null otherwise.
 * These logins open the app but are never used for the NKERP sync.
 */
export function appLogin(id: string, password: string, list?: string): string | null {
  for (const entry of (list ?? '').split(',')) {
    const [uid, pw, ...name] = entry.split(':').map((x) => x.trim());
    if (uid && pw && uid.toLowerCase() === id.trim().toLowerCase() && pw === password) return name.join(':') || uid;
  }
  return null;
}

/** Optional allow-list (ALLOWED_LOGINS="user1,user2"); empty = every NKERP user may sign in. */
export function allowed(user: string, list?: string) {
  const names = (list ?? '').split(/[,\s]+/).map((x) => x.trim().toLowerCase()).filter(Boolean);
  return !names.length || names.includes(user.trim().toLowerCase());
}

/* ---------------- app users (Settings → Users), stored with a salted PBKDF2 hash ---------------- */

export interface StoredUser { id: string; name: string; admin: boolean; role?: 'admin' | 'desk' | 'vajba'; salt: string; hash: string; createdAt: number; by?: string }

export async function hashPassword(password: string, salt = hex(crypto.getRandomValues(new Uint8Array(16)))) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt), iterations: 100_000 }, key, 256);
  return { salt, hash: hex(bits) };
}

export async function checkPassword(u: StoredUser, password: string) {
  const { hash } = await hashPassword(password, u.salt);
  // constant-time compare
  let diff = hash.length ^ u.hash.length;
  for (let i = 0; i < Math.min(hash.length, u.hash.length); i++) diff |= hash.charCodeAt(i) ^ u.hash.charCodeAt(i);
  return diff === 0;
}

/* ---------------- sign-in by request header ---------------- */

/**
 * The X-Login-Token value as "user:password". Taken as typed, with or without a word such as "Bearer" before it, and
 * also base64-encoded the way a "Basic" credential is sent. Null when it is neither.
 */
export function parseLoginHeader(value: string | null | undefined): { id: string; password: string; raw: string } | null {
  let raw = (value ?? '').trim();
  const word = /^(bearer|token|basic)\s+/i.exec(raw);
  if (word) raw = raw.slice(word[0].length).trim();
  if (!raw) return null;
  if (raw.indexOf(':') < 1 && /^[A-Za-z0-9+/]+={0,2}$/.test(raw)) {
    try {
      const bytes = Uint8Array.from(atob(raw), (c) => c.charCodeAt(0));
      const decoded = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(bytes);
      if (decoded.indexOf(':') >= 1) raw = decoded;
    } catch { /* not base64 */ }
  }
  const i = raw.indexOf(':');
  if (i < 1) return null;
  return { id: raw.slice(0, i).trim(), password: raw.slice(i + 1).slice(0, 200), raw };
}

/* ---------------- the vajba login ---------------- */

const VAJBA_WAVE_FIELDS = new Set(['vajba', 'vajbaCount', 'vajbaPacket']);

/**
 * What a vajba-only login may call: read the board (it gets a trimmed copy), change the vajba stock (but not remove items),
 * set the packet kinds, switch vajba on or off, set the packets or their kind on a pick-up, and open or add vajba files
 * (the file handler checks each file is a vajba one). Everything else is refused.
 */
export function vajbaMay(path: string, method: string, body: any): boolean {
  if (path === 'board' && method === 'GET') return true;
  if (path === 'stock' && method === 'POST') return !body?.remove;
  if (path === 'vajba-packets' && method === 'POST') return true;
  if (path === 'files' && method === 'POST') return body?.section === 'vajba' && !body?.remove;
  if (path.startsWith('files/') && method === 'GET') return true;
  if (path === 'edit' && method === 'POST') {
    return body?.type === 'wave' && Boolean(body.value) && typeof body.value === 'object' && Object.keys(body.value).length > 0
      && Object.keys(body.value).every((k) => VAJBA_WAVE_FIELDS.has(k));
  }
  return false;
}
