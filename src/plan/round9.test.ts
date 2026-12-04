import { describe, expect, it } from 'vitest';
import { leg } from './geo';
import { formatTripItinerary } from '../features/export/routeExport';
import { itineraryHtml } from '../features/export/printItinerary';
import { seedTrip } from '../data/seed';

describe('Okinawa and long rides off the rail network', () => {
  it('Naha monorail to Churaumi is a road ride with no fare', () => {
    const l = leg({ lat: 26.2125, lng: 127.6795 }, { lat: 26.6943, lng: 127.8779 }, 1);
    expect(l.mode).toBe('road');
    expect(l.yen).toBe(0);
  });
  it('Tokyo to a Fuji lake is never a shinkansen', () => {
    expect(leg({ lat: 35.6812, lng: 139.7671 }, { lat: 35.4967, lng: 138.6006 }, 1).mode).not.toBe('shinkansen');
  });
});

describe('exports', () => {
  const seed = seedTrip();
  const trip = { ...seed, bookings: [...seed.bookings, { id: 'f1', kind: 'flight' as const, title: 'NH 106', events: [{ type: 'arrive' as const, date: seed.start, time: '07:05', where: 'Haneda' }] }] };
  it('the text itinerary lists flights', () => {
    expect(formatTripItinerary(trip)).toContain('- 07:05 Land · Haneda');
  });
  it('the printable page fits a phone screen', () => {
    expect(itineraryHtml(trip)).toContain('name="viewport"');
  });
});
