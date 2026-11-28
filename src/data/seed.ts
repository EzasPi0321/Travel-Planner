import type { Trip } from '../types';
import { CATALOGUE, STARTER, BASES } from './places';

/** The first trip a new visitor sees: Tokyo, three days, the mockups' wishlist, a timed teamLab ticket. */
export function seedTrip(): Trip {
  const places = CATALOGUE.filter((p) => STARTER.includes(p.id)).map((p) => (p.id === 'teamlab' ? { ...p, fixed: { date: '2026-12-07', time: '10:30' } } : { ...p }));
  return {
    version: 1, name: 'Tokyo', start: '2026-12-07', end: '2026-12-09', travellers: 2,
    places, days: {}, wishlist: STARTER.filter((id) => places.some((p) => p.id === id)), unplaced: [], bookings: [],
    base: { ...BASES[0] }, weight: 1, planned: false,
  };
}

/** A blank trip for someone planning their own: three days from today, no places, no bookings. */
export function emptyTrip(today = new Date()): Trip {
  const start = new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())).toISOString().slice(0, 10);
  const end = new Date(Date.parse(start) + 2 * 86_400_000).toISOString().slice(0, 10);
  return {
    version: 1, name: 'My trip', start, end, travellers: 2,
    places: [], days: {}, wishlist: [], unplaced: [], bookings: [],
    base: { ...BASES[0] }, weight: 1, planned: false,
  };
}
