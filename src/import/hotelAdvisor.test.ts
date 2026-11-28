import { describe, expect, it } from 'vitest';
import { bookingSearchUrl, localHotelSuggestions, tripComSearchUrl } from './hotelSearch';
import { seedTrip } from '../data/seed';
import { CATALOGUE } from '../data/places';
import { addPlace } from '../plan/trip';

describe('hotel advisor & Booking.com / Trip.com search links', () => {
  it('builds valid Booking.com and Trip.com search URLs with dates and travellers', () => {
    const b = bookingSearchUrl('Shinjuku, Tokyo', '2026-12-07', '2026-12-10', 2);
    expect(b).toContain('https://www.booking.com/searchresults.html?');
    expect(b).toContain('checkin=2026-12-07');
    expect(b).toContain('checkout=2026-12-10');
    expect(b).toContain('group_adults=2');

    const t = tripComSearchUrl('Kyoto', 'Kyoto Station', '2026-12-09', '2026-12-11', 3);
    expect(t).toContain('https://www.trip.com/hotels/list?');
    expect(t).toContain('cityName=Kyoto');
    expect(t).toContain('checkin=2026-12-09');
    expect(t).toContain('adult=3');
  });

  it('suggests multi-city stays when activities span Tokyo and Kyoto', () => {
    const fushimi = CATALOGUE.find((p) => p.id === 'fushimi')!;
    const kiyomizu = CATALOGUE.find((p) => p.id === 'kiyomizu')!;
    let trip = seedTrip();
    trip = { ...trip, end: '2026-12-11' };
    trip = addPlace(addPlace(trip, fushimi), kiyomizu);
    const sug = localHotelSuggestions(trip);
    expect(sug.map((s) => s.city)).toContain('Tokyo');
    expect(sug.map((s) => s.city)).toContain('Kyoto');
    expect(sug.every((s) => s.bookingUrl.includes('booking.com') && s.tripUrl.includes('trip.com'))).toBe(true);
  });
});
