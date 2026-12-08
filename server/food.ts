// Restaurants near a stop, from Google Places API (New) Nearby Search, with the host's key kept on the server.
// The bill stays tiny: one search per ~100 m square is cached for a week, each address may search a few times an hour,
// and the whole server stops asking Google after a daily cap. Opening hours are filtered here, after the cache.

export const FOOD_LIMITS = { perAddressPerHour: 20, perServerPerDay: 150, cacheMs: 7 * 24 * 3600_000, cacheMax: 2000, radiusM: 800 };

/** Only the fields the Food sheet shows. Rating, review count and price put the call in the Enterprise tier;
 *  opening hours sit in the same tier, so filtering by meal time costs nothing extra. */
export const FOOD_FIELD_MASK = [
  'places.id', 'places.displayName', 'places.primaryTypeDisplayName', 'places.location', 'places.rating', 'places.userRatingCount',
  'places.priceLevel', 'places.priceRange', 'places.googleMapsUri', 'places.regularOpeningHours.periods',
].join(',');

/** Places whose main business is food: a hotel or department store with a restaurant inside is left out. */
export const FOOD_TYPES = [
  'restaurant', 'japanese_restaurant', 'ramen_restaurant', 'sushi_restaurant', 'seafood_restaurant', 'barbecue_restaurant',
  'steak_house', 'chinese_restaurant', 'korean_restaurant', 'italian_restaurant', 'fast_food_restaurant', 'bar', 'cafe', 'coffee_shop', 'bakery',
];

export interface FoodPlace {
  id: string;
  name: string;
  kind?: string;
  rating?: number;
  userRatingCount?: number;
  /** Google's price band: 1 (inexpensive) to 4 (very expensive) */
  priceLevel?: number;
  /** "¥2,000–3,000" per person, when Google has a range */
  priceRange?: string;
  mapsUrl: string;
  lat: number;
  lng: number;
  /** straight-line metres from the stop, and a walk estimate with a street detour */
  meters: number;
  walkMin: number;
  /** open at the meal time on that weekday; null when Google has no hours or no time was asked */
  openAtMeal: boolean | null;
}

interface Period { open?: { day?: number; hour?: number; minute?: number }; close?: { day?: number; hour?: number; minute?: number } }
interface GPlace {
  id?: string; displayName?: { text?: string }; primaryTypeDisplayName?: { text?: string };
  location?: { latitude?: number; longitude?: number }; rating?: number; userRatingCount?: number; priceLevel?: string;
  priceRange?: { startPrice?: { currencyCode?: string; units?: string }; endPrice?: { currencyCode?: string; units?: string } };
  googleMapsUri?: string; regularOpeningHours?: { periods?: Period[] };
}

const PRICE: Record<string, number> = { PRICE_LEVEL_INEXPENSIVE: 1, PRICE_LEVEL_MODERATE: 2, PRICE_LEVEL_EXPENSIVE: 3, PRICE_LEVEL_VERY_EXPENSIVE: 4 };

export function metersBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371000, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Is a place open at minute-of-day `at` on weekday `dow` (0 = Sunday, as Google counts)? Periods may run past midnight. */
export function openAt(periods: Period[] | undefined, dow: number, at: number): boolean | null {
  if (!periods?.length) return null;
  // one period with an open and no close means open around the clock
  if (periods.length === 1 && periods[0].open && !periods[0].close) return true;
  const WEEK = 7 * 1440;
  const t = dow * 1440 + at;
  return periods.some((p) => {
    if (p.open?.day === undefined || p.close?.day === undefined) return false;
    const s = p.open.day * 1440 + (p.open.hour ?? 0) * 60 + (p.open.minute ?? 0);
    let e = p.close.day * 1440 + (p.close.hour ?? 0) * 60 + (p.close.minute ?? 0);
    if (e <= s) e += WEEK;
    return (t >= s && t < e) || (t + WEEK >= s && t + WEEK < e);
  });
}

function yen(units?: string) { const n = Number(units); return Number.isFinite(n) ? `¥${n.toLocaleString('en-US')}` : ''; }

