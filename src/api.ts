import type { AccountRow } from '../shared/accounts.ts';
import type { SearchResult } from '../shared/search.ts';
import type { BoardState, CarBooking, DayView, Me, Role, Settings, StockItem, User } from '../shared/types.ts';

export type Board = BoardState & { usedSince: Record<string, number>; neededFor: Record<string, number> };
export interface UsersReply { users: User[]; nkerp: { id: string; at: number; failed: boolean; sync: boolean }[]; appLogins: string[] }

/** The session ended (signed out elsewhere, or expired): the app shows the sign-in again. */
export class AuthError extends Error {}
let onAuth: () => void = () => {};
export const whenSignedOut = (fn: () => void) => { onAuth = fn; };

async function call<T = Board>(path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch('/api/' + path, body === undefined ? { cache: 'no-store' } : {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
  } catch { throw new Error('offline'); }
  const j = await res.json().catch(() => ({ error: `The server answered ${res.status}` }));
  if (res.status === 401 && j.auth) { onAuth(); throw new AuthError(j.error); }
  if (!res.ok || j.error) throw Object.assign(new Error(j.error || `The server answered ${res.status}`), { code: j.code, status: res.status });
  return j as T;
}

export const api = {
  session: () => call<Me>('session'),
  login: (id: string, password: string) => call<Me>('login', { id, password }),
  logout: () => call<{ ok: true }>('logout', {}),
  board: () => call('board'),
  sync: () => call('sync', {}),
  day: (date: string) => call<DayView>(`day?date=${date}`),
  search: (q: string) => call<SearchResult>(`search?q=${encodeURIComponent(q)}`),
  accounts: (from: string, to: string) => call<{ from: string; to: string; rows: AccountRow[] }>(`accounts?from=${from}&to=${to}`),
  account: (keys: string[], v: { voucher?: string; price?: number | null; route?: string; nida?: boolean; dukhuliya?: boolean | null; extra?: Record<string, string> }) => call<{ ok: true }>('account', { keys, ...v }),
  edit: (type: string, key: string, value: unknown, extra: Record<string, unknown> = {}) => call('edit', { type, key, value, ...extra }),
  people: (tourId: number) => call('people', { tourId }),
  car: (c: Partial<CarBooking> & { remove?: boolean }) => call('cars', c),
  stock: (s: Partial<StockItem> & { remove?: boolean }) => call('stock', s),
  settings: (s: Partial<Settings>) => call('settings', s),
  users: () => call<UsersReply>('users'),
  saveUser: (u: { id: string; name?: string; password?: string; admin?: boolean; role?: Role; remove?: boolean }) => call<UsersReply>('users', u),
};
