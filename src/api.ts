import type { BoardState, CarBooking, Settings, StockItem } from '../shared/types.ts';

export type Board = BoardState & { usedSince: Record<string, number>; neededFor: Record<string, number> };

async function call(path: string, body?: unknown): Promise<Board> {
  const res = await fetch('/api/' + path, body === undefined ? { cache: 'no-store' } : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const j = await res.json().catch(() => ({ error: `The server answered ${res.status}` }));
  if (!res.ok || j.error) throw new Error(j.error || `The server answered ${res.status}`);
  return j as Board;
}

export const api = {
  board: () => call('board'),
  sync: () => call('sync', {}),
  edit: (type: string, key: string, value: unknown, extra: Record<string, unknown> = {}) => call('edit', { type, key, value, ...extra }),
  people: (tourId: number) => call('people', { tourId }),
  car: (c: Partial<CarBooking>) => call('cars', c),
  stock: (s: Partial<StockItem> & { remove?: boolean }) => call('stock', s),
  settings: (s: Partial<Settings>) => call('settings', s),
};
