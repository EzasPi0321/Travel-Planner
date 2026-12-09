import type { Booking, BookingEvent, LatLng } from '../types';
import { AIRPORTS, type Parsed } from './parse';
import { BASES, CATALOGUE } from '../data/places';

let seq = 0;
export const newId = (p: string) => `${p}-${Date.now().toString(36)}-${(seq++).toString(36)}`;

/** Infer approximate coordinates from a hotel name or address when no explicit coordinates were chosen yet. */
export function resolveHotelPos(name: string): LatLng | undefined {
  const s = name.toLowerCase();
  if (!s.trim()) return undefined;
  for (const b of BASES) {
    const tokens = [b.name.replace(/ area$/i, ''), b.city].map((x) => x.toLowerCase());
    if (tokens.some((tok) => tok.length >= 3 && s.includes(tok))) return { lat: b.lat, lng: b.lng };
  }
  for (const p of CATALOGUE) {
    const tokens = [p.area, p.city].filter((x): x is string => !!x).map((x) => x.toLowerCase());
    if (tokens.some((tok) => tok.length >= 4 && s.includes(tok))) return { lat: p.lat, lng: p.lng };
  }
  if (/\btokyo\b/i.test(s)) return { lat: BASES[0].lat, lng: BASES[0].lng };
  return undefined;
}

const airportName = (code: string) => (AIRPORTS[code] ? `${AIRPORTS[code].name} (${code})` : code);
const airportPos = (code: string) => {
  const a = AIRPORTS[code];
  return a && 'lat' in a ? { lat: a.lat, lng: a.lng } : undefined;
};

/** Turn what the reader found (after the user's edits) into bookings with dated events. */
export function toBooking(p: Parsed, hotelPos?: LatLng): Booking {
  if (p.kind === 'flight') {
    const events: BookingEvent[] = [];
    for (const l of p.legs) {
      events.push({ type: 'depart', date: l.depart.value.date, time: l.depart.value.time, where: `${l.flightNo.value} from ${airportName(l.from.value)}`, pos: airportPos(l.from.value) });
      events.push({ type: 'arrive', date: l.arrive.value.date, time: l.arrive.value.time, where: `${l.flightNo.value} lands at ${airportName(l.to.value)}`, pos: airportPos(l.to.value) });
    }
    const title = routeTitle(p.legs.map((l) => ({ from: l.from.value, to: l.to.value, arrive: `${l.arrive.value.date}T${l.arrive.value.time ?? '00:00'}`, depart: `${l.depart.value.date}T${l.depart.value.time ?? '00:00'}` })));
    return { id: newId('b'), kind: 'flight', title, ref: p.ref?.value, price: p.price?.value, detail: p.legs.map((l) => l.flightNo.value).join(' · '), events };
  }
  const title = p.name.value || 'Hotel';
  const pos = hotelPos ?? resolveHotelPos(title);
  return {
    id: newId('b'),
    kind: 'hotel',
    title,
    ref: p.ref?.value,
    price: p.price?.value,
    events: [
      { type: 'checkin', date: p.checkIn.value.date, time: p.checkIn.value.time, where: title, pos },
      { type: 'checkout', date: p.checkOut.value.date, time: p.checkOut.value.time, where: title, pos },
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

/** "SYD ⇄ HND" for a round trip, "SYD → CAN → HND" one way. A round trip's far end is where you stay longest
 *  between flights, not the first stop: SYD → CAN → HND … HND → CAN → SYD is SYD ⇄ HND, not SYD ⇄ CAN. */
export function routeTitle(legs: { from: string; to: string; arrive: string; depart: string }[]): string {
  if (!legs.length) return 'Flight';
  const first = legs[0], last = legs[legs.length - 1];
  if (legs.length > 1 && first.from === last.to) {
    let far = 0, longest = -1;
    for (let i = 0; i < legs.length - 1; i++) {
      const ground = Date.parse(legs[i + 1].depart) - Date.parse(legs[i].arrive);
      if (ground > longest) { longest = ground; far = i; }
    }
    return `${first.from} ⇄ ${legs[far].to}`;
  }
  return [first.from, ...legs.map((l) => l.to)].join(' → ');
}

/** A flight's title as shown. Flights saved before routeTitle named a round trip after its first stop (a connection),
 *  so a round trip is named again from its own departures and landings. */
export function bookingTitle(b: Booking): string {
  if (b.kind !== 'flight' || !b.title.includes('⇄')) return b.title;
  const code = (where: string) => where.match(/\(([A-Z]{3})\)\s*$/)?.[1] ?? where.match(/\b([A-Z]{3})\s*$/)?.[1];
  const legs: { from: string; to: string; arrive: string; depart: string }[] = [];
  for (let i = 0; i + 1 < b.events.length; i += 2) {
    const d = b.events[i], a = b.events[i + 1];
    const from = code(d.where), to = code(a.where);
    if (d.type !== 'depart' || a.type !== 'arrive' || !from || !to) return b.title;
    legs.push({ from, to, depart: `${d.date}T${d.time ?? '00:00'}`, arrive: `${a.date}T${a.time ?? '00:00'}` });
  }
  return legs.length ? routeTitle(legs) : b.title;
}
