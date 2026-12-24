// Where each day of the trip is based, for the all-days map: one colour per city you sleep in, not one per day.
import type { ISODate, LatLng, Place, Trip } from '../types';
import { dayEndpoints, type DaySim } from './schedule';

/** Straight-line distance in km. */
export function kmBetween(a: LatLng, b: LatLng): number {
  const rad = Math.PI / 180, dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

/** A place with no city is a Tokyo one, unless it is nowhere near Tokyo: then its city is not known. */
const cityOf = (p: Place) => p.city ?? (kmBetween(p, { lat: 35.68, lng: 139.76 }) < 40 ? 'Tokyo' : '');

const mostCommon = (names: string[]) => {
  const n = new Map<string, number>();
  for (const x of names) if (x) n.set(x, (n.get(x) ?? 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
};

/** The city each day is based in: the city around that night's hotel (the last day: the hotel you leave).
 *  With no hotel, where most of the day's stops are; a day with nothing on it stays where the day before was. */
export function dayBases(trip: Trip, sims: DaySim[]): Record<ISODate, string> {
  const near = new Map<string, string>();
  const nearest = (pos: LatLng) => {
    const key = `${pos.lat},${pos.lng}`;
    if (!near.has(key)) {
      // most of the stops around the hotel, or the nearest one. Far from every stop, the day's own stops say more.
      const around = trip.places.map((p) => ({ city: cityOf(p), km: kmBetween(pos, p) })).filter((x) => x.city && x.km < 40).sort((a, b) => a.km - b.km);
      near.set(key, mostCommon(around.filter((x) => x.km < 10).map((x) => x.city)) || around[0]?.city || '');
    }
    return near.get(key)!;
  };
  const out: Record<ISODate, string> = {};
  let last = '';
  for (const s of sims) {
    const ep = dayEndpoints(trip, s.date), hotel = ep.end ?? ep.start;
    last = (hotel && nearest(hotel)) || mostCommon(s.rows.map((r) => cityOf(r.place))) || last;
    out[s.date] = last;
  }
  return out;
}

/** How a leg is drawn. A long "walk" is only the hop left over after a flight or a booked ride: never dots across the sea. */
export function legLook(from: LatLng, to: LatLng, walk: boolean, hops: { from?: LatLng; to?: LatLng }[] = []): 'walk' | 'ride' | 'flight' {
  const km = kmBetween(from, to);
  if (hops.some((h) => h.from && h.to && kmBetween(h.from, h.to) > 150 && kmBetween(h.from, from) < 90 && kmBetween(h.to, to) < 90)) return 'flight';
  if (!walk) return 'ride';
  return km > 150 ? 'flight' : km > 3 ? 'ride' : 'walk';
}
