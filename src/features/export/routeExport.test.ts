import { describe, expect, it } from 'vitest';
import { seedTrip } from '../../data/seed';
import { autoPlan, applyPlan } from '../../plan/autoplan';
import { googleMapsDayUrl, formatTripItinerary } from './routeExport';
import { suggestFromCatalogue } from '../suggest/placeSuggest';

describe('route & itinerary export', () => {
  it('builds a valid multi-stop Google Maps transit URL for a planned day', () => {
    const t = applyPlan(seedTrip(), autoPlan(seedTrip(), 1), 1);
    const day = Object.keys(t.days).find((d) => t.days[d].length > 0)!;
    const places = t.days[day].map((id) => t.places.find((p) => p.id === id)!);
    const url = googleMapsDayUrl(places, t.base, t.base);
    expect(url).toBeTruthy();
    expect(url!.startsWith('https://www.google.com/maps/dir/?')).toBe(true);
    expect(url).toContain('travelmode=transit');
    expect(url).toContain('waypoints=');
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
  it('returns unvisited places from the catalogue', () => {
    const t = seedTrip();
    const have = new Set(t.places.map((p) => p.id));
    const sugs = suggestFromCatalogue(t, have, 5);
    expect(sugs.length).toBe(5);
    for (const s of sugs) expect(have.has(s.id)).toBe(false);
  });
});
