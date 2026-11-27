import type { Kind, VehicleType } from '../shared/types.ts';

/** One drawn icon set: 20px grid, 1.6px round strokes, currentColor. */
const PATHS = {
  arrival: <><path d="M5 4.5l8 8" /><path d="M13 6.5v6H7" /><path d="M3.5 16.5h13" /></>,
  departure: <><path d="M6 12.5l8-8" /><path d="M8 4.5h6v6" /><path d="M3.5 16.5h13" /></>,
  toKarbala: <><path d="M3.5 10h13" /><path d="M11.5 5l5 5-5 5" /></>,
  fromKarbala: <><path d="M16.5 10h-13" /><path d="M8.5 5l-5 5 5 5" /></>,
  atraf: <><path d="M10 2.5v2" /><path d="M5 12.5c0-4 2.5-6 5-8 2.5 2 5 4 5 8" /><path d="M3.5 12.5h13" /><path d="M5.5 12.5v4M14.5 12.5v4" /><path d="M3.5 16.5h13" /></>,
  bus: <><rect x="3" y="3.5" width="14" height="11" rx="2.2" /><path d="M3 9.5h14" /><path d="M6 14.5v2M14 14.5v2" /><path d="M6.4 12h.01M13.6 12h.01" /></>,
  coaster: <><path d="M2.5 13.5v-6a2 2 0 012-2h8.2a2 2 0 011.7 1l2.6 4.2a2 2 0 01.5 1.2v1.6z" /><path d="M9.5 5.5v4.5h7" /><circle cx="6.3" cy="14" r="1.6" /><circle cx="13.7" cy="14" r="1.6" /></>,
  car: <><path d="M3 12.5l1.6-4.3A2 2 0 016.5 7h7a2 2 0 011.9 1.2L17 12.5" /><rect x="2.5" y="11" width="15" height="4" rx="1.4" /><path d="M5.5 15v1.5M14.5 15v1.5" /></>,
  board: <><circle cx="10" cy="10" r="7" /><path d="M10 6v4l2.6 1.6" /></>,
  zaereen: <><circle cx="7.5" cy="7" r="2.6" /><path d="M2.8 16c.4-2.8 2.2-4.4 4.7-4.4s4.3 1.6 4.7 4.4" /><path d="M13 4.6a2.6 2.6 0 010 4.8M14.6 11.9c1.5.6 2.4 2 2.7 4.1" /></>,
  vajba: <><path d="M4 7.5h12l-1 9H5z" /><path d="M7.5 7.5V6a2.5 2.5 0 015 0v1.5" /></>,
  settings: <><path d="M3.5 6h6M13.5 6h3M3.5 14h3M10.5 14h6" /><circle cx="11.5" cy="6" r="2" /><circle cx="8.5" cy="14" r="2" /></>,
  sync: <><path d="M16 8.2A6.3 6.3 0 004.7 6.4L3.5 8" /><path d="M3.5 4v4h4" /><path d="M4 11.8a6.3 6.3 0 0011.3 1.8l1.2-1.6" /><path d="M16.5 16v-4h-4" /></>,
  sheet: <><rect x="3.5" y="3.5" width="13" height="13" rx="2" /><path d="M3.5 8h13M3.5 12h13M8.5 8v8.5" /></>,
  chevron: <path d="M5.5 8l4.5 4.5L14.5 8" />,
  close: <path d="M5.5 5.5l9 9M14.5 5.5l-9 9" />,
  plus: <path d="M10 5v10M5 10h10" />,
  minus: <path d="M5 10h10" />,
  check: <path d="M4.5 10.5l3.5 3.5 7.5-8" />,
  search: <><circle cx="9" cy="9" r="5" /><path d="M13 13l3.5 3.5" /></>,
  alert: <><path d="M10 3.5l7 12.5H3z" /><path d="M10 8.5v3.5M10 14.3h.01" /></>,
  send: <><path d="M17 3.5L8.8 11.7" /><path d="M17 3.5l-5 13-3.2-4.8L4 8.5z" /></>,
  copy: <><rect x="7" y="7" width="9.5" height="9.5" rx="2" /><path d="M13 7V5.5a2 2 0 00-2-2H5.5a2 2 0 00-2 2V11a2 2 0 002 2H7" /></>,
  driver: <><circle cx="10" cy="6.5" r="3" /><path d="M4 16.5c.5-3.2 2.8-5 6-5s5.5 1.8 6 5" /></>,
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 18, className }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg className={`icon${className ? ' ' + className : ''}`} width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor"
      strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {PATHS[name]}
    </svg>
  );
}

export const kindIcon = (k: Kind): IconName => (k === 'atraf1' || k === 'atraf2' ? 'atraf' : k);
export const vehicleIcon = (t: VehicleType): IconName => t;

/** The mark: the gold dome over the road. */
export function Mark({ size = 30 }: { size?: number }) {
  return (
    <svg className="mark-svg" width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <rect width="32" height="32" rx="8" style={{ fill: 'var(--mark-bg)' }} />
      <path d="M16 5.5v2.2" style={{ stroke: 'var(--gold)' }} strokeWidth="1.6" strokeLinecap="round" />
      <path d="M8.5 19c0-5.3 3.6-7.6 7.5-11 3.9 3.4 7.5 5.7 7.5 11z" style={{ fill: 'var(--gold)' }} />
      <path d="M6 23.5h20" style={{ stroke: 'var(--gold)' }} strokeWidth="2" strokeLinecap="round" />
      <path d="M11 23.5h3M18 23.5h3" style={{ stroke: 'var(--mark-bg)' }} strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}
