// Two people move stops out of the same day at the same moment (ship test round 6: F1).
import { describe, expect, it } from 'vitest';
import type { Trip } from '../types';
import { applyAll, diffTrips, envelope, startShared, type Member } from './changes';
import { movePlace } from '../plan/trip';
import { seedTrip } from '../data/seed';
import { CATALOGUE } from '../data/places';

const member = (id: string): Member => ({ id, name: id, color: '#000000', joinedAt: '2026-11-28T00:00:00Z' });
const rng = (seed: number) => () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);

/** a trip with five stops on day 1 */
function dayOfFive(): Trip {
  const t = seedTrip();
  const ps = CATALOGUE.slice(0, 5);
  const ids = ps.map((p) => p.id);
  return { ...t, places: ps, wishlist: [], unplaced: [], days: { [t.start]: ids } };
}
const where = (t: Trip, id: string) => Object.entries(t.days).find(([, xs]) => xs.includes(id))?.[0] ?? (t.wishlist.includes(id) ? 'wish' : 'unplaced');

describe('moves made at the same moment', () => {
  it('MR1 both people\'s moves out of the same day are kept, whatever stops they pick', () => {
    const r = rng(7);
    const base = dayOfFive();
    const d1 = base.start;
    const days = [1, 2, 3].map((n) => new Date(Date.parse(d1) + n * 86_400_000).toISOString().slice(0, 10)).filter((d) => d <= base.end);
    expect(days.length).toBeGreaterThan(1);
    for (let n = 0; n < 200; n++) {
      const s0 = applyAll(startShared(base), ['dan', 'mia'].map((id) => envelope(id, { kind: 'join', member: member(id) })));
      const ids = base.days[d1];
      const a = ids[Math.floor(r() * 5)];
      let b = ids[Math.floor(r() * 5)];
      if (b === a) b = ids[(ids.indexOf(a) + 1) % 5];
      const toA = days[Math.floor(r() * days.length)], toB = days[Math.floor(r() * days.length)];
      // both start from the same view; Dan's move reaches the server first, Mia's is made on her stale view
      const dan = diffTrips(s0.trip, movePlace(s0.trip, a, toA, Math.floor(r() * 3))).map((c) => envelope('dan', c));
      const mia = diffTrips(s0.trip, movePlace(s0.trip, b, toB, Math.floor(r() * 3))).map((c) => envelope('mia', c));
      const s = applyAll(s0, [...dan, ...mia]);
      expect(where(s.trip, a), `trial ${n}: Dan's move of ${a}`).toBe(toA);
      expect(where(s.trip, b), `trial ${n}: Mia's move of ${b}`).toBe(toB);
      // and a move sends exactly one change, for the place that moved
      expect(mia.filter((e) => e.change.kind === 'move').map((e) => (e.change as { id: string }).id)).toEqual([b]);
    }
  });
});
