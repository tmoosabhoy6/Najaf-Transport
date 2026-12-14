/**
 * Draws the departure barnamaj as one PNG for WhatsApp: the green masthead with the crest and the arabesque band, a card per
 * flight (flight and airport on green, transport, the time on gold, the groups and their pax), the desk's notices, and the
 * desk's name at the foot. Canvas, so Arabic is shaped by the browser and the picture is the same on every phone.
 */
import { BW, type BarnamajCard } from '../shared/barnamaj.ts';
import { dayLabel, type Lang } from '../shared/messages.ts';
import type { BarnamajNotice } from '../shared/types.ts';
import logoWhite from './assets/logo-white.png';
import { tile } from './Login.tsx';

const C = {
  sky: '#0f3322', sky2: '#164430', skyInk: '#f1f7f3', skyInk2: '#b5cdbf', gold: '#f2b632', goldDeep: '#1f1602',
  brand: '#1e5a3c', ink: '#16231c', ink3: '#5c6c63', ground: '#f6f8f7', surface: '#ffffff', line: '#dfe9e3',
};
const W = 1080, P = 48, R = 26, PAD = 34, LABEL = 200;
const FONT = '"Readex Pro", system-ui, sans-serif';
const f = (weight: number, size: number) => `${weight} ${size}px ${FONT}`;

export interface BarnamajPicture { date: string; lang: Lang; cards: BarnamajCard[]; notices: BarnamajNotice[] }

const load = (src: string) => new Promise<HTMLImageElement>((ok, fail) => {
  const img = new Image();
  img.onload = () => ok(img);
  img.onerror = fail;
  img.src = src;
});
const svg = (s: string) => `data:image/svg+xml,${encodeURIComponent(s)}`;

let assets: Promise<{ logo: HTMLImageElement; dark: HTMLImageElement; light: HTMLImageElement }> | null = null;
const getAssets = () => (assets ??= Promise.all([load(logoWhite), load(svg(tile('#2c7350', C.sky))), load(svg(tile(C.brand, '#ffffff')))])
  .then(([logo, dark, light]) => ({ logo, dark, light })));

async function fonts(sample: string) {
  if (!document.fonts?.load) return;
  await Promise.all([400, 600, 700].map((w) => document.fonts.load(f(w, 40), sample).catch(() => null)));
}

/** Words that fit in `max`, line by line (a word longer than a line is left whole). */
function wrap(ctx: CanvasRenderingContext2D, text: string, max: number): string[] {
  const out: string[] = [];
  for (const para of text.split(/\n/)) {
    let line = '';
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (line && ctx.measureText(next).width > max) { out.push(line); line = word; } else line = next;
    }
    out.push(line);
  }
  while (out.length > 1 && !out[out.length - 1]) out.pop();
  return out;
}

/** The largest size up to `size` at which `text` fits in `max`. */
function fit(ctx: CanvasRenderingContext2D, text: string, weight: number, size: number, max: number, min = 22) {
  let s = size;
  ctx.font = f(weight, s);
  while (s > min && ctx.measureText(text).width > max) { s -= 2; ctx.font = f(weight, s); }
  return s;
}

