import type { CarBooking } from './types.ts';

/** The text shared with the driver and the person travelling (WhatsApp-friendly). */
export function carMessage(c: CarBooking) {
  const day = new Date(c.date + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
  const lines = [
    `*Najaf Transport · ${c.trip === 'Intercity' ? 'Intercity' : 'City'} car*`,
    `${day}, ${c.time}`,
    `Pick-up: ${c.from}`,
    `Drop: ${c.to}`,
    `Passenger: ${c.passenger}${c.pax > 1 ? ` (${c.pax} pax)` : ''}${c.phone ? `, ${c.phone}` : ''}`,
    c.tour ? `Tour: ${c.tour}` : '',
    c.car || c.driver ? `Car: ${[c.car, c.driver, c.driverPhone].filter(Boolean).join(', ')}` : '',
    c.staff ? `Musaid / staff: ${c.staff}` : '',
    c.notes ? `Note: ${c.notes}` : '',
  ];
  return lines.filter(Boolean).join('\n');
}

export const waLink = (phone: string | undefined, text: string) =>
  `https://wa.me/${(phone || '').replace(/[^\d]/g, '')}?text=${encodeURIComponent(text)}`;
