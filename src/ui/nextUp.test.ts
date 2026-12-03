// During the trip the app answers "what's now, what's next" (ship test round 7: F4).
import { describe, expect, it } from 'vitest';
import { nextUp } from './NextUp';
import { autoPlan, applyPlan } from '../plan/autoplan';
import { simulateTrip } from '../plan/trip';
import { seedTrip } from '../data/seed';

describe('what is next', () => {
  const t = seedTrip();
  const sims = simulateTrip(applyPlan(t, autoPlan(t, 1), 1), 1);
  const day = sims.find((s) => s.rows.length >= 2)!;
  const [a, b] = day.rows;

  it('NU1 before, during and after a stop, and outside the trip', () => {
    expect(nextUp(sims, '2001-01-01', 600)).toBeNull();
    // a trip with nothing planned shows no row, even on its first day
    expect(nextUp(sims.map((x) => ({ ...x, rows: [] })), day.date, 600)).toBeNull();
    expect(nextUp(sims, day.date, a.start - 30)).toMatchObject({ kind: 'next', row: { place: { id: a.place.id } } });
    // at a stop, the row also knows the next one, for when to leave and directions (round 9: F8)
    expect(nextUp(sims, day.date, a.start + 1)).toMatchObject({ kind: 'now', row: { place: { id: a.place.id } }, next: { place: { id: b.place.id } } });
    expect(nextUp(sims, day.date, a.end)).toMatchObject({ kind: 'next', row: { place: { id: b.place.id } } });
    const done = nextUp(sims, day.date, 23 * 60 + 59)!;
    expect(done.kind).toBe('done');
    const later = sims.slice(sims.indexOf(day) + 1).find((s) => s.rows.length);
    if (later && done.kind === 'done') expect(done.tomorrow?.date).toBe(later.date);
  });
});
