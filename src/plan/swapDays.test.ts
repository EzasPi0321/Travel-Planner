// Swap two days' plans: Day 5 with Day 7.
import { describe, expect, it } from 'vitest';
import { applyAll, diffTrips, envelope, startShared, type Member } from '../collab/changes';
import { autoPlan, applyPlan } from './autoplan';
import { setDayLabel, setDayStart, swapDays } from './trip';
import { tripDays } from '../dates';
import { seedTrip } from '../data/seed';
import type { Trip } from '../types';

const member = (id: string): Member => ({ id, name: id, color: '#000000', joinedAt: '2026-11-28T00:00:00Z' });

/** a planned trip with two days that both have stops */
function planned(): { t: Trip; a: string; b: string } {
  const s = { ...seedTrip(), bookings: [] };
  const t = applyPlan(s, autoPlan(s, 1), 1);
  // days with two or more stops and no ticket (a ticketed stop stays on its date: SD2)
  const [a, b] = tripDays(t.start, t.end).filter((d) => (t.days[d] ?? []).length >= 2 && (t.days[d] ?? []).every((id) => !t.places.find((p) => p.id === id)?.fixed));
  return { t, a, b };
}

describe('swap days', () => {
  it('SD1 stops, order, names and start times swap; swapping back gives the same days', () => {
    const { t: t0, a, b } = planned();
    const t = setDayStart(setDayLabel(t0, a, 'Asakusa'), b, '08:00');
    const s = swapDays(t, a, b);
    expect(s.days[a]).toEqual(t.days[b]);
    expect(s.days[b]).toEqual(t.days[a]);
    expect(s.dayLabels).toEqual({ [b]: 'Asakusa' });
    expect(s.dayStarts).toEqual({ [a]: '08:00' });
    // nothing lost or doubled
    const all = (x: Trip) => Object.values(x.days).flat().sort();
    expect(all(s)).toEqual(all(t));
    const back = swapDays(s, b, a);
    expect(back.days[a]).toEqual(t.days[a]);
    expect(back.days[b]).toEqual(t.days[b]);
  });

  it('SD2 a ticketed stop stays on its date; a day with nothing swaps with a full one', () => {
    const { t, a } = planned();
    const ticket = t.places.find((p) => p.fixed)!;
    const d = ticket.fixed!.date;
    const other = tripDays(t.start, t.end).find((x) => x !== d)!;
    const s = swapDays({ ...t, days: { ...t.days, [d]: [...(t.days[d] ?? []).filter((id) => id !== ticket.id), ticket.id] } }, d, other);
    expect(s.days[d]).toContain(ticket.id);
    expect(s.days[other] ?? []).not.toContain(ticket.id);
    const empty = tripDays(t.start, t.end).find((x) => !(t.days[x] ?? []).length);
    if (empty) {
      const e = swapDays(t, a, empty);
      expect(e.days[empty]).toEqual(t.days[a]);
      expect(e.days[a] ?? []).toEqual([]);
    }
  });

  it('SD3 Auto-Plan keeps the swapped days where you put them, and the swap reaches the group', () => {
    const { t, a, b } = planned();
    const s = swapDays(t, a, b);
    for (const id of s.days[a]) expect(s.pinned?.[id]).toBe(a);
    const again = applyPlan(s, autoPlan(s, 1), 1);
    for (const id of s.days[a]) expect(again.days[a]).toContain(id);
    const s0 = applyAll(startShared(t), [envelope('dan', { kind: 'join', member: member('dan') })]);
    const got = applyAll(s0, diffTrips(s0.trip, swapDays(s0.trip, a, b)).map((c) => envelope('dan', c)));
    expect(got.trip.days[a]).toEqual(t.days[b]);
    expect(got.trip.days[b]).toEqual(t.days[a]);
  });
});
