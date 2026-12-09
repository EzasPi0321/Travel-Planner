// A connection (land at CAN, fly on from CAN the same day) reads as one row in the day, not two.
import type { Booking, BookingEvent } from '../types';

/** The airport a flight event names: "CZ302 lands at CAN" and "CZ385 from CAN" both give "CAN". */
export function airportOf(e: Pick<BookingEvent, 'type' | 'where'>): string | null {
  const m = e.type === 'arrive' ? /\b(?:lands at|arrives at|to)\s+(.+)$/i.exec(e.where) : e.type === 'depart' ? /\b(?:from|departs|leaves)\s+(.+)$/i.exec(e.where) : null;
  if (!m) return null;
  const code = /\(([A-Z]{3})\)\s*$/.exec(m[1]);
  return (code ? code[1] : m[1]).trim().toUpperCase();
}

const FLIGHT_NO = /^([A-Z0-9]{2}\s?\d{1,4})\b/;
const toMin = (hm: string) => { const [h, m] = hm.split(':').map(Number); return h * 60 + m; };

export interface Change { at: string; leaves: string; airport: string; flight: string | null; wait: number }

/** Pairs each landing with the next departure of the same booking from the same airport on the same day.
 *  Returns the connection for the landing's index, and the departure indexes it swallows. */
export function connections(events: BookingEvent[]): { byArrive: Map<number, Change>; hidden: Set<number> } {
  const byArrive = new Map<number, Change>(), hidden = new Set<number>();
  events.forEach((a, i) => {
    if (a.type !== 'arrive') return;
    const at = airportOf(a);
    if (!at) return;
    const j = events.findIndex((d, k) => k > i && d.type === 'depart' && d.date === a.date && d.time >= a.time && airportOf(d) === at);
    if (j < 0 || hidden.has(j)) return;
    const d = events[j];
    byArrive.set(i, { at: a.time, leaves: d.time, airport: at, flight: FLIGHT_NO.exec(d.where)?.[1] ?? null, wait: toMin(d.time) - toMin(a.time) });
    hidden.add(j);
  });
  return { byArrive, hidden };
}

/** Every connection in the trip's flights: the landing that carries it, and the departures it swallows. */
export function tripConnections(bookings: Booking[]): { changeAt: Map<BookingEvent, Change>; skip: Set<BookingEvent> } {
  const changeAt = new Map<BookingEvent, Change>(), skip = new Set<BookingEvent>();
  for (const b of bookings) if (b.kind === 'flight') {
    const { byArrive, hidden } = connections(b.events);
    byArrive.forEach((c, i) => changeAt.set(b.events[i], c));
    hidden.forEach((i) => skip.add(b.events[i]));
  }
  return { changeAt, skip };
}

/** "at CAN · CZ385 leaves 08:50, 3h 45m later" */
export function changeText(c: Change): string {
  const wait = `${Math.floor(c.wait / 60) ? `${Math.floor(c.wait / 60)}h ` : ''}${String(c.wait % 60).padStart(2, '0')}m`;
  return `at ${c.airport} · ${c.flight ? `${c.flight} leaves` : 'next flight'} ${c.leaves}, ${wait} later`;
}