/** Lays the picture out on `ctx` (when drawing) and returns its height. */
function paint(ctx: CanvasRenderingContext2D, pic: BarnamajPicture, a: Awaited<ReturnType<typeof getAssets>> | null): number {
  const rtl = pic.lang === 'ar';
  const t = BW[pic.lang];
  const draw = Boolean(a);
  ctx.direction = rtl ? 'rtl' : 'ltr';
  ctx.textBaseline = 'alphabetic';
  /** a logical x (from the start edge) on the canvas */
  const X = (x: number) => (rtl ? W - x : x);
  const rect = (x: number, y: number, w: number, h: number, fill: string, r: number | number[] = 0) => {
    if (!draw) return;
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.roundRect(rtl ? W - x - w : x, y, w, h, r);
    ctx.fill();
  };
  // each line takes the direction of its first letter (English typed into an Arabic picture keeps its order), and stays on its side
  const text = (s: string, x: number, y: number, font: string, color: string, align: CanvasTextAlign = 'start') => {
    if (!draw) return;
    const first = /[A-Za-z\u0600-\u06FF]/.exec(s)?.[0];
    const lineRtl = first ? /[\u0600-\u06FF]/.test(first) : rtl;
    ctx.font = font; ctx.fillStyle = color;
    ctx.direction = lineRtl ? 'rtl' : 'ltr';
    ctx.textAlign = align === 'center' ? 'center' : (align === 'start') !== rtl ? 'left' : 'right';
    ctx.fillText(s, X(x), y);
    ctx.direction = rtl ? 'rtl' : 'ltr';
  };
  const band = (y: number, h: number, img?: HTMLImageElement) => {
    if (!img) return;
    const w = (72 * h) / 28;
    for (let x = 0; x < W; x += w) ctx.drawImage(img, x, y, w, h);
  };

  // masthead
  let y = 0;
  const headH = 262;
  rect(0, 0, W, headH, C.sky);
  text(t.title, P, 104, f(700, 62), C.skyInk);
  text(t.city, P, 158, f(400, 36), C.skyInk2);
  const pill = `${t.departure} · ${dayLabel(pic.date, pic.lang)}`;
  ctx.font = f(700, 32);
  const pw = ctx.measureText(pill).width + 52;
  rect(P, 186, pw, 54, C.gold, 27);
  text(pill, P + 26, 224, f(700, 32), C.goldDeep);
  if (a) { const lw = 112, lh = (lw * 180) / 168; ctx.drawImage(a.logo, rtl ? P : W - P - lw, (headH - lh) / 2 - 6, lw, lh); }
  y = headH;
  band(y, 22, a?.dark);
  y += 22;
  const groundTop = y;
  if (draw) { ctx.fillStyle = C.ground; ctx.fillRect(0, groundTop, W, 99999); }
  y += 34;

  const cw = W - 2 * P, inner = cw - 2 * PAD, valueX = P + PAD + LABEL, valueW = inner - LABEL;

  /** a white card with a green head; `body` lays out its rows from the top of the body and returns the body's height */
  const card = (head: (top: number) => number, body: (top: number) => number) => {
    const top = y;
    const hh = head(-1);
    const bh = body(-1);
    rect(P - 1, top - 1, cw + 2, hh + bh + 2, C.line, R + 1);
    rect(P, top, cw, hh + bh, C.surface, R);
    rect(P, top, cw, hh, C.sky2, [R, R, 0, 0]);
    head(top);
    body(top + hh);
    y = top + hh + bh + 30;
  };
  const timePill = (s: string, top: number) => {
    const size = fit(ctx, s, 700, 36, valueW - 48);
    const w = ctx.measureText(s).width + 48;
    rect(valueX, top, w, 64, C.gold, 32);
    text(s, valueX + 24, top + 32 + size * 0.36, f(700, size), C.goldDeep);
    return 64;
  };
  const rowLabel = (s: string, top: number, h: number) => text(s, P + PAD, top + h / 2 + 10, f(400, 29), C.ink3);

  for (const c of pic.cards) {
    if (c.hide) continue;
    card((top) => {
      if (top < 0) return 116;
      const title = c.flight || c.place;
      ctx.font = f(600, 30);
      const side = c.flight ? ctx.measureText(c.place).width : 0;
      const size = fit(ctx, title, 700, 64, cw - 2 * PAD - side - 30, 34);
      text(title, P + PAD, top + 58 + size * 0.36, f(700, size), '#ffffff');
      if (c.flight) text(c.place, P + cw - PAD, top + 70, f(600, 30), C.skyInk2, 'end');
      return 116;
    }, (top) => {
      let h = 26;
      if (c.transport) {
        ctx.font = f(600, 36);
        const lines = wrap(ctx, c.transport, valueW);
        const lh = Math.max(64, lines.length * 48 + 16);
        if (top >= 0) {
          rowLabel(t.transport, top + h, Math.min(lh, 64));
          lines.forEach((l, i) => text(l, valueX, top + h + 44 + i * 48, f(600, 36), C.ink));
        }
        h += lh + 10;
      }
      if (top >= 0) { rowLabel(t.time, top + h, 64); timePill(c.time, top + h); }
      h += 64 + 26;
      if (top >= 0) rect(P + PAD, top + h, inner, 2, C.line);
      h += 14;
      for (const g of c.groups) {
        if (top >= 0) {
          const pax = `${g.pax} ${t.pax}`;
          ctx.font = f(700, 36);
          const pw2 = ctx.measureText(pax).width;
          const size = fit(ctx, g.name, 700, 38, inner - pw2 - 30, 24);
          text(g.name, P + PAD, top + h + 50, f(700, size), C.ink);
          text(pax, P + cw - PAD, top + h + 50, f(700, 36), C.brand, 'end');
        }
        h += 66;
      }
      return h + 18;
    });
  }

  for (const n of pic.notices) {
    const title = n.title.trim() || t.notice, body = n.text.trim(), time = n.time?.trim();
    if (!n.title.trim() && !body) continue;
    ctx.font = f(700, 46);
    const tl = wrap(ctx, title, cw - 2 * PAD);
    ctx.font = f(400, 34);
    const bl = body ? wrap(ctx, body, inner) : [];
    card((top) => {
      const hh = 44 + tl.length * 56;
      if (top >= 0) tl.forEach((l, i) => text(l, P + PAD, top + 70 + i * 56, f(700, 46), '#ffffff'));
      return hh;
    }, (top) => {
      let h = 30;
      if (top >= 0) bl.forEach((l, i) => text(l, P + PAD, top + h + 36 + i * 52, f(400, 34), C.ink));
      h += bl.length * 52 + (bl.length ? 18 : 0);
      if (time) {
        if (bl.length) { if (top >= 0) rect(P + PAD, top + h, inner, 2, C.line); h += 26; }
        if (top >= 0) { rowLabel(t.time, top + h, 64); timePill(time, top + h); }
        h += 64 + 26;
      }
      return h;
    });
  }

  // foot
  y += 6;
  band(y, 20, a?.light);
  y += 20;
  text(t.foot, W / 2, y + 52, f(500, 27), C.ink3, 'center');
  return y + 84;
}

/** The picture as a canvas, 1080 px wide. */
export async function drawBarnamaj(pic: BarnamajPicture): Promise<HTMLCanvasElement> {
  const sample = [BW[pic.lang].title, ...pic.cards.flatMap((c) => [c.transport, c.time, ...c.groups.map((g) => g.name)]), ...pic.notices.map((n) => n.title + n.text)].join(' ');
  const [a] = await Promise.all([getAssets(), fonts(sample)]);
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = 10;
  const ctx = canvas.getContext('2d')!;
  const h = paint(ctx, pic, null);
  canvas.height = Math.ceil(h);
  paint(ctx, pic, a);
  return canvas;
}

export const pngOf = (c: HTMLCanvasElement) => new Promise<Blob>((ok, fail) => c.toBlob((b) => (b ? ok(b) : fail(new Error('The picture could not be made'))), 'image/png'));
