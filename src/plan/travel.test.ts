// Travel time per day and for the trip: the total, split into transport and walking.
import { describe, expect, it } from 'vitest';
import { applyPlan, autoPlan } from './autoplan';
import { travelSplit } from './schedule';
import { simulateTrip, summarize } from './trip';
import { seedTrip } from '../data/seed';
import { CATALOGUE } from '../data/places';
import { dur } from '../dates';

describe('travel time', () => {
  it('T1 a day\'s transport and walking add up to its travel time, and the trip total adds up the days, across random plans', () => {
    let seed = 3;
    const r = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    for (let i = 0; i < 40; i++) {
      const pick = [...CATALOGUE].sort(() => r() - 0.5).slice(0, 4 + Math.floor(r() * 12));
      const w = (i % 3) as 0 | 1 | 2;
      const t0 = { ...seedTrip(), places: pick, wishlist: pick.map((p) => p.id), days: {}, unplaced: [], weight: w };
      const t = applyPlan(t0, autoPlan(t0, w), w);
      const sims = simulateTrip(t);
      let walk = 0, transport = 0;
      for (const d of sims) {
        const s = travelSplit(d);
        expect(s.total).toBe(d.moveMin);
        expect(s.transport + s.walk).toBe(s.total);
        expect(s.walk).toBe([...d.rows.map((x) => x.leg), ...(d.back ? [d.back] : [])].filter((l) => l.walk).reduce((m, l) => m + l.min, 0));
        walk += s.walk; transport += s.transport;
      }
      const sum = summarize(t);
      expect(sum.walkMin).toBe(walk);
      expect(sum.transportMin).toBe(transport);
      expect(sum.walkMin + sum.transportMin).toBe(sum.moveMin);
    }
  });

  it('T2 short times read as minutes, an hour or more as hours and minutes', () => {
    expect(dur(45)).toBe('45m');
    expect(dur(60)).toBe('1h 00m');
    expect(dur(125)).toBe('2h 05m');
  });
});
