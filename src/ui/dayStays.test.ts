// The hotel panel at the top of each day: which hotels it shows, in what order.
import { describe, expect, it } from 'vitest';
import type { Booking } from '../types';
import { dayStays } from './DayBlock';

const h = (id: string, ci: string, co: string): Booking => ({ id, kind: 'hotel', title: id, pin: '1', events: [
  { type: 'checkin', date: ci, time: '15:00', where: id }, { type: 'checkout', date: co, time: '11:00', where: id },
] });
const bookings = [h('B', '2027-03-16', '2027-03-18'), h('A', '2027-03-11', '2027-03-16')];

describe('the hotels at the top of a day', () => {
  it('S1 a move day shows the check-out first, then the check-in, with their times', () => {
    expect(dayStays({ bookings }, '2027-03-16').map((s) => [s.b.id, s.what, s.time])).toEqual([['A', 'out', '11:00'], ['B', 'in', '15:00']]);
  });
  it('S2 a middle night shows the hotel you are staying at; days outside every stay show none', () => {
    expect(dayStays({ bookings }, '2027-03-13').map((s) => [s.b.id, s.what])).toEqual([['A', 'stay']]);
    expect(dayStays({ bookings }, '2027-03-10')).toEqual([]);
    expect(dayStays({ bookings }, '2027-03-19')).toEqual([]);
  });
});
