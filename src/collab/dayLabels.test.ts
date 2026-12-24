// Name a day ("Day 8 · Kyoto"), shared with the group.
import { describe, expect, it } from 'vitest';
import { applyAll, diffTrips, envelope, startShared, type Member } from './changes';
import { checkChange, checkTrip, DAY_LABEL_MAX, tripProblem } from './schema';
import { setDayLabel, shiftTripDates, swapDays } from '../plan/trip';
import { seedTrip } from '../data/seed';

const member = (id: string): Member => ({ id, name: id, color: '#000000', joinedAt: '2026-11-28T00:00:00Z' });
const nextDay = (d: string, n = 1) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);

describe('day names', () => {
  it('DL1 a name is trimmed, kept short, and a blank name clears it', () => {
    const t = seedTrip();
    const named = setDayLabel(t, t.start, '  Kyoto   day ');
    expect(named.dayLabels).toEqual({ [t.start]: 'Kyoto day' });
    expect(setDayLabel(t, t.start, 'x'.repeat(200)).dayLabels?.[t.start]).toHaveLength(DAY_LABEL_MAX);
    const cleared = setDayLabel(named, t.start, '   ');
    expect(cleared.dayLabels).toBeUndefined();
  });

  it('DL2 two friends naming different days at the same moment both keep their name', () => {
    const base = seedTrip();
    const d2 = nextDay(base.start);
    const s0 = applyAll(startShared(base), ['dan', 'mia'].map((id) => envelope(id, { kind: 'join', member: member(id) })));
    const dan = diffTrips(s0.trip, setDayLabel(s0.trip, base.start, 'Shinjuku')).map((c) => envelope('dan', c));
    const mia = diffTrips(s0.trip, setDayLabel(s0.trip, d2, 'Kyoto')).map((c) => envelope('mia', c));
    for (const e of [...dan, ...mia]) expect(checkChange(e.change)).toBeTruthy();
    const s = applyAll(s0, [...dan, ...mia]);
    expect(s.trip.dayLabels).toEqual({ [base.start]: 'Shinjuku', [d2]: 'Kyoto' });
    // and clearing one leaves the other
    const off = diffTrips(s.trip, setDayLabel(s.trip, base.start, '')).map((c) => envelope('dan', c));
    expect(applyAll(s, off).trip.dayLabels).toEqual({ [d2]: 'Kyoto' });
  });

  it('DL3 moving the whole trip later moves each name with its day', () => {
    const t = setDayLabel(seedTrip(), seedTrip().start, 'Kyoto');
    const shifted = shiftTripDates(t, nextDay(t.start, 2), nextDay(t.end, 2));
    expect(shifted.dayLabels).toEqual({ [nextDay(t.start, 2)]: 'Kyoto' });
  });

  // the real trip has two names of 53 characters: it could not be shared or saved, and swapping such a day lost its name
  const LONG = 'Tokyo · Free day (friends’ choice — shopping & chill)';
  it('DL4 a long name can be typed, shared with the trip, and swapped to another day in a group', () => {
    const t = setDayLabel(seedTrip(), seedTrip().start, LONG);
    expect(t.dayLabels).toEqual({ [t.start]: LONG });
    expect(checkTrip(t)).toBeTruthy();
    const d2 = nextDay(t.start);
    const s0 = applyAll(startShared(t), [envelope('dan', { kind: 'join', member: member('dan') })]);
    const swap = diffTrips(s0.trip, swapDays(s0.trip, t.start, d2)).map((c) => envelope('dan', c));
    expect(swap.filter((e) => !checkChange(e.change))).toEqual([]);
    expect(applyAll(s0, swap).trip.dayLabels).toEqual({ [d2]: LONG });
  });

  it('DL5 a trip that is refused says which part to fix', () => {
    const t = seedTrip();
    expect(tripProblem(t)).toBe('');
    expect(tripProblem({ ...t, dayLabels: { '2027-03-31': 'x'.repeat(81) } })).toBe('The name of Wed, 31 Mar is too long. Shorten it to 80 characters or fewer, then try again.');
    expect(tripProblem({ ...t, places: [{ ...t.places[0], name: 'Ramen', lat: 999 }] })).toContain('the place “Ramen”');
    expect(tripProblem(undefined)).toBe('Missing valid trip');
    expect(tripProblem({ ...t, weight: 9 })).toBe('Missing valid trip');
  });
});
