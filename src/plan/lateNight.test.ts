// No end of day: a night out runs as late as it does, and only a ride after the last train is flagged.
import { describe, expect, it } from 'vitest';
import { closeMin, nightPlace, pastLastTrain, simulateDay, DAY_START, DAY_END } from './schedule';
import { autoPlan, applyPlan, checkPlan } from './autoplan';
import { simulateTrip } from './trip';
import { leg } from './geo';
import { emptyTrip } from '../data/seed';
import { CATALOGUE } from '../data/places';
import type { Place, Trip } from '../types';

const hotel = { lat: 35.6896, lng: 139.7006, name: 'Shinjuku hotel' };
const atom: Place = { id: 'atom', name: 'ATOM SHIBUYA', lat: 35.6595, lng: 139.6982, dur: 300, open: '22:00', close: '04:30', custom: true };
const day = { start: DAY_START, end: DAY_END };

describe('late nights', () => {
  it('LN1 hours past midnight close the next morning; no hours, no limit', () => {
    expect(closeMin(atom)).toBe(28 * 60 + 30);
    expect(nightPlace(atom)).toBe(true);
    expect(closeMin({ ...atom, open: '10:00', close: '00:00' })).toBe(24 * 60);
    expect(closeMin({ ...atom, open: undefined, close: undefined })).toBeGreaterThan(30 * 60);
    expect(nightPlace({ ...atom, open: '10:00', close: '20:00' })).toBe(false);
  });

  it('LN2 a club from 22:00 to 03:00 keeps its hours, does not run past any end of day, and flags the ride home after the last train', () => {
    const sim = simulateDay('2027-03-20', [{ ...atom, dur: 300 }], hotel, day, 1, false, hotel);
    const r = sim.rows[0];
    expect(r.start).toBe(22 * 60);
    expect(r.problems).not.toContain('too-late');
    expect(r.problems).not.toContain('over-time');
    expect(r.problems).toContain('last-train');
    // a heads-up, not a broken day
    expect(sim.ok).toBe(true);
    // home by 23:00: no flag
    const early = simulateDay('2027-03-20', [{ ...atom, open: '19:00', close: '04:30', dur: 120 }], hotel, day, 1, false, hotel);
    expect(early.rows[0].problems).toEqual([]);
  });

  it('LN3 a walk home is never flagged, a train at 00:30 or 04:00 is, one at 05:30 is not', () => {
    const train = leg(hotel, { lat: 35.7148, lng: 139.7967 }, 1);
    expect(train.walk).toBeFalsy();
    expect(pastLastTrain(train, 24 * 60 + 30)).toBe(true);
    expect(pastLastTrain(train, 4 * 60)).toBe(true);
    expect(pastLastTrain(train, 5 * 60 + 30)).toBe(false);
    expect(pastLastTrain(train, 23 * 60)).toBe(false);
    expect(pastLastTrain({ ...train, walk: true }, 24 * 60 + 30)).toBe(false);
  });

  it('LN4 Auto-Plan puts a night place at night, past 21:00, and keeps every rule', () => {
    const base: Trip = { ...emptyTrip(new Date('2027-03-20T00:00:00Z')), end: '2027-03-22', base: hotel };
    const places = [...CATALOGUE.filter((p) => (p.city ?? 'Tokyo') === 'Tokyo').slice(0, 6), atom];
    const t: Trip = { ...base, places, wishlist: places.map((p) => p.id) };
    const r = autoPlan(t, 1);
    expect(checkPlan(t, r, 1)).toEqual([]);
    expect(r.unplaced.map((u) => u.id)).not.toContain('atom');
    const row = simulateTrip(applyPlan(t, r, 1), 1).flatMap((s) => s.rows).find((x) => x.place.id === 'atom')!;
    expect(row.start).toBeGreaterThanOrEqual(22 * 60);
  });
});
