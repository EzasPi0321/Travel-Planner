// The must-not-break properties of Smart Auto-Plan, one test per row of verify/ledger.tsv.
// Level: sampled. Each test plans 300 seeded random trips (1-7 days, 1-30 places, tickets, flights, one or two hotels)
// at all three weights and checks one rule. A pass finds no counterexample in these cases; it proves nothing about the rest.
import { describe, expect, it } from 'vitest';
import type { Booking, Place, Trip } from '../types';
import { autoPlan, applyPlan, checkPlan, poolOf } from './autoplan';
import { simulateTrip } from './trip';
import { CATALOGUE } from '../data/places';
import { addDays, tripDays } from '../dates';

const N = 300;
function* trips(seed0: number): Generator<Trip> {
  let seed = seed0;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const pick = <T,>(xs: T[]) => xs[Math.floor(rnd() * xs.length)];
  for (let n = 0; n < N; n++) {
    const start = `2026-12-${String(1 + Math.floor(rnd() * 20)).padStart(2, '0')}`;
    const end = addDays(start, Math.floor(rnd() * 7));
    const all = tripDays(start, end);
    const tokyo = CATALOGUE.filter((p) => Math.abs(p.lat - 35.68) < 0.3 && Math.abs(p.lng - 139.76) < 0.4);
    const picks = tokyo.filter(() => rnd() < 0.6).slice(0, 1 + Math.floor(rnd() * 30));
    const places: Place[] = picks.map((p) => (rnd() < 0.08 ? { ...p, fixed: { date: pick(all), time: pick(['08:00', '09:30', '11:00', '14:00', '18:30']) } } : { ...p }));
    const bookings: Booking[] = [];
    if (rnd() < 0.5) bookings.push({ id: 'f', kind: 'flight', title: 'f', events: [
      { type: 'arrive', date: all[0], time: pick(['06:00', '11:30', '16:00']), where: 'HND', pos: { lat: 35.549, lng: 139.78 } },
      { type: 'depart', date: all[all.length - 1], time: pick(['10:00', '15:00', '22:00']), where: 'HND', pos: { lat: 35.549, lng: 139.78 } }] });
    if (rnd() < 0.6) {
      // one hotel for the whole stay, or two with a move day in the middle
      const mid = all[Math.floor(all.length / 2)];
      const A = { lat: 35.6812, lng: 139.7671 }, B = { lat: 35.6896, lng: 139.7006 };
      const two = all.length > 2 && rnd() < 0.5;
      bookings.push({ id: 'h1', kind: 'hotel', title: 'Hotel A', events: [
        { type: 'checkin', date: all[0], time: '15:00', where: 'Hotel A', pos: A },
        { type: 'checkout', date: two ? mid : all[all.length - 1], time: '11:00', where: 'Hotel A', pos: A }] });
      if (two) bookings.push({ id: 'h2', kind: 'hotel', title: 'Hotel B', events: [
        { type: 'checkin', date: mid, time: '15:00', where: 'Hotel B', pos: B },
        { type: 'checkout', date: all[all.length - 1], time: '11:00', where: 'Hotel B', pos: B }] });
    }
    yield { version: 1, name: `t${n}`, start, end, travellers: 2, places, days: {}, wishlist: places.map((p) => p.id), unplaced: [], bookings,
      base: { name: 'base', lat: 35.6812, lng: 139.7671 }, weight: 1, planned: false } as Trip;
  }
}
const W = [0, 1, 2] as const;
const rules = (t: Trip, w: 0 | 1 | 2) => checkPlan(t, autoPlan(t, w), w).map((v) => v.rule);

describe('Smart Auto-Plan properties (sampled, 300 trips x 3 weights)', () => {
  it('P1 every place ends up exactly once, on a day or in the did-not-fit list', () => {
    let n = 0;
    for (const t of trips(101)) for (const w of W) {
      const r = autoPlan(t, w);
      const placed = [...Object.values(r.days).flat(), ...r.unplaced.map((u) => u.id)].sort();
      expect(placed, `trip ${n} weight ${w}`).toEqual([...poolOf(t)].sort());
      n++;
    }
  });
  it('P2 no place is ever planned on a weekday it is closed', () => {
    for (const t of trips(202)) for (const w of W) expect(rules(t, w).filter((r) => r === 'closed'), `${t.name} w${w}`).toEqual([]);
  });
  it('P3 every visit fits its opening hours, its ticket time and the free part of the day', () => {
    for (const t of trips(303)) for (const w of W) expect(rules(t, w).filter((r) => ['too-late', 'before-open', 'wrong-day', 'over-time'].includes(r)), `${t.name} w${w}`).toEqual([]);
  });
  it('P4 Auto-Plan never changes or moves a booking', () => {
    for (const t of trips(404)) for (const w of W) {
      const before = JSON.stringify(t.bookings);
      const next = applyPlan(t, autoPlan(t, w), w);
      expect(JSON.stringify(next.bookings), `${t.name} w${w}`).toBe(before);
      expect(JSON.stringify(t.bookings)).toBe(before); // the input trip is not mutated either
    }
  });
  it('P5 times within a day only go forward and a day moving time is the sum of its legs', () => {
    for (const t of trips(505)) for (const w of W) expect(rules(t, w).filter((r) => r === 'time went backwards' || r.startsWith('moving time')), `${t.name} w${w}`).toEqual([]);
  });
  it('P7 planning an already planned trip again gives the same days', () => {
    for (const t of trips(707)) for (const w of W) {
      const once = applyPlan(t, autoPlan(t, w), w);
      expect(JSON.stringify(autoPlan(once, w).days), `${t.name} w${w}`).toBe(JSON.stringify(once.days));
    }
  });
  it('P8 on the same order of stops, Cheapest never costs more yen than Balanced, and Balanced never more than Fastest', () => {
    for (const t of trips(808)) {
      const planned = applyPlan(t, autoPlan(t, 1), 1);
      const yen = ([0, 1, 2] as const).map((w) => simulateTrip(planned, w).map((d) => d.yen));
      yen[0].forEach((_, i) => { expect(yen[2][i], `${t.name} day ${i}`).toBeLessThanOrEqual(yen[1][i]); expect(yen[1][i]).toBeLessThanOrEqual(yen[0][i]); });
    }
  });
  it('P6 Auto-Plan finishes for every catalogue place over 14 days in under 3 seconds', () => {
    const start = '2026-12-01', end = addDays(start, 13);
    const places = CATALOGUE.map((p) => ({ ...p }));
    const t: Trip = { version: 1, name: 'big', start, end, travellers: 1, places, days: {}, wishlist: places.map((p) => p.id), unplaced: [], bookings: [], base: { name: 'b', lat: 35.6812, lng: 139.7671 }, weight: 1, planned: false } as Trip;
    const t0 = performance.now();
    const r = autoPlan(t, 1);
    expect(performance.now() - t0).toBeLessThan(3000);
    expect(checkPlan(t, r)).toEqual([]);
  });
});
