import type { Booking, BookingEvent } from '../types';
import { AIRPORTS, type Parsed } from './parse';

let seq = 0;
export const newId = (p: string) => `${p}-${Date.now().toString(36)}-${(seq++).toString(36)}`;

const airportName = (code: string) => (AIRPORTS[code] ? `${AIRPORTS[code].name} (${code})` : code);
const airportPos = (code: string) => {
  const a = AIRPORTS[code];
  return a && 'lat' in a ? { lat: a.lat, lng: a.lng } : undefined;
};

/** Turn what the reader found (after the user's edits) into bookings with dated events. */
export function toBooking(p: Parsed): Booking {
  if (p.kind === 'flight') {
    const events: BookingEvent[] = [];
    for (const l of p.legs) {
      events.push({ type: 'depart', date: l.depart.value.date, time: l.depart.value.time, where: `${l.flightNo.value} from ${airportName(l.from.value)}`, pos: airportPos(l.from.value) });
      events.push({ type: 'arrive', date: l.arrive.value.date, time: l.arrive.value.time, where: `${l.flightNo.value} lands at ${airportName(l.to.value)}`, pos: airportPos(l.to.value) });
    }
    const first = p.legs[0], last = p.legs[p.legs.length - 1];
    const title = p.legs.length > 1 && first.from.value === last.to.value
      ? `${first.from.value} ⇄ ${first.to.value}`
      : p.legs.map((l) => `${l.from.value} → ${l.to.value}`).join(', ');
    return { id: newId('b'), kind: 'flight', title, ref: p.ref?.value, price: p.price?.value, detail: p.legs.map((l) => l.flightNo.value).join(' · '), events };
  }
  return {
    id: newId('b'),
    kind: 'hotel',
    title: p.name.value || 'Hotel',
    ref: p.ref?.value,
    price: p.price?.value,
    events: [
      { type: 'checkin', date: p.checkIn.value.date, time: p.checkIn.value.time, where: p.name.value || 'Hotel' },
      { type: 'checkout', date: p.checkOut.value.date, time: p.checkOut.value.time, where: p.name.value || 'Hotel' },
    ],
  };
}

/** Only events that happen in the destination matter for the day plan (not the departure from home). */
export function localEvents(b: Booking): BookingEvent[] {
  if (b.kind === 'hotel') return b.events;
  return b.events.filter((e) => !!e.pos);
}

/** The first and last dates the bookings need, for stretching the trip. */
export function bookingRange(bs: Booking[]): [string, string] | null {
  const ds = bs.flatMap(localEvents).map((e) => e.date).sort();
  return ds.length ? [ds[0], ds[ds.length - 1]] : null;
}
