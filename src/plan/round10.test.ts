import { describe, expect, it } from 'vitest';
import { bookedRideMin, simulateDay } from './schedule';
import { localHotelSuggestions } from '../import/hotelSearch';
import { seedTrip } from '../data/seed';
import { toMin } from '../dates';

describe('round 10: booked journeys and flight-out nights', () => {
  it('reads a booked journey length from its note', () => {
    expect(bookedRideMin('TO BOOK · Ltd express Kusatsu-Shima, Ueno → Naganohara (~10:00, 2h30, reserve seats), then JR bus 25 min')).toBe(150);
    expect(bookedRideMin('TO BOOK · Queen Zamami ferry, Tomari Port → Zamami (9:00, 50 min)')).toBe(50);
    expect(bookedRideMin('TO BOOK · Flight Naha → Kansai or Itami (~19:30, 2h)')).toBe(120);
    expect(bookedRideMin('TO BOOK · Shinkansen Karuizawa → Tokyo (~14:30, lands ~17:15)')).toBeNull();
    expect(bookedRideMin('Senso-ji (2h)')).toBeNull();
  });
  it('a 2h30 train runs 2h30 and is not counted twice on the way to the next stop', () => {
    const train = { id: 't', name: 'TO BOOK · Ltd express, Ueno → Naganohara (~10:00, 2h30)', lat: 35.7138, lng: 139.7773, dur: 10, fixed: { date: '2027-03-16', time: '10:00' } };
    const arrive = { id: 'a', name: 'Lunch in Kusatsu', lat: 36.6227, lng: 138.5966, dur: 45 };
    const sim = simulateDay('2027-03-16', [train, arrive], null, { start: toMin('09:00'), end: toMin('22:00') }, 1);
    expect(sim.rows[0].end).toBe(toMin('12:30'));
    // the note's 2h30 plus at most a half-hour hop: not the map's own estimate of the whole journey on top
    expect(sim.rows[1].arrive).toBeGreaterThanOrEqual(toMin('12:30'));
    expect(sim.rows[1].arrive).toBeLessThanOrEqual(toMin('13:00'));
  });
  it('a day that ends on a flight to Osaka books that night in Osaka', () => {
    const s = seedTrip();
    const P = (id: string, name: string, city: string, lat: number, lng: number) => ({ id, name, city, lat, lng, dur: 60 });
    const places = [P('n', 'Shuri Castle', 'Naha', 26.217, 127.719), P('f', 'TO BOOK · Flight Naha → Kansai (~19:30, 2h)', 'Naha', 26.206, 127.646), P('o', 'Dotonbori', 'Osaka', 34.6687, 135.5013)];
    const trip = { ...s, start: '2027-03-21', end: '2027-03-24', places, days: { '2027-03-21': ['n'], '2027-03-22': ['n', 'f'], '2027-03-23': ['o'] } };
    expect(localHotelSuggestions(trip).map((x) => [x.city, x.checkIn, x.checkOut])).toEqual([
      ['Naha', '2027-03-21', '2027-03-22'],
      ['Osaka', '2027-03-22', '2027-03-24'],
    ]);
  });
});