function toFoodPlace(g: GPlace, from: { lat: number; lng: number }, dow: number | null, at: number | null): FoodPlace | null {
  const lat = g.location?.latitude, lng = g.location?.longitude;
  if (lat === undefined || lng === undefined || !g.displayName?.text) return null;
  const meters = Math.round(metersBetween(from, { lat, lng }));
  const lo = yen(g.priceRange?.startPrice?.units), hi = yen(g.priceRange?.endPrice?.units);
  return {
    id: g.id ?? `${lat},${lng}`,
    name: g.displayName.text,
    kind: g.primaryTypeDisplayName?.text,
    rating: g.rating,
    userRatingCount: g.userRatingCount,
    priceLevel: g.priceLevel ? PRICE[g.priceLevel] : undefined,
    priceRange: lo && hi ? `${lo}–${hi.slice(1)}` : lo ? `${lo}+` : undefined,
    mapsUrl: g.googleMapsUri ?? `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`,
    lat, lng, meters,
    // streets wind: about 1.3 times the straight line, at 80 m a minute
    walkMin: Math.max(1, Math.round((meters * 1.3) / 80)),
    openAtMeal: dow === null || at === null ? null : openAt(g.regularOpeningHours?.periods, dow, at),
  };
}

export type FoodResult =
  | { status: 200; body: { places: FoodPlace[]; cached: boolean } }
  | { status: 400 | 429 | 502 | 503; body: { error: string; reason: 'bad-request' | 'rate-limit' | 'no-key' | 'google' } };

interface Cached { at: number; places: GPlace[] }

export function createFoodSearch({ key, fetchImpl = fetch, now = Date.now }: { key?: string; fetchImpl?: typeof fetch; now?: () => number }) {
  const cache = new Map<string, Cached>();
  const perAddress = new Map<string, { count: number; resetAt: number }>();
  let day = { count: 0, resetAt: 0 };
  const allow = (who: string) => {
    const t = now();
    const cur = perAddress.get(who);
    if (!cur || t > cur.resetAt) perAddress.set(who, { count: 1, resetAt: t + 3600_000 });
    else if (cur.count >= FOOD_LIMITS.perAddressPerHour) return false;
    else cur.count++;
    if (t > day.resetAt) day = { count: 0, resetAt: t + 86_400_000 };
    if (day.count >= FOOD_LIMITS.perServerPerDay) return false;
    day.count++;
    return true;
  };

  return async function search(q: URLSearchParams, who: string): Promise<FoodResult> {
    const lat = Number(q.get('lat')), lng = Number(q.get('lng'));
    if (!q.get('lat') || !q.get('lng') || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      return { status: 400, body: { error: 'lat and lng are needed', reason: 'bad-request' } };
    }
    const atRaw = q.get('at'), dowRaw = q.get('dow');
    const at = atRaw !== null && /^\d{1,4}$/.test(atRaw) && +atRaw < 1440 ? +atRaw : null;
    const dow = dowRaw !== null && /^[0-6]$/.test(dowRaw) ? +dowRaw : null;
    if (!key) return { status: 503, body: { error: 'This trip server has no Google key, so it cannot look up real ratings.', reason: 'no-key' } };

    // about 110 m squares: stops a few steps apart share one search
    const ck = `${lat.toFixed(3)},${lng.toFixed(3)}`;
    let hit = cache.get(ck);
    const cached = !!hit && now() - hit.at < FOOD_LIMITS.cacheMs;
    if (!cached) {
      if (!allow(who)) return { status: 429, body: { error: 'Too many restaurant searches for now. Try again later.', reason: 'rate-limit' } };
      const r = await fetchImpl('https://places.googleapis.com/v1/places:searchNearby', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': FOOD_FIELD_MASK },
        body: JSON.stringify({
          includedPrimaryTypes: FOOD_TYPES, maxResultCount: 20, rankPreference: 'POPULARITY', languageCode: 'en', regionCode: 'JP',
          locationRestriction: { circle: { center: { latitude: +lat.toFixed(3), longitude: +lng.toFixed(3) }, radius: FOOD_LIMITS.radiusM } },
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (!r.ok) {
        const text = await r.text().catch(() => '');
        const why = r.status === 403 || /PERMISSION_DENIED|not been used|disabled|referer/i.test(text)
          ? 'Google refused the server\'s key: enable "Places API (New)" for it, and allow server calls in its restrictions.'
          : r.status === 429 ? 'The Google key has used up its place searches for now.' : `Google Places answered ${r.status}.`;
        return { status: 502, body: { error: why, reason: 'google' } };
      }
      const data = (await r.json()) as { places?: GPlace[] };
      hit = { at: now(), places: data.places ?? [] };
      if (cache.size >= FOOD_LIMITS.cacheMax) cache.delete(cache.keys().next().value!);
      cache.set(ck, hit);
    }
    const places = hit!.places.map((g) => toFoodPlace(g, { lat, lng }, dow, at)).filter((p): p is FoodPlace => !!p);
    return { status: 200, body: { places, cached } };
  };
}
