// A Tokyo + Kyoto trip before any hotel is booked (ship test round 7: F2).
import { describe, expect, it } from 'vitest';
import { autoPlan, applyPlan, checkPlan } from './autoplan';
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

  it('TC2 each city gets consecutive days, the move day starts with the Shinkansen, no return day trips, every rule kept', () => {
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
      // exactly one Shinkansen: the ride to the other city, first thing on its first day (round 8: F3); no return day trips
      const sims = simulateTrip(planned, w);
      const longLegs = sims.flatMap((d) => [...d.rows.map((x, i) => ({ l: x.leg, first: i === 0, date: d.date })), ...(d.back ? [{ l: d.back, first: false, date: d.date }] : [])]).filter((x) => x.l.mode === 'shinkansen');
      expect(longLegs.length, `weight ${w}`).toBe(1);
      expect(longLegs[0].first, `weight ${w}`).toBe(true);
      expect(longLegs[0].l.yen, `weight ${w}`).toBeGreaterThan(12_000);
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

  it('TC5 days are even in time: no long day next to a short one, with hotels booked or not (rounds 7 and 8: F9, F5)', () => {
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
      // even by time, not by count: a Shinkansen day with one stop is as long as a city day with four (round 8: F5)
      // full days only (a move day and the last morning are short by nature), compared within each city: stops never
      // move between Tokyo and Kyoto to even things out
      const planned = applyPlan(t, r, w);
      const byCity = new Map<string, number[]>();
      for (const d of simulateTrip(planned, w).filter((x) => x.rows.length && !x.pre && x.date !== t.end)) {
        const city = d.rows.filter((x) => x.place.city === 'Kyoto').length * 2 > d.rows.length ? 'Kyoto' : 'Tokyo';
        const span = (d.back ? d.backAt : d.rows[d.rows.length - 1].end) - (d.rows[0].arrive - d.rows[0].leg.min);
        byCity.set(city, [...(byCity.get(city) ?? []), span]);
      }
      for (const [city, spans] of byCity) expect(Math.max(...spans) - Math.min(...spans), `hotels ${bookings.length} weight ${w} ${city}: ${spans}`).toBeLessThan(150);
    }
  });

  it('TC6 a short hop is walked, not a 11-minute train, and a week has some walking (round 8: F7)', () => {
    const gion = CATALOGUE.find((p) => p.name.startsWith('Gion'))!, nishiki = CATALOGUE.find((p) => p.name.startsWith('Nishiki'))!;
    expect(leg(gion, nishiki, 1).walk).toBe(true);
    const t = tokyoKyoto();
    const s = summarize(applyPlan(t, autoPlan(t, 1), 1));
    expect(s.walkMin).toBeGreaterThan(0);
  });
});

