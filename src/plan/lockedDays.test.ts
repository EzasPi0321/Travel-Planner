// Locked days: Auto-Plan leaves them exactly as they are and plans only the other days.
import { describe, expect, it } from 'vitest';
import { autoPlan, applyPlan, checkPlan } from './autoplan';
import { setDayLock, shiftTripDates, swapDays } from './trip';
import { diffTrips } from '../collab/changes';
import { changeSchema } from '../collab/schema';
import { seedTrip } from '../data/seed';
import { addDays, tripDays } from '../dates';

const planned = (w: 0 | 1 | 2 = 1) => { const t = seedTrip(); return applyPlan(t, autoPlan(t, w), w); };

describe('locked days', () => {
  it('LD1 a locked day keeps its stops in the same order, and its stops go nowhere else', () => {
    for (const w of [0, 1, 2] as const) {
      const t0 = planned(w);
      const days = tripDays(t0.start, t0.end);
      const d = days.find((x) => (t0.days[x] ?? []).length >= 2)!;
      // turn the locked day's order around, so a re-plan would normally change it
      const mine = [...t0.days[d]].reverse();
      const t = setDayLock({ ...t0, days: { ...t0.days, [d]: mine } }, d, true);
      const r = autoPlan(t, w);
      expect(r.days[d]).toEqual(mine);
      for (const other of days) if (other !== d) for (const id of mine) expect(r.days[other] ?? []).not.toContain(id);
      expect(checkPlan(t, r, w).filter((v) => v.date !== d)).toEqual([]);
    }
  });

  it('LD2 Auto-Plan adds nothing to a locked day, even an empty one', () => {
    const t0 = seedTrip();
    const d = t0.start;
    const t = setDayLock(t0, d, true);
    const r = autoPlan(t, 1);
    expect(r.days[d]).toEqual([]);
    // every stop is still accounted for: placed on another day or listed as did not fit
    expect(checkPlan(t, r, 1)).toEqual([]);
  });

  it('LD3 every day locked: nothing moves, and the wishlist says why', () => {
    const t0 = planned();
    const all = tripDays(t0.start, t0.end);
    let t = { ...t0, wishlist: [...t0.wishlist] };
    for (const d of all) t = setDayLock(t, d, true);
    const extra = t.places.find((p) => !Object.values(t.days).flat().includes(p.id));
    const r = autoPlan(t, 1);
    for (const d of all) expect(r.days[d]).toEqual(t.days[d] ?? []);
    if (extra) expect(r.unplaced.find((u) => u.id === extra.id)?.why).toMatch(/locked/);
  });

  it('LD4 a ticket on a locked day it is not on is held back, not dropped onto the day', () => {
    const t0 = seedTrip();
    const p = t0.places[0];
    const day = addDays(t0.start, 1);
    const t = setDayLock({ ...t0, places: t0.places.map((x) => (x.id === p.id ? { ...x, fixed: { date: day, time: '10:00' } } : x)) }, day, true);
    const r = autoPlan(t, 1);
    expect(r.days[day]).toEqual([]);
    expect(r.unplaced.find((u) => u.id === p.id)?.why).toMatch(/ticket day is locked/);
  });

  it('LD5 unlocking removes the setting; the lock moves with a swap and with new dates', () => {
    const t0 = planned();
    const [a, b] = tripDays(t0.start, t0.end);
    const locked = setDayLock(t0, a, true);
    expect(locked.lockedDays).toEqual({ [a]: true });
    expect(setDayLock(locked, a, false).lockedDays).toBeUndefined();
    expect(swapDays(locked, a, b).lockedDays).toEqual({ [b]: true });
    expect(shiftTripDates(locked, addDays(t0.start, 3), addDays(t0.end, 3)).lockedDays).toEqual({ [addDays(a, 3)]: true });
  });

  it('LD6 a lock syncs to the group as its own change, and the server accepts it', () => {
    const t0 = planned();
    const d = t0.start;
    const changes = diffTrips(t0, setDayLock(t0, d, true));
    expect(changes).toEqual([{ kind: 'dayLock', date: d, on: true }]);
    expect(changeSchema.safeParse(changes[0]).success).toBe(true);
    expect(diffTrips(setDayLock(t0, d, true), t0)).toEqual([{ kind: 'dayLock', date: d, on: false }]);
  });
});
