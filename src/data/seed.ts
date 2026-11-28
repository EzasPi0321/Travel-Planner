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
