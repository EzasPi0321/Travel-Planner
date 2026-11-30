// A trip with no start location (no base, no hotel): each day begins at its first stop and ends at its last.
import { describe, expect, it } from 'vitest';
import type { Trip } from '../types';
import { applyPlan, autoPlan, checkPlan, poolOf } from './autoplan';
import { dayEndpoints, simulateDay } from './schedule';
import { simulateTrip, summarize } from './trip';
import { seedTrip } from '../data/seed';
import { CATALOGUE } from '../data/places';
import { applyAll, diffTrips, envelope, startShared } from '../collab/changes';
import { checkChange } from '../collab/schema';

const noStart = (t: Trip): Trip => { const { base: _b, ...rest } = t; void _b; return rest; };

describe('a trip with no start location', () => {
  it('N1 a day starts at its first stop, ends at its last, and its moving time is the sum of the legs between stops', () => {
    const t = noStart(seedTrip());
    const ep = dayEndpoints(t, t.start);
    expect(ep).toEqual({ start: null, end: null });
    const ps = t.places.slice(0, 4);
    const s = simulateDay(t.start, ps, ep.start, { start: 9 * 60, end: 21 * 60 }, 1, false, ep.end);
    expect(s.rows[0].leg.none).toBe(true);
    expect(s.rows[0].leg.min).toBe(0);
    expect(s.rows[0].arrive).toBe(Math.max(9 * 60, s.rows[0].start));
    expect(s.back).toBeNull();
    expect(s.moveMin).toBe(s.rows.reduce((m, r) => m + r.leg.min, 0));
  });

  it('N2 Auto-Plan with no start keeps every rule and every place, across many random trips', () => {
    let seed = 7;
    const r = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    for (let i = 0; i < 60; i++) {
      const pick = [...CATALOGUE].sort(() => r() - 0.5).slice(0, 4 + Math.floor(r() * 12));
      const t = noStart({ ...seedTrip(), places: pick, wishlist: pick.map((p) => p.id), days: {}, unplaced: [] });
      const plan = autoPlan(t, (i % 3) as 0 | 1 | 2);
      expect(checkPlan(t, plan, (i % 3) as 0 | 1 | 2)).toEqual([]);
      const after = applyPlan(t, plan, (i % 3) as 0 | 1 | 2);
      expect(poolOf(after).sort()).toEqual(pick.map((p) => p.id).sort());
      for (const d of simulateTrip(after)) expect(d.back).toBeNull();
      expect(Number.isFinite(summarize(after).moveMin)).toBe(true);
    }
  });

  it('N3 a hotel booking still gives the days its start, and clearing the start in a group reaches everyone', () => {
    const t = noStart(seedTrip());
    const hotel = { id: 'h', kind: 'hotel' as const, title: 'Hotel Gracery Shinjuku', events: [
      { type: 'checkin' as const, date: t.start, time: '15:00', where: 'Shinjuku', pos: { lat: 35.6949, lng: 139.7017 } },
      { type: 'checkout' as const, date: t.end, time: '11:00', where: 'Shinjuku', pos: { lat: 35.6949, lng: 139.7017 } },
    ] };
    const withHotel = { ...t, bookings: [hotel] };
    expect(dayEndpoints(withHotel, t.start).end?.name).toBe('Hotel Gracery Shinjuku');
    const a = seedTrip();
    const cs = diffTrips(a, noStart(a));
    expect(cs).toEqual([{ kind: 'meta', patch: { base: null } }]);
    expect(cs.every((c) => checkChange(c))).toBe(true);
    const s = applyAll(startShared(a), [envelope('aki', { kind: 'join', member: { id: 'aki', name: 'Aki', color: '#000000', joinedAt: '' } }), ...cs.map((c) => envelope('aki', c))]);
    expect(s.trip.base).toBeUndefined();
  });
});
