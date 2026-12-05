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

const byPlaceId = (trip: Trip) => new Map(trip.places.map((p) => [p.id, p]));

/** A stop that is the journey out of town: a flight, or a train or ferry to another place. */
const LEAVES = /\b(fly|flight|shinkansen|train|ferry|express)\b.*→|→.*\b(fly|flight)\b/i;

/** A night spent on a plane: a flight leaves that day and lands on a later one. */
function overnightFlight(trip: Trip, date: ISODate): boolean {
  return trip.bookings.some((b) => b.kind === 'flight' && b.events.some((d) => d.type === 'depart' && d.date === date
    && !b.events.some((a) => a.type === 'arrive' && a.date === date && a.time > d.time)));
}

/** Stays from the plan itself: each night belongs to the city its day's stops are in (a day with no stops keeps the
 *  city before it), nights on a plane are left out, and a run of nights in one city is one stay. The hub is one in
 *  that city, or the city itself when the app knows no hub there: never a hub borrowed from another region. */
function plannedStays(trip: Trip): HotelSuggestion[] {
  const ids = byPlaceId(trip);
  const days = tripDays(trip.start, trip.end);
  const nights = days.slice(0, -1);
  if (!nights.some((d) => (trip.days[d] ?? []).length)) return [];
  const runs: { city: string; from: ISODate; to: ISODate; ps: Place[] }[] = [];
  let last: string | null = null;
  const stopsOn = (d: ISODate) => (trip.days[d] ?? []).map((id) => ids.get(id)).filter((p): p is Place => !!p);
  for (const d of nights) {
    const ps = stopsOn(d);
    // a day that ends on a flight or train to somewhere else ("Flight Naha → Kansai") sleeps where the next day starts
    const lastStop = ps[ps.length - 1];
    const next = lastStop && LEAVES.test(lastStop.name) ? stopsOn(addDays(d, 1))[0] : undefined;
    const city: string | null = next ? inferCity(next) : ps.length ? inferCity(ps[ps.length - 1]) : last;
    last = city;
    if (!city || overnightFlight(trip, d)) continue;
    const run = runs[runs.length - 1];
    if (run && run.city === city && addDays(run.to, 1) === d) { run.to = d; run.ps.push(...ps); }
    else runs.push({ city, from: d, to: d, ps: [...ps] });
  }
  // a one-night day trip between two stays in one city (Kamakura from Tokyo) is a night back in that city
  const mid = (ps: Place[]) => (ps.length ? { lat: ps.reduce((s, p) => s + p.lat, 0) / ps.length, lng: ps.reduce((s, p) => s + p.lng, 0) / ps.length } : null);
  for (let i = 1; i < runs.length - 1; i++) {
    const [a, b, c] = [runs[i - 1], runs[i], runs[i + 1]];
    const ma = mid(a.ps), mb = mid(b.ps);
    if (b.from === b.to && a.city === c.city && addDays(a.to, 1) === b.from && addDays(b.to, 1) === c.from && ma && mb && crowKm(ma, mb) < 80) {
      runs.splice(i - 1, 3, { city: a.city, from: a.from, to: c.to, ps: [...a.ps, ...c.ps] });
      i--;
    }
  }
  return runs.map(({ city, from, to, ps }) => {
    const pts = ps.length ? ps : trip.places.filter((p) => inferCity(p) === city);
    const centroid = pts.length
      ? { lat: pts.reduce((s, p) => s + p.lat, 0) / pts.length, lng: pts.reduce((s, p) => s + p.lng, 0) / pts.length }
      : { lat: (trip.base ?? BASES[0]).lat, lng: (trip.base ?? BASES[0]).lng };
    const hubs = BASES.filter((b) => b.city === city);
    const hub = hubs.length ? hubs.reduce((best, b) => (crowKm(centroid, b) < crowKm(centroid, best) ? b : best), hubs[0]) : null;
    const area = hub?.name ?? city;
    const co = addDays(to, 1);
    const names = [...new Set(ps.map((p) => p.name).filter((n) => !/^(lunch|dinner|breakfast|to book)\b/i.test(n)))];
    const nightsN = tripDays(from, co).length - 1;
    return {
      city,
      area,
      hotelIdea: hub ? `${hub.name} (${city})` : city,
      why: `${nightsN === 1 ? '1 night' : `${nightsN} nights`} in ${city}${names.length ? `, near ${names.slice(0, 3).join(', ')}${names.length > 3 ? '…' : ''}` : ''}.`,
      checkIn: from,
      checkOut: co,
      lat: hub?.lat ?? centroid.lat,
      lng: hub?.lng ?? centroid.lng,
      bookingUrl: bookingSearchUrl(hub ? `${hub.name}, ${city}` : `${city}, Japan`, from, co, trip.travellers),
      tripUrl: tripComSearchUrl(city, area, from, co, trip.travellers),
    };
  });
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

  const planned = plannedStays(trip);
  if (planned.length) return planned;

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
