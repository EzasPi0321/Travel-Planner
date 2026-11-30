// Flights added by hand: what is refused, and that an added flight shapes the plan like an imported one.
import { describe, expect, it } from 'vitest';
import { emptyFlight, flightFromForm, flightProblem, type FlightForm } from './FlightsPane';
import { addBookings } from '../plan/trip';
import { dayWindow } from '../plan/schedule';
import { seedTrip } from '../data/seed';

const good: FlightForm = { flightNo: 'qf 25', from: 'SYD', to: 'HND', departDate: '2026-12-06', departTime: '21:30', arriveDate: '2026-12-07', arriveTime: '05:45', ref: 'abc123' };

describe('flights added by hand', () => {
  it('F1 a flight needs a number, two different airport codes, both dates and times, and cannot land before the day it leaves', () => {
    expect(flightProblem(good)).toBe('');
    expect(flightProblem(emptyFlight('2026-12-07'))).not.toBe('');
    expect(flightProblem({ ...good, flightNo: ' ' })).toMatch(/flight number/);
    expect(flightProblem({ ...good, from: 'SY' })).toMatch(/three-letter/);
    expect(flightProblem({ ...good, to: 'SYD' })).toMatch(/somewhere else/);
    expect(flightProblem({ ...good, arriveTime: '' })).toMatch(/date and time/);
    expect(flightProblem({ ...good, arriveDate: '2026-12-05' })).toMatch(/earlier date/);
    // crossing time zones, landing at an earlier clock time on the same day is fine
    expect(flightProblem({ ...good, arriveDate: '2026-12-06', arriveTime: '20:00' })).toBe('');
  });

  it('F2 an added flight is stored like an imported one and moves the first day to start after landing', () => {
    const b = flightFromForm(good);
    expect(b.kind).toBe('flight');
    expect(b.ref).toBe('ABC123');
    expect(b.detail).toBe('QF25');
    expect(b.events.map((e) => [e.type, e.date, e.time])).toEqual([['depart', '2026-12-06', '21:30'], ['arrive', '2026-12-07', '05:45']]);
    expect(b.events[1].where).toContain('QF25');
    const t = addBookings(seedTrip(), [b]).trip;
    // the trip starts the day you land in Japan, not the day you leave home
    expect(t.start).toBe('2026-12-07');
    // landing 05:45 plus the ride in: the first day's plan starts no earlier than 07:30
    expect(dayWindow('2026-12-07', t.bookings).start).toBeGreaterThanOrEqual(9 * 60);
    expect(addBookings(t, [flightFromForm(good)]).skipped).toBe(1);
  });
});
