// Adding a place straight to a day, instead of to the wishlist at the bottom of the plan.
import { describe, expect, it } from 'vitest';
import { applyAll, diffTrips, envelope, startShared } from '../collab/changes';
import { checkChange } from '../collab/schema';
import { seedTrip } from '../data/seed';
import type { Place } from '../types';
import { addPlace, addPlaceTo, movePlace, simulateTrip, stillFits, troubled, whereIs } from './trip';

const nextDay = (d: string) => new Date(Date.parse(d + 'T00:00:00Z') + 86_400_000).toISOString().slice(0, 10);
const skytree: Place = { id: 'p-sky', name: 'Tokyo Skytree', lat: 35.71, lng: 139.81, dur: 60 };

describe('add a place to a day', () => {
  it('AD1 goes on the day without changing the order of its other stops, or to the wishlist', () => {
    const t = seedTrip(), d = nextDay(t.start), ids = t.wishlist.slice(0, 4), full = ids.reduce((x, id) => movePlace(x, id, d), t);
    const day = addPlaceTo(full, skytree, d).days[d];
    expect(day).toHaveLength(5);
    expect(day.filter((id) => id !== 'p-sky')).toEqual(ids);
    expect(whereIs(addPlaceTo(t, skytree, 'wish'), 'p-sky')).toBe('wish');
  });
  it('AD5 takes a gap where it is open, not the end of a day that runs into the night', () => {
    const at = (id: string, name: string, time: string, dur: number): Place => ({ id, name, lat: 35.66, lng: 139.7, dur, fixed: { date: d, time } });
    const t0 = seedTrip(), d = nextDay(t0.start);
    const t = [at('a', 'Breakfast', '09:30', 45), at('b', 'Dinner', '19:00', 90), at('c', 'Club', '22:30', 180)].reduce((x, p) => movePlace(addPlace(x, p), p.id, d), t0);
    const sky = { ...skytree, open: '10:00', close: '21:00' };
    expect(addPlaceTo(t, sky, d).days[d]).toEqual(['a', 'p-sky', 'b', 'c']);
    // today, with breakfast and dinner over, it can only go after them
    expect(addPlaceTo(t, sky, d, 2).days[d].indexOf('p-sky')).toBeGreaterThanOrEqual(2);
  });
  it('AD6 on a day too full for it, what was planned stays on time and the new stop is the one that does not fit', () => {
    const t0 = seedTrip(), d = nextDay(t0.start);
    const at = (id: string, time: string, dur: number): Place => ({ id, name: id, lat: 35.66, lng: 139.7, dur, fixed: { date: d, time } });
    const t = [at('a', '09:30', 340), at('b', '15:20', 260), at('c', '20:00', 200)].reduce((x, p) => movePlace(addPlace(x, p), p.id, d), t0);
    const after = addPlaceTo(t, { ...skytree, open: '10:00', close: '21:00' }, d), rows = simulateTrip(after).find((s) => s.date === d)!.rows;
    expect(rows.filter((r) => troubled(d)(r)).map((r) => r.place.id)).toEqual(['p-sky']);
    expect(stillFits(t, after, d)).toBe(false);
    expect(stillFits(t, addPlace(t, skytree), d)).toBe(true);
  });
  it('AD2 a day outside the trip leaves it in the wishlist, never lost', () => {
    expect(whereIs(addPlaceTo(seedTrip(), skytree, '2031-01-01'), 'p-sky')).toBe('wish');
  });
  it('AD3 a place already on a day (a friend added it first) is not moved', () => {
    const t = seedTrip(), on = addPlaceTo(t, skytree, t.start);
    expect(whereIs(addPlaceTo(on, skytree, t.end), 'p-sky')).toBe(t.start);
  });
  it('AD4 reaches the whole group on that day', () => {
    const t = seedTrip(), join = envelope('dan', { kind: 'join', member: { id: 'dan', name: 'dan', color: '#000000', joinedAt: '2026-11-28T00:00:00Z' } });
    const s = applyAll(startShared(t), [join]), es = diffTrips(s.trip, addPlaceTo(s.trip, skytree, t.start)).map((c) => envelope('dan', c));
    for (const e of es) expect(checkChange(e.change)).toBeTruthy();
    expect(whereIs(applyAll(s, es).trip, 'p-sky')).toBe(t.start);
  });
});
