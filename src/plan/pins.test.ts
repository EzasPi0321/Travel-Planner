// Stops moved by hand stay on their day when Auto-Plan runs again (ship test round 8: F2).
import { describe, expect, it } from 'vitest';
import { autoPlan, applyPlan, checkPlan } from './autoplan';
import { movePlace, removePlace } from './trip';
import { seedTrip } from '../data/seed';
import { tripDays } from '../dates';

describe('hand-placed stops', () => {
  it('PN1 a stop moved to a day by hand is still on that day after Plan again, and every rule is kept', () => {
    for (const w of [0, 1, 2] as const) {
      const t0 = applyPlan(seedTrip(), autoPlan(seedTrip(), w), w);
      const days = tripDays(t0.start, t0.end);
      // move a stop from wherever Auto-Plan put it to another day
      const id = Object.values(t0.days).flat().find((x) => !t0.places.find((p) => p.id === x)!.fixed)!;
      const from = days.find((d) => t0.days[d]?.includes(id))!;
      const to = days.find((d) => d !== from)!;
      const moved = movePlace(t0, id, to);
      expect(moved.pinned?.[id]).toBe(to);
      const r = autoPlan(moved, w);
      expect(r.days[to]).toContain(id);
      expect(checkPlan(moved, r, w)).toEqual([]);
    }
  });

  it('PN2 moving it back to the wishlist or removing it forgets the pin', () => {
    const t0 = seedTrip();
    const id = t0.places[0].id;
    const pinned = movePlace(t0, id, t0.start);
    expect(movePlace(pinned, id, 'wish').pinned).toBeUndefined();
    expect(removePlace(pinned, id).pinned).toBeUndefined();
  });

  it('PN3 an afternoon landing still gets an evening stop, not an empty day (round 8: F4)', () => {
    const t0 = seedTrip();
    const flight = { id: 'f', kind: 'flight' as const, title: 'QF25', events: [{ type: 'arrive' as const, date: t0.start, time: '14:30', where: 'HND', pos: { lat: 35.549, lng: 139.78 } }] };
    for (const w of [0, 1, 2] as const) {
      const t = { ...t0, bookings: [flight] };
      const r = autoPlan(t, w);
      expect(checkPlan(t, r, w)).toEqual([]);
      expect(r.days[t.start].length, `weight ${w}`).toBeGreaterThan(0);
    }
  });
});

