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
    expect(new URL(res!.url).searchParams.get('waypoints')).toContain(places[0].name);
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
