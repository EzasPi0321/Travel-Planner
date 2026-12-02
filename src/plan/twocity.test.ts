// A Tokyo + Kyoto trip before any hotel is booked (ship test round 7: F2).
import { describe, expect, it } from 'vitest';
import { autoPlan, applyPlan, checkPlan, UNEVEN } from './autoplan';
import { fare, leg } from './geo';
import { simulateTrip, summarize } from './trip';
import { dayEndpoints } from './schedule';
import { emptyTrip } from '../data/seed';
import { CATALOGUE } from '../data/places';
import type { Trip } from '../types';

function tokyoKyoto(): Trip {
  const t = { ...emptyTrip(new Date('2027-03-22T00:00:00Z')), end: '2027-03-28' };
  const tokyo = CATALOGUE.filter((p) => (p.city ?? 'Tokyo') === 'Tokyo').slice(0, 9);
  const kyoto = CATALOGUE.filter((p) => p.city === 'Kyoto').slice(0, 6);
  const places = [...tokyo, ...kyoto];
  return { ...t, places, wishlist: places.map((p) => p.id) };
}

describe('two cities, no hotel yet', () => {
  it('TC1 a Tokyo to Kyoto ride costs about ¥14,000, not ¥480', () => {
    const tokyoStn = { lat: 35.6812, lng: 139.7671 }, kyotoStn = { lat: 34.9858, lng: 135.7588 };
    expect(fare(tokyoStn, kyotoStn)).toBeGreaterThan(12_000);
    expect(fare(tokyoStn, kyotoStn)).toBeLessThan(16_000);
    expect(leg(tokyoStn, kyotoStn, 1).mode).toBe('shinkansen');
    // city rides are unchanged
    expect(fare(tokyoStn, { lat: 35.7148, lng: 139.7967 })).toBe(210);
  });

  it('TC2 each city gets consecutive days, no day is a Shinkansen return trip, and every rule is kept', () => {
    for (const w of [0, 1, 2] as const) {
      const t = tokyoKyoto();
      const r = autoPlan(t, w);
      expect(checkPlan(t, r, w)).toEqual([]);
      const planned = applyPlan(t, r, w);
      const byId = new Map(planned.places.map((p) => [p.id, p]));
      const cityOfDay = Object.keys(planned.days).sort().filter((d) => planned.days[d].length)
        .map((d) => (planned.days[d].map((id) => byId.get(id)!.city ?? 'Tokyo').filter((c) => c === 'Kyoto').length * 2 > planned.days[d].length ? 'Kyoto' : 'Tokyo'));
      // Tokyo days then Kyoto days, never back and forth
      expect(cityOfDay.join(','), `weight ${w}`).toMatch(/^(Tokyo,)*Tokyo(,Kyoto)+$|^(Kyoto,)*Kyoto(,Tokyo)+$/);
      const longLegs = simulateTrip(planned, w).flatMap((d) => [...d.rows.map((x) => x.leg), ...(d.back ? [d.back] : [])]).filter((l) => l.mode === 'shinkansen');
      expect(longLegs, `weight ${w}`).toEqual([]);
    }
  });

  it('TC3 Shinkansen fares stay out of the IC-card and subway-pass sums', () => {
    const t = tokyoKyoto();
    const planned = applyPlan(t, autoPlan(t, 1), 1);
    const s = summarize(planned);
    expect(s.pass.payg).toBeLessThan(5_000);
  });

  it('TC4 after the last check-out the day does not go back to that hotel (round 7: F3)', () => {
    const t = tokyoKyoto();
    const pos = { lat: 35.0094, lng: 135.7681 };
    const hotel = { id: 'h-kyoto', kind: 'hotel' as const, title: 'Hotel Gracery Kyoto Sanjo', events: [
      { type: 'checkin' as const, date: '2027-03-25', time: '15:00', where: 'Kyoto', pos },
      { type: 'checkout' as const, date: '2027-03-28', time: '11:00', where: 'Kyoto', pos }] };
    const ep = dayEndpoints({ ...t, bookings: [hotel] }, '2027-03-28');
    expect(ep.start?.name).toBe('Hotel Gracery Kyoto Sanjo');
    expect(ep.end).toBeNull();
    expect(dayEndpoints({ ...t, bookings: [hotel] }, '2027-03-26').end?.name).toBe('Hotel Gracery Kyoto Sanjo');
  });

  it('TC5 days are even: no packed day next to a nearly empty one, with hotels booked or not (round 7: F9)', () => {
    const tk = { lat: 35.6948, lng: 139.7016 }, ky = { lat: 35.0094, lng: 135.7681 };
    const hotels = [
      { id: 'h1', kind: 'hotel' as const, title: 'Hotel Gracery Shinjuku', events: [
        { type: 'checkin' as const, date: '2027-03-22', time: '15:00', where: 'Shinjuku', pos: tk },
        { type: 'checkout' as const, date: '2027-03-25', time: '11:00', where: 'Shinjuku', pos: tk }] },
      { id: 'h2', kind: 'hotel' as const, title: 'Hotel Gracery Kyoto Sanjo', events: [
        { type: 'checkin' as const, date: '2027-03-25', time: '15:00', where: 'Kyoto', pos: ky },
        { type: 'checkout' as const, date: '2027-03-28', time: '11:00', where: 'Kyoto', pos: ky }] },
    ];
    for (const bookings of [[], hotels]) for (const w of [0, 1, 2] as const) {
      const t = { ...tokyoKyoto(), bookings };
      const r = autoPlan(t, w);
      expect(checkPlan(t, r, w), `hotels ${bookings.length} weight ${w}`).toEqual([]);
      const counts = Object.values(r.days).filter((d) => d.length).map((d) => d.length);
      expect(Math.max(...counts) - Math.min(...counts), `hotels ${bookings.length} weight ${w}: ${counts}`).toBeLessThan(UNEVEN);
    }
  });
});

