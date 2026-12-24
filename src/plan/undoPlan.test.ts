// Undo for Auto-Plan stays after later edits, and never takes those edits with it.
import { describe, expect, it } from 'vitest';
import { applyAll, diffTrips, envelope, startShared, type Member } from '../collab/changes';
import { checkChange } from '../collab/schema';
import { seedTrip } from '../data/seed';
import type { Trip } from '../types';
import { applyPlan, autoPlan } from './autoplan';
import { movePlace, removePlace, setDayNote, shiftTripDates, whereIs } from './trip';
import { planRunText, undoPlanRun } from './undoPlan';
import { tripDays } from '../dates';

const plan = (t: Trip, w: 0 | 1 | 2 = t.weight): Trip => {
  const r = autoPlan(t, w);
  return { ...applyPlan(t, r, w), unplacedWhy: Object.fromEntries(r.unplaced.map((u) => [u.id, u.why])) };
};
const where = (t: Trip) => ({ days: Object.fromEntries(Object.entries(t.days).filter(([, x]) => x.length)), wishlist: t.wishlist, unplaced: t.unplaced });
/** a trip arranged by hand: every stop in the wishlist dealt out over the days */
const byHand = (): Trip => {
  let t = seedTrip(); const days = tripDays(t.start, t.end);
  [...t.wishlist].forEach((id, i) => { if (i % 4) t = movePlace(t, id, days[(i * 3) % days.length]); });
  const { pinned: _p, ...rest } = t; void _p; // not pinned, so the plan is free to move them
  return rest;
};
const oneOf = (t: Trip) => { const d = Object.keys(t.days).find((x) => t.days[x].length > 0)!; return { id: t.days[d][0], day: d, other: tripDays(t.start, t.end).find((x) => x !== d)! }; };

describe('undo Auto-Plan', () => {
  it('UP1 with nothing done since, the trip is exactly as it was', () => {
    const before = byHand(), after = plan(before);
    expect(where(after)).not.toEqual(where(before));
    const u = undoPlanRun(after, { before, after })!;
    expect(where(u.trip)).toEqual(where(before));
    expect(u).toMatchObject({ kept: 0, trip: { planned: false } });
    expect(u.trip.before).toBeUndefined();
    expect(u.trip.unplacedWhy).toBeUndefined();
  });

  it('UP2 after a later move and a day note, both stay and the rest goes back', () => {
    const before = byHand(), after = plan(before), { id, day, other } = oneOf(after);
    const now = setDayNote(movePlace(after, id, other), day, 'Bring cash');
    const u = undoPlanRun(now, { before, after })!;
    expect(u.kept).toBe(1);
    expect(whereIs(u.trip, id)).toBe(other);
    expect(u.trip.dayNotes).toEqual({ [day]: 'Bring cash' });
    for (const p of before.places) if (p.id !== id) expect(whereIs(u.trip, p.id), p.id).toBe(whereIs(before, p.id));
  });

  it('UP3 a stop removed since stays removed, and no stop is lost or doubled', () => {
    const before = byHand(), after = plan(before), { id } = oneOf(after);
    const u = undoPlanRun(removePlace(after, id), { before, after })!;
    const all = [...Object.values(u.trip.days).flat(), ...u.trip.wishlist, ...u.trip.unplaced];
    expect(all).not.toContain(id);
    expect([...all].sort()).toEqual(before.places.map((p) => p.id).filter((x) => x !== id).sort());
  });

  it('UP4 a second plan is taken back to the first one, which can still be taken back', () => {
    const start = byHand(), first = plan(start, 0), second = plan(first, 2);
    expect(where(second)).not.toEqual(where(first)); // or this checks nothing
    const u = undoPlanRun(second, { before: first, after: second })!;
    expect(where(u.trip)).toEqual(where(first));
    expect(u.trip).toMatchObject({ weight: 0, planned: true, before: first.before });
    expect(where(undoPlanRun(first, { before: start, after: first })!.trip)).toEqual(where(start));
  });

  it('UP5 nothing is offered once the dates moved, it was already undone, or someone planned again', () => {
    const before = byHand(), after = plan(before), { id, other } = oneOf(after);
    const later = (d: string) => new Date(Date.parse(d + 'T00:00:00Z') + 86_400_000).toISOString().slice(0, 10);
    expect(undoPlanRun(shiftTripDates(after, later(after.start), later(after.end)), { before, after })).toBeNull();
    expect(undoPlanRun(before, { before, after })).toBeNull();
    expect(undoPlanRun({ ...movePlace(after, id, other), planned: true }, { before, after })).toBeNull();
  });

  it('UP6 in a group, a friend’s move made since is kept for everyone, and every change is accepted', () => {
    const member = (x: string): Member => ({ id: x, name: x, color: '#000000', joinedAt: '2026-11-28T00:00:00Z' });
    const before = byHand();
    let s = applyAll(startShared(before), ['dan', 'mia'].map((x) => envelope(x, { kind: 'join', member: member(x) })));
    const send = (who: string, next: Trip) => { const es = diffTrips(s.trip, next).map((c) => envelope(who, c)); for (const e of es) expect(checkChange(e.change)).toBeTruthy(); s = applyAll(s, es); };
    const was = s.trip;
    send('dan', plan(was)); const after = s.trip;
    const { id, other } = oneOf(after);
    send('mia', movePlace(after, id, other));
    send('dan', undoPlanRun(s.trip, { before: was, after })!.trip);
    expect(whereIs(s.trip, id)).toBe(other);
    for (const p of was.places) if (p.id !== id) expect(whereIs(s.trip, p.id), p.id).toBe(whereIs(was, p.id));
  });

  it('UP7 the message says how many stops did not fit', () => {
    const t = seedTrip(), [a, b, c] = t.places.map((p) => p.id);
    expect(planRunText({ ...t, days: { [t.start]: [a, b] }, unplaced: [c] })).toBe('Auto-plan put 2 stops on your days. 1 stop did not fit.');
    expect(planRunText({ ...t, days: { [t.start]: [a] }, unplaced: [] })).toBe('Auto-plan put 1 stop on your days. Everything fits.');
  });
});
