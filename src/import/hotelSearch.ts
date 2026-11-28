// Zero-dependency hotel area advisor & Booking.com / Trip.com link builder.
import type { ISODate, Place, Trip } from '../types';
import { BASES } from '../data/places';
import { crowKm } from '../plan/geo';
import { addDays, tripDays } from '../dates';

export interface HotelSuggestion {
  city: string;
  area: string;
  hotelIdea: string;
  why: string;
  checkIn: ISODate;
  checkOut: ISODate;
  lat: number;
  lng: number;
  bookingUrl: string;
  tripUrl: string;
  ai?: boolean;
}

export function bookingSearchUrl(query: string, checkIn: ISODate, checkOut: ISODate, adults: number): string {
  const q = new URLSearchParams({
    ss: query,
    checkin: checkIn,
    checkout: checkOut,
    group_adults: String(Math.max(1, adults)),
    no_rooms: '1',
    group_children: '0',
  });
  return `https://www.booking.com/searchresults.html?${q.toString()}`;
}

export function tripComSearchUrl(city: string, query: string, checkIn: ISODate, checkOut: ISODate, adults: number): string {
  const q = new URLSearchParams({
    cityName: city,
    searchWord: query,
    checkin: checkIn,
    checkout: checkOut,
    adult: String(Math.max(1, adults)),
    children: '0',
    crn: '1',
  });
  return `https://www.trip.com/hotels/list?${q.toString()}`;
}

function inferCity(p: Place): string {
  if (p.city) return p.city;
  const nearest = BASES.reduce((best, b) => (crowKm(p, b) < crowKm(p, best) ? b : best), BASES[0]);
  return nearest.city;
}

/** Local zero-key suggestions: finds the best staying area per city from your current places. */
export function localHotelSuggestions(trip: Trip): HotelSuggestion[] {
  const days = tripDays(trip.start, trip.end);
  const checkIn = trip.start;
  const checkOut = trip.end > trip.start ? trip.end : addDays(trip.start, 1);
  if (!trip.places.length) {
    return [{
      city: 'Tokyo',
      area: 'Tokyo Station / Shinjuku',
      hotelIdea: 'Hotels near Tokyo Station',
      why: 'Central transport hub for Tokyo and Shinkansen lines across Japan.',
      checkIn,
      checkOut,
      lat: BASES[0].lat,
      lng: BASES[0].lng,
      bookingUrl: bookingSearchUrl('Tokyo Station, Tokyo', checkIn, checkOut, trip.travellers),
      tripUrl: tripComSearchUrl('Tokyo', 'Tokyo Station', checkIn, checkOut, trip.travellers),
    }];
  }

  const byCity = new Map<string, Place[]>();
  for (const p of trip.places) {
    const c = inferCity(p);
    const list = byCity.get(c) ?? [];
    list.push(p);
    byCity.set(c, list);
  }

  const groups = [...byCity.entries()].sort((a, b) => b[1].length - a[1].length);
  const totalStops = trip.places.length;
  const totalNights = Math.max(1, days.length - 1 || 1);
  let cursor = trip.start;

  return groups.slice(0, 4).map(([city, ps], idx) => {
    const centroid = {
      lat: ps.reduce((s, p) => s + p.lat, 0) / ps.length,
      lng: ps.reduce((s, p) => s + p.lng, 0) / ps.length,
    };
    const cityBases = BASES.filter((b) => b.city === city);
    const pool = cityBases.length ? cityBases : BASES;
    const bestBase = pool.reduce((best, b) => (crowKm(centroid, b) < crowKm(centroid, best) ? b : best), pool[0]);
    const nights = groups.length === 1
      ? totalNights
      : idx === groups.length - 1
        ? Math.max(1, tripDays(cursor, checkOut).length - 1)
        : Math.max(1, Math.round((ps.length / totalStops) * totalNights));
    const ci = cursor;
    const co = idx === groups.length - 1 ? checkOut : addDays(ci, nights);
    cursor = co;

    const query = `${bestBase.name}, ${city}`;
    const sampleNames = ps.slice(0, 3).map((p) => p.name).join(', ');
    return {
      city,
      area: bestBase.name,
      hotelIdea: `${bestBase.name} (${city})`,
      why: `Closest hub to ${ps.length} of your stops (${sampleNames}${ps.length > 3 ? '…' : ''}).`,
      checkIn: ci,
      checkOut: co > ci ? co : addDays(ci, 1),
      lat: bestBase.lat,
      lng: bestBase.lng,
      bookingUrl: bookingSearchUrl(query, ci, co > ci ? co : addDays(ci, 1), trip.travellers),
      tripUrl: tripComSearchUrl(city, bestBase.name, ci, co > ci ? co : addDays(ci, 1), trip.travellers),
    };
  });
}
