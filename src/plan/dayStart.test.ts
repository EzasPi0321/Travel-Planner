// Choose when a day starts and how long each stop takes.
import { describe, expect, it } from 'vitest';
import { applyAll, diffTrips, envelope, startShared, type Member } from '../collab/changes';
import { checkChange } from '../collab/schema';
import { setDayStart, shiftTripDates, simulateTrip } from './trip';
import { autoPlan, applyPlan } from './autoplan';
import { dayStartOf, tripDayWindow } from './schedule';
import { durChoices } from '../ui/DayBlock';
import { seedTrip } from '../data/seed';
import type { Trip } from '../types';

const member = (id: string): Member => ({ id, name: id, color: '#000000', joinedAt: '2026-11-28T00:00:00Z' });
const nextDay = (d: string, n = 1) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);
/** the seed trip with no flights, so every day is a full day */
const plain = (): Trip => ({ ...seedTrip(), bookings: [] });

describe('day start times', () => {
  it('DS1 a day starts at its own time, else the trip time, else 9:00, and odd times are refused', () => {
    const t = plain();
    const d2 = nextDay(t.start);
    expect(dayStartOf(t, t.start)).toBe(9 * 60);
    const all = setDayStart(t, 'all', '08:00');
    expect(dayStartOf(all, d2)).toBe(8 * 60);
    const one = setDayStart(all, d2, '07:30');
    expect(dayStartOf(one, d2)).toBe(7 * 60 + 30);
    expect(dayStartOf(one, t.start)).toBe(8 * 60);
    // the usual time is not stored as a day's own; 'all' clears each day's own time
    expect(setDayStart(all, d2, '08:00').dayStarts).toBeUndefined();
    expect(setDayStart(one, 'all', '10:00').dayStarts).toBeUndefined();
    expect(setDayStart(t, d2, '03:00').dayStarts).toBeUndefined();
    expect(setDayStart(t, d2, '25:00').dayStarts).toBeUndefined();
  });

  it('DS2 the plan starts at the chosen time: an early day starts earlier, and nothing starts before it', () => {
    const t = plain();
    const planned = applyPlan(t, autoPlan(t, 1), 1);
    const d = Object.keys(planned.days).sort().find((x) => planned.days[x].length >= 2)!;
    const early = setDayStart(planned, d, '07:00');
    expect(tripDayWindow(early, d).start).toBe(7 * 60);
    const late = setDayStart(planned, d, '11:00');
    const sim = simulateTrip(late, 1).find((s) => s.date === d)!;
    expect(sim.window.start).toBe(11 * 60);
    expect(sim.rows[0].arrive - sim.rows[0].leg.min).toBeGreaterThanOrEqual(11 * 60);
    // Auto-Plan plans that day from 11:00 too, and keeps every rule
    const r = autoPlan(late, 1);
    const again = simulateTrip(applyPlan(late, r, 1), 1).find((s) => s.date === d)!;
    if (again.rows.length) expect(again.rows[0].arrive - again.rows[0].leg.min).toBeGreaterThanOrEqual(11 * 60);
  });

  it('DS3 start times sync per day, two friends setting different days both keep theirs, and they move with the dates', () => {
    const base = plain();
    const d2 = nextDay(base.start);
    const s0 = applyAll(startShared(base), ['dan', 'mia'].map((id) => envelope(id, { kind: 'join', member: member(id) })));
    const dan = diffTrips(s0.trip, setDayStart(s0.trip, base.start, '07:00')).map((c) => envelope('dan', c));
    const mia = diffTrips(s0.trip, setDayStart(s0.trip, d2, '10:30')).map((c) => envelope('mia', c));
    for (const e of [...dan, ...mia]) expect(checkChange(e.change)).toBeTruthy();
    const s = applyAll(s0, [...dan, ...mia]);
    expect(s.trip.dayStarts).toEqual({ [base.start]: '07:00', [d2]: '10:30' });
    const every = diffTrips(s.trip, setDayStart(s.trip, 'all', '08:00')).map((c) => envelope('dan', c));
    const s2 = applyAll(s, every);
    expect(s2.trip.dayStart).toBe('08:00');
    expect(s2.trip.dayStarts).toBeUndefined();
    const shifted = shiftTripDates(s.trip, nextDay(base.start, 3), nextDay(base.end, 3));
    expect(shifted.dayStarts).toEqual({ [nextDay(base.start, 3)]: '07:00', [nextDay(d2, 3)]: '10:30' });
  });

  it('DS4 a longer stop pushes the rest of the day later, and its own odd length stays on the list', () => {
    const t = plain();
    const planned = applyPlan(t, autoPlan(t, 1), 1);
    const d = Object.keys(planned.days).sort().find((x) => planned.days[x].length >= 2)!;
    const [first, second] = planned.days[d];
    const before = simulateTrip(planned, 1).find((s) => s.date === d)!;
    const p = planned.places.find((x) => x.id === first)!;
    const longer = { ...planned, places: planned.places.map((x) => (x.id === first ? { ...x, dur: x.dur + 60 } : x)) };
    const after = simulateTrip(longer, 1).find((s) => s.date === d)!;
    expect(after.rows[0].end - after.rows[0].start).toBe(p.dur + 60);
    expect(after.rows.find((r) => r.place.id === second)!.start).toBeGreaterThan(before.rows.find((r) => r.place.id === second)!.start);
    expect(durChoices(60)).toContain(60);
    expect(durChoices(100)).toContain(100);
    expect(durChoices(100)).toEqual([...durChoices(100)].sort((a, b) => a - b));
  });
});
