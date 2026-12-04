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

describe('round 9 retry fixes', () => {
  it('Find stays follows the planned days and never borrows a hub from another region', async () => {
    const { localHotelSuggestions } = await import('../import/hotelSearch');
    const s = seedTrip();
    const P = (id: string, name: string, city: string, lat: number, lng: number) => ({ id, name, city, lat, lng, dur: 60 });
    const places = [P('a', 'Senso-ji', 'Tokyo', 35.7148, 139.7967), P('b', 'Ama Beach', 'Zamami', 26.2245, 127.3045), P('c', 'Dotonbori', 'Osaka', 34.6687, 135.5013)];
    const trip = { ...s, start: '2027-03-11', end: '2027-03-15', places, days: { '2027-03-11': ['a'], '2027-03-12': ['b'], '2027-03-13': ['b'], '2027-03-14': ['c'] } };
    const stays = localHotelSuggestions(trip).map((x) => [x.city, x.checkIn, x.checkOut, x.hotelIdea]);
    expect(stays).toEqual([
      ['Tokyo', '2027-03-11', '2027-03-12', expect.stringContaining('(Tokyo)')],
      ['Zamami', '2027-03-12', '2027-03-14', 'Zamami'],
      ['Osaka', '2027-03-14', '2027-03-15', expect.stringContaining('(Osaka)')],
    ]);
  });
  it('a route leaves out Lunch and Dinner and needs two real stops', async () => {
    const { googleMapsDayUrl } = await import('../features/export/routeExport');
    const P = (name: string, lat: number) => ({ id: name, name, lat, lng: 139.7, dur: 60 });
    expect(googleMapsDayUrl([P('DisneySea', 35.62)])).toBeNull();
    expect(googleMapsDayUrl([P('Lunch', 35.6), P('DisneySea', 35.62)])).toBeNull();
    expect(googleMapsDayUrl([P('Senso-ji', 35.71), P('Dinner', 35.66), P('Ueno', 35.71), P('Ginza', 35.67)])!.url).not.toContain('Dinner');
  });
  it('the text itinerary keeps day names', () => {
    const s = seedTrip();
    expect(formatTripItinerary({ ...s, dayLabels: { [s.start]: 'Disneysea' } })).toContain('## Day 1 · Disneysea ·');
  });
});
