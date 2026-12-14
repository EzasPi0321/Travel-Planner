// Bookings kept on stops: what counts as still to book, the order the Bookings tab lists them in, and ride timing.
import { describe, expect, it } from 'vitest';
import type { Place, Trip } from '../types';
import { bookingRows, cleanName, guessKind, needsBooking, setReservation } from './reservations';
import { bookedRideMin } from './schedule';
import { checkChange } from '../collab/schema';
import { diffTrips } from '../collab/changes';

const pl = (id: string, name: string, extra: Partial<Place> = {}): Place => ({ id, name, lat: 35, lng: 139, dur: 60, ...extra });

describe('bookings on stops', () => {
  it('R1 a stop is still to book when marked so, or named the old way; a booked one is not', () => {
    expect(needsBooking(pl('a', 'TO BOOK · Ghibli Museum'))).toBe(true);
    expect(needsBooking(pl('a', 'Ghibli Museum', { reservation: { kind: 'ticket', status: 'todo' } }))).toBe(true);
    expect(needsBooking(pl('a', 'TO BOOK · Ghibli Museum', { reservation: { kind: 'ticket', status: 'booked' } }))).toBe(false);
    expect(cleanName('TO BOOK · Queen Zamami ferry')).toBe('Queen Zamami ferry');
  });
  it('R2 a new booking guesses meal, ride or ticket from the stop', () => {
    expect(guessKind(pl('a', 'Dinner · Pontocho', { meal: 'dinner' }))).toBe('meal');
    expect(guessKind(pl('a', 'Queen Zamami ferry, Tomari → Zamami'))).toBe('ride');
    expect(guessKind(pl('a', 'teamLab Borderless'))).toBe('ticket');
  });
  it('R3 the list runs in trip order: set times first by date and time, then planned days, then unplanned', () => {
    const t = {
      places: [
        pl('late', 'Late', { reservation: { kind: 'ticket', status: 'todo' } }),
        pl('fix', 'Fix', { fixed: { date: '2027-03-14', time: '14:00' }, reservation: { kind: 'ticket', status: 'todo' } }),
        pl('day', 'Day', { reservation: { kind: 'meal', status: 'booked' } }),
        pl('none', 'No booking'),
      ],
      days: { '2027-03-12': ['day', 'none'] },
    } as unknown as Trip;
    expect(bookingRows(t).map((r) => [r.place.id, r.date])).toEqual([['day', '2027-03-12'], ['fix', '2027-03-14'], ['late', null]]);
  });
  it('R4 setting and clearing a booking reaches a group as a patch the server accepts', () => {
    const a = { version: 1, name: 'T', start: '2027-03-10', end: '2027-03-12', travellers: 4, places: [pl('x', 'Ferry (9:00, 50 min)')], days: {}, wishlist: ['x'], unplaced: [], bookings: [] } as unknown as Trip;
    const b = setReservation(a, 'x', { kind: 'ride', status: 'booked', ref: 'Q123' });
    const set = diffTrips(a, b);
    expect(set).toEqual([{ kind: 'patchPlace', id: 'x', patch: { reservation: { kind: 'ride', status: 'booked', ref: 'Q123' } } }]);
    expect(set.every((c) => checkChange(c))).toBe(true);
    const clear = diffTrips(b, setReservation(b, 'x', null));
    expect(clear).toEqual([{ kind: 'patchPlace', id: 'x', patch: {}, unset: ['reservation'] }]);
    expect(clear.every((c) => checkChange(c))).toBe(true);
  });
  it('R5 a ride booking runs as long as its note says, without the old "TO BOOK" prefix', () => {
    expect(bookedRideMin('Queen Zamami ferry (9:00, 50 min)', true)).toBe(50);
    expect(bookedRideMin('Queen Zamami ferry (9:00, 50 min)')).toBeNull();
  });
});
