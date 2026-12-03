// Name a day ("Day 8 · Kyoto"), shared with the group.
import { describe, expect, it } from 'vitest';
import { applyAll, diffTrips, envelope, startShared, type Member } from './changes';
import { checkChange } from './schema';
import { setDayLabel, shiftTripDates } from '../plan/trip';
import { seedTrip } from '../data/seed';

const member = (id: string): Member => ({ id, name: id, color: '#000000', joinedAt: '2026-11-28T00:00:00Z' });
const nextDay = (d: string, n = 1) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);

describe('day names', () => {
  it('DL1 a name is trimmed, kept short, and a blank name clears it', () => {
    const t = seedTrip();
    const named = setDayLabel(t, t.start, '  Kyoto   day ');
    expect(named.dayLabels).toEqual({ [t.start]: 'Kyoto day' });
    expect(setDayLabel(t, t.start, 'x'.repeat(60)).dayLabels?.[t.start]).toHaveLength(40);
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
});
