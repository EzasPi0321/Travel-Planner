// Bookings kept on the stops themselves: a ticket, a table or a ride that has to be reserved, with its status.
// The Bookings tab is built from these, so a booking moves with its stop and goes when the stop goes.
import type { ISODate, Place, Reservation, Trip } from '../types';

/** the old way of marking one: "TO BOOK · " at the front of the stop's name */
export const TO_BOOK = /^to book\b\s*[·:-]?\s*/i;
/** the stop's name without a "TO BOOK ·" prefix */
export const cleanName = (name: string) => name.replace(TO_BOOK, '');
/** still to book: marked to book, or named "TO BOOK ·" the old way */
export const needsBooking = (p: Place) => (p.reservation ? p.reservation.status === 'todo' : TO_BOOK.test(p.name));

/** the set time is on a ticket someone holds: marked as one, and not still on the list to book */
export const holdsTicket = (p: Place) => !!p.booked && p.reservation?.status !== 'todo';
/** a pasted booking page as a link, or undefined when it is not one ("ghibli-museum.jp" gets its https) */
export function bookingUrl(s: string | undefined): string | undefined {
  const v = (s ?? '').trim();
  if (!v || /\s/.test(v)) return undefined;
  const full = /^[a-z][a-z0-9+.-]*:/i.test(v) ? v : `https://${v}`;
  try { const u = new URL(full); return /^https?:$/.test(u.protocol) && u.hostname.includes('.') && full.length <= 400 ? full : undefined; } catch { return undefined; }
}

const RIDE = /\b(flight|ferry|boat|shinkansen|train|bus|liner|limited express|rental car|car pick-?up|car hire|taxi|hikari|nozomi|azusa|kaiji)\b/i;
/** what a new booking on this stop is: a meal, a ride, or a ticket */
export function guessKind(p: Place): Reservation['kind'] {
  if (p.meal || /\b(dinner|lunch|breakfast|restaurant|kaiseki|izakaya|yakitori|sushi|kobe beef)\b/i.test(p.name)) return 'meal';
  if (RIDE.test(p.name)) return 'ride';
  return 'ticket';
}

/** mark a stop as needing a booking, or take the booking off it */
export function setReservation(t: Trip, id: string, r: Reservation | null): Trip {
  return { ...t, places: t.places.map((p) => {
    if (p.id !== id) return p;
    if (r) return { ...p, reservation: r };
    const { reservation: _r, ...rest } = p; void _r;
    return rest;
  }) };
}

export interface BookingRow { place: Place; date: ISODate | null; time: string | null }
/** every stop with a booking, in trip order: by its set date and time, or the day it is planned on; unplanned ones last */
export function bookingRows(t: Trip): BookingRow[] {
  const dayOf = new Map<string, ISODate>();
  for (const [d, ids] of Object.entries(t.days)) for (const id of ids) dayOf.set(id, d);
  const rows = t.places.filter((p) => p.reservation).map((p) => ({
    place: p,
    date: p.fixed?.date ?? dayOf.get(p.id) ?? null,
    time: p.fixed?.time ?? null,
  }));
  const key = (r: BookingRow) => `${r.date ?? '9999'} ${r.time ?? '99:99'}`;
  return rows.sort((a, b) => key(a).localeCompare(key(b)));
}
