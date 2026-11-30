// Auto-Plan does not leave hours of standing around for an evening place to open (ship test round 6: F2).
import { describe, expect, it } from 'vitest';
import { autoPlan, applyPlan, checkPlan } from './autoplan';
import { byId, dayEndpoints, dayWindow, simulateDay } from './schedule';
import { seedTrip } from '../data/seed';
import type { Trip } from '../types';

function waits(t: Trip) {
  const ps = byId(t);
  return Object.entries(t.days).map(([d, ids]) => {
    const ep = dayEndpoints(t, d);
    const s = simulateDay(d, ids.map((id) => ps.get(id)!), ep.start, dayWindow(d, t.bookings), t.weight, false, ep.end);
    return { d, max: Math.max(0, ...s.rows.map((r) => r.wait)) };
  });
}

describe('Auto-Plan waits', () => {
  it('GAP1 the starter trip has no wait of an hour or more on any day, and every rule is still kept', () => {
    for (const w of [0, 1, 2] as const) {
      const t = seedTrip();
      const r = autoPlan(t, w);
      expect(checkPlan(t, r, w)).toEqual([]);
      const planned = applyPlan(t, r, w);
      const long = waits(planned).filter((x) => x.max >= 60);
      expect(long, `weight ${w}`).toEqual([]);
    }
  });
});
