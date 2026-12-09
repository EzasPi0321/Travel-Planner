import { describe, expect, it } from 'vitest';
import { seedTrip } from '../../data/seed';
import { autoPlan, applyPlan } from '../../plan/autoplan';
import { shiftTripDates } from '../../plan/trip';
import { googleMapsDayUrl, formatTripItinerary } from './routeExport';
import { suggestFromCatalogue } from '../suggest/placeSuggest';

describe('route & itinerary export', () => {
  it('builds a valid multi-stop Google Maps URL without transit+waypoints conflict', () => {
    const t = applyPlan(seedTrip(), autoPlan(seedTrip(), 1), 1);
    const day = Object.keys(t.days).find((d) => t.days[d].length > 1)!;
    const places = t.days[day].map((id) => t.places.find((p) => p.id === id)!);
    const res = googleMapsDayUrl(places, t.base, t.base);
    expect(res).toBeTruthy();
    expect(res!.url.startsWith('https://www.google.com/maps/dir/?')).toBe(true);
    expect(res!.url).toContain('waypoints=');
    expect(res!.url).toContain('travelmode=walking');
    expect(res!.url).not.toContain('travelmode=transit');
    expect(new URL(res!.url).searchParams.get('waypoints')).toContain(`${places[1].lat.toFixed(6)},${places[1].lng.toFixed(6)}`);
    expect(googleMapsDayUrl([])).toBeNull();
  });

  it('formats a readable Markdown itinerary with trip title, days, and wishlist', () => {
    const t = applyPlan(seedTrip(), autoPlan(seedTrip(), 1), 1);
    const md = formatTripItinerary(t);
    expect(md).toContain(`# ${t.name}`);
    expect(md).toContain('## Day 1');
  });
});

describe('curated place suggestions', () => {
  it('returns unvisited non-station places from the catalogue', () => {
    const t = seedTrip();
    const have = new Set(t.places.map((p) => p.id));
    const sugs = suggestFromCatalogue(t, have, 5);
    expect(sugs.length).toBe(5);
    for (const s of sugs) {
      expect(have.has(s.id)).toBe(false);
      expect(s.id).not.toBe('tokyostn');
    }
  });
});

describe('shiftTripDates', () => {
  it('shifts planned days along with new dates while keeping fixed ticket dates unchanged', () => {
    const t = applyPlan(seedTrip(), autoPlan(seedTrip(), 1), 1);
    const origCount = Object.values(t.days).flat().length;
    const ticketed = t.places.filter((p) => p.fixed);
    const shifted = shiftTripDates(t, '2026-12-10', '2026-12-12');
    expect(shifted.start).toBe('2026-12-10');
    expect(shifted.end).toBe('2026-12-12');
    expect(shifted.planned).toBe(true);
    expect(Object.values(shifted.days).flat().length).toBe(origCount - ticketed.length);
    for (const p of ticketed) {
      const updated = shifted.places.find((x) => x.id === p.id)!;
      expect(updated.fixed?.date).toBe(p.fixed?.date);
      expect(shifted.wishlist).toContain(p.id);
    }
  });
});

describe('day routes on a phone', () => {
  it('RX1 a long day splits into parts of at most 3 stops between the ends, sharing their end stop, none dropped', async () => {
    const { googleMapsDayRoutes, WAYPOINTS_PHONE } = await import('./routeExport');
    const places = Array.from({ length: 9 }, (_, i) => ({ id: `p${i}`, name: `Stop ${i + 1}`, lat: 35 + i / 100, lng: 139, dur: 60 }));
    const parts = googleMapsDayRoutes(places as never, undefined, undefined, WAYPOINTS_PHONE);
    expect(parts.map((p) => [p.first, p.last])).toEqual([[1, 5], [5, 9]]);
    for (const p of parts) expect((new URL(p.url).searchParams.get('waypoints') ?? '').split('|').length).toBeLessThanOrEqual(3);
    expect(googleMapsDayRoutes(places as never).length).toBe(1);
  });
});

describe('walking routes and long rides', () => {
  it('RX2 a booked train from Tokyo starts no walking route to Kusatsu: each area gets its own', async () => {
    const { googleMapsDayRoutes } = await import('./routeExport');
    const at = (name: string, lat: number, lng: number) => ({ id: name, name, lat, lng, dur: 60 });
    const day = [at('TO BOOK · train from Ueno', 35.7138, 139.7773), at('Sainokawara Park', 36.6236, 138.5918), at('Yubatake', 36.6223, 138.5965), at('Netsu-no-yu', 36.6219, 138.5961)];
    expect(googleMapsDayRoutes(day as never).map((r) => [r.first, r.last])).toEqual([[2, 4]]);
  });
});
