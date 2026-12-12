/**
 * Vajba packet kinds and stock. A pick-up gives one kind of packet (a full packet, three items, water only …);
 * the stock used and the stock needed count only the items in the kind given.
 */
import type { Kind, Settings, StockItem, VajbaLedger, VajbaPacket, Wave, WaveEdit } from './types.ts';

export const FULL = 'full';

/** The kinds the desk starts with, made from its stock list: every item, three items, water only. */
export function defaultPackets(stock: StockItem[]): VajbaPacket[] {
  const water = stock.find((s) => /water|bottle|ماء|مياه|pani/i.test(s.name)) ?? stock[0];
  return [
    { id: FULL, name: 'Full packet', ar: 'وجبة كاملة', all: true, items: [] },
    { id: 'three', name: '3 items', ar: '3 مواد', items: stock.slice(0, 3).map((s) => s.id) },
    { id: 'water', name: 'Water only', ar: 'ماء فقط', items: water ? [water.id] : [] },
  ];
}

/** The packet kinds in use: the desk's own, or the starting ones. */
export const packetsOf = (s: Partial<Pick<Settings, 'vajbaPackets'>>, stock: StockItem[]) => (s.vajbaPackets?.length ? s.vajbaPackets : defaultPackets(stock));

/** The kind a pick-up gives: its own choice, else its movement's, else the first kind. */
export function packetFor(kind: Kind, we: WaveEdit, s: Pick<Settings, 'vajbaPackets' | 'vajbaPacketByKind'>): string {
  const known = (id?: string) => Boolean(id) && (s.vajbaPackets ?? []).some((p) => p.id === id);
  if (known(we.vajbaPacket)) return we.vajbaPacket!;
  const byKind = s.vajbaPacketByKind?.[kind];
  if (known(byKind)) return byKind!;
  return s.vajbaPackets?.[0]?.id ?? FULL;
}

/** Does this kind of packet hold the item? A kind no longer listed counts as a full packet, so stock is never over-counted. */
export const holds = (p: VajbaPacket | undefined, itemId: string) => !p || Boolean(p.all) || p.items.includes(itemId);

/** What goes into this many packets of one kind: item id -> quantity. */
export function itemsFor(packetId: string, packets: number, kinds: VajbaPacket[], stock: StockItem[]): Record<string, number> {
  const p = kinds.find((k) => k.id === packetId);
  const out: Record<string, number> = {};
  for (const s of stock) if (holds(p, s.id)) out[s.id] = packets * s.perPacket;
  return out;
}

/** Packets per kind across pick-ups. */
export function byPacket(waves: Wave[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const w of waves) if (w.vajba) out[w.vajbaPacket] = (out[w.vajbaPacket] || 0) + w.vajba;
  return out;
}

/**
 * Stock used since each item's count date (from the packets handed out, by kind) and stock needed for the next days.
 * `totals` is the older ledger (packets per day, no kind), counted as full packets for days the kind ledger lacks.
 */
export function stockUse(o: {
  stock: StockItem[]; kinds: VajbaPacket[]; ledger: VajbaLedger; totals: Record<string, number>; waves: Wave[]; today: string; nowLocal: string;
}): { usedSince: Record<string, number>; neededFor: Record<string, number> } {
  const usedSince: Record<string, number> = {}, neededFor: Record<string, number> = {};
  const kind = new Map(o.kinds.map((k) => [k.id, k]));
  const dates = new Set([...Object.keys(o.ledger), ...Object.keys(o.totals)]);
  for (const item of o.stock) {
    let used = 0;
    for (const d of dates) {
      if (d < item.countedOn) continue;
      const day = o.ledger[d];
      if (day) { for (const [id, n] of Object.entries(day)) if (holds(kind.get(id), item.id)) used += n; }
      else used += o.totals[d] || 0;
    }
    usedSince[item.id] = used * item.perPacket;
    const until = addDays(o.today, item.reorderDays);
    let need = 0;
    for (const w of o.waves) if (`${w.date}T${w.time}` > o.nowLocal && w.date <= until && holds(kind.get(w.vajbaPacket), item.id)) need += w.vajba;
    neededFor[item.id] = need * item.perPacket;
  }
  return { usedSince, neededFor };
}

/** Packet kinds as typed on the Vajba page, made safe. */
export function cleanPackets(xs: unknown, stock: StockItem[]): VajbaPacket[] {
  const ids = new Set(stock.map((s) => s.id));
  const seen = new Set<string>();
  const out: VajbaPacket[] = [];
  for (const x of Array.isArray(xs) ? xs.slice(0, 12) : []) {
    const p = x as Partial<VajbaPacket>;
    const name = typeof p?.name === 'string' ? p.name.replace(/\s+/g, ' ').trim().slice(0, 40) : '';
    if (!name) continue;
    let id = typeof p.id === 'string' && /^[\w-]{1,24}$/.test(p.id) ? p.id : `p${Date.now().toString(36)}${out.length}`;
    while (seen.has(id)) id += 'x';
    seen.add(id);
    const ar = typeof p.ar === 'string' ? p.ar.replace(/\s+/g, ' ').trim().slice(0, 40) : '';
    const items = [...new Set((Array.isArray(p.items) ? p.items : []).filter((i): i is string => typeof i === 'string' && ids.has(i)))];
    out.push({ id, name, ...(ar ? { ar } : {}), ...(p.all ? { all: true } : {}), items: p.all ? [] : items });
  }
  return out;
}

const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);
