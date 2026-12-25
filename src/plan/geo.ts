import type { LatLng } from '../types';

/** Straight-line distance in km. */
export function crowKm(a: LatLng, b: LatLng): number {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Streets are not straight: a fixed detour factor turns crow-fly km into walking km. */
export const DETOUR = 1.3;
export const streetKm = (a: LatLng, b: LatLng) => crowKm(a, b) * DETOUR;

/** Estimates, not timetables. Walking 4.8 km/h. Train: urban subway up to 25 km, suburban 25-40 km, express/Shinkansen over 40 km. */
export const walkMin = (a: LatLng, b: LatLng) => Math.max(1, Math.round(streetKm(a, b) * 12.5));
/** Walking to the station, down to the platform and out the other end: a short hop by train is rarely quicker than
 *  walking it. Counted on city rides, where it decides walk or ride. */
export const STATION_MIN = 6;

export function trainMin(a: LatLng, b: LatLng): number {
  const k = streetKm(a, b);
  if (k <= 25) return Math.round(8 + STATION_MIN + k * 2.2);
  if (k <= 40) return Math.round(63 + (k - 25) * 0.7);
  return Math.round(73.5 + (k - 40) * 0.25);
}

/** Fare estimate in yen per adult. City rides by distance band (Tokyo Metro is ¥180 to ¥330); longer rides by the
 *  kilometre: about ¥16/km on JR lines, about ¥30/km by Shinkansen (Tokyo to Kyoto, about ¥14,000). */
export function fare(a: LatLng, b: LatLng): number {
  const k = streetKm(a, b);
  const ten = (y: number) => Math.round(y / 10) * 10;
  if (k <= 20) return k <= 3 ? 180 : k <= 7 ? 210 : k <= 12 ? 260 : 330;
  if (k <= 40) return ten(480 + (k - 20) * 15);
  if (k <= LONG_KM) return ten(200 + k * 16);
  return ten(k * 30);
}
/** Over this, a ride is a Shinkansen (or a long limited express): not an IC-card or subway-pass fare. */
export const LONG_KM = 120;

/** Walk when it is at least as fast as the train, or when it is short enough for the chosen weight. Never walk over 40 min. */
export const WALK_UP_TO = [0, 15, 28] as const; // fastest, balanced, cheapest
export interface Leg { walk: boolean; mode: 'walk' | 'train' | 'express' | 'shinkansen' | 'road'; min: number; yen: number; km: number; none?: true;
  /** the short hop after a booked ride: a guess at the way from where it lands, so it never says you are late */ soft?: true }

/** Places with no train line: Okinawa and its islands (bar the Naha monorail), the lakes west of Kawaguchiko station,
 *  and Kusatsu Onsen. A ride there is by bus, car or ferry, and has no rail fare. */
const NO_RAIL: [number, number, number, number][] = [
  [24.0, 27.9, 122.9, 129.0], // Okinawa, Kerama and the outer islands
  [35.42, 35.56, 138.5, 138.755], // Fuji Five Lakes west of Kawaguchiko station: Saiko, Aokigahara, Narusawa, Oishi
  [36.58, 36.66, 138.55, 138.64], // Kusatsu Onsen
];
const RAIL_IN_NO_RAIL: [number, number, number, number][] = [[26.19, 26.23, 127.64, 127.73]]; // Naha monorail
const inBox = (p: LatLng, [s, n, w, e]: [number, number, number, number]) => p.lat >= s && p.lat <= n && p.lng >= w && p.lng <= e;
const onMonorail = (p: LatLng) => RAIL_IN_NO_RAIL.some((b) => inBox(p, b));
export const offRail = (p: LatLng) => NO_RAIL.some((b) => inBox(p, b)) && !onMonorail(p);
/** Okinawa and its islands: no train or ferry runs there from the main islands, so getting there means a flight. */
export const onOkinawa = (p: LatLng) => inBox(p, NO_RAIL[0]);
/** Both ends on Okinawa: a ride by road or ferry unless the whole ride is on the Naha monorail. */
const okinawaRide = (a: LatLng, b: LatLng) => inBox(a, NO_RAIL[0]) && inBox(b, NO_RAIL[0]) && !(onMonorail(a) && onMonorail(b));
/** What to call a ride in the plan: "train", "express", "shinkansen", "walk", or "bus, car or ferry" where there is no rail. */
export const modeLabel = (m: Leg['mode']) => (m === 'road' ? 'bus, car or ferry' : m);
/** The first leg of a day with no start location: the day begins at its first stop. */
export const NO_LEG: Leg = { walk: true, mode: 'walk', min: 0, yen: 0, km: 0, none: true };
export function leg(a: LatLng, b: LatLng, weight: 0 | 1 | 2, allTrain = false): Leg {
  const w = walkMin(a, b), t = trainMin(a, b), km = +streetKm(a, b).toFixed(2);
  if (!allTrain && w <= 40 && (w <= t || w <= WALK_UP_TO[weight])) return { walk: true, mode: 'walk', min: w, yen: 0, km };
  // no train where both ends are off the rail network, or a short ride touches it (a bus from the station to the lake)
  if (okinawaRide(a, b) || (offRail(a) && offRail(b)) || ((offRail(a) || offRail(b)) && km <= 60)) return { walk: false, mode: 'road', min: t, yen: 0, km };
  // a long ride to a place off the rail network ends on a bus or an express, never a shinkansen
  const mode = km > LONG_KM && !offRail(a) && !offRail(b) ? 'shinkansen' : km > 40 ? 'express' : 'train';
  return { walk: false, mode, min: t, yen: fare(a, b), km };
}

/** Google Maps directions that start from the phone's own location (origin left out on purpose). */
/** Google Maps directions. With no `from`, Google starts from where the phone is. */
export function mapsLink(to: LatLng & { name?: string }, mode: 'transit' | 'walking' = 'transit', from?: LatLng): string {
  const q = new URLSearchParams({ api: '1', ...(from ? { origin: `${from.lat},${from.lng}` } : {}), destination: `${to.lat},${to.lng}`, travelmode: mode });
  return `https://www.google.com/maps/dir/?${q.toString()}`;
}
