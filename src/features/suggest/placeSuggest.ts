import { placeSchema } from '../../collab/schema';
import { CATALOGUE } from '../../data/places';
import { AI_MODEL } from '../../import/model';
import { newId } from '../../import/toBookings';
import { crowKm } from '../../plan/geo';
import type { Place, Trip } from '../../types';

const inJapan = (lat: number, lng: number) => lat >= 24 && lat <= 46 && lng >= 122 && lng <= 154;

/** Recommend unvisited places from the local Japan catalogue, favouring missing meal types,
 *  matching cities, and proximity to the trip base (hotel). */
export function suggestFromCatalogue(trip: Trip, have: Set<string>, limit = 6): Place[] {
  const existing = trip.places;
  const cities = new Set([...(trip.cities ?? []), ...existing.map((p) => p.city ?? 'Tokyo')]);
  const hasLunch = existing.some((p) => p.meal === 'lunch');
  const hasDinner = existing.some((p) => p.meal === 'dinner');
  const anchor = trip.base ?? (existing.length
    ? {
        lat: existing.reduce((s, p) => s + p.lat, 0) / existing.length,
        lng: existing.reduce((s, p) => s + p.lng, 0) / existing.length,
      }
    : { lat: 35.6812, lng: 139.7671 });

  const scored = CATALOGUE.filter((p) => !have.has(p.id) && p.id !== 'tokyostn').map((p) => {
    let score = 0;
    const city = p.city ?? 'Tokyo';
    if (cities.has(city)) score += 30;
    const dist = crowKm(anchor, p);
    score += Math.max(0, 20 - dist * 1.5);
    if (!hasLunch && p.meal === 'lunch') score += 12;
    if (!hasDinner && p.meal === 'dinner') score += 12;
    if (!p.fee) score += 2;
    return { p, score };
  });

  scored.sort((a, b) => b.score - a.score || a.p.name.localeCompare(b.p.name));
  // only the trip's own cities, while it has any; a Tokyo trip is never offered Sapporo
  const inTrip = scored.filter((x) => !cities.size || cities.has(x.p.city ?? 'Tokyo'));
  return inTrip.slice(0, limit).map((x) => x.p);
}

/** Optional Claude-powered place suggestions using the user's saved Anthropic key.
 *  Every returned place is validated against placeSchema and Japan bounds. */
export async function aiPlaceSuggestions(apiKey: string, trip: Trip): Promise<Place[]> {
  const { claudeClient } = await import('../../import/claudeClient');
  const client = await claudeClient(apiKey);
  const existingNames = trip.places.map((p) => p.name).join(', ') || 'None yet';
  const cities = [...new Set(trip.places.map((p) => p.city ?? 'Tokyo'))].join(', ') || 'Tokyo';
  const res = await client.messages.create({
    model: AI_MODEL,
    // thinking counts toward this limit, so a small one cuts the answer off
    max_tokens: 16000,
    output_config: { effort: 'low' },
    messages: [{
      role: 'user',
      content: `Suggest 4 distinct places to visit in ${cities}, Japan (${trip.base ? `staying near ${trip.base.name}, ` : ''}${trip.start} to ${trip.end}) that are NOT already in this list: ${existingNames}.
Return ONLY a JSON array of objects with fields: name, city, area, lat (number in Japan 24..46), lng (number in Japan 122..154), dur (minutes number 30..180), open ("HH:MM"), close ("HH:MM").`,
    }],
  });
  const text = res.content.map((b) => (b.type === 'text' ? b.text : '')).join('\n');
  const match = text.match(/\[[\s\S]*\]/);
  if (!match) throw new Error('BAD_JSON');
  const parsed = JSON.parse(match[0]) as Array<Record<string, unknown>>;
  if (!Array.isArray(parsed)) throw new Error('BAD_JSON');
  const knownNames = new Set([
    ...CATALOGUE.map((p) => p.name.trim().toLowerCase()),
    ...trip.places.map((p) => p.name.trim().toLowerCase()),
  ]);
  const out: Place[] = [];
  for (const raw of parsed.slice(0, 6)) {
    const candidate = {
      id: newId('ai'),
      name: typeof raw.name === 'string' ? raw.name.trim() : '',
      city: typeof raw.city === 'string' ? raw.city.trim() : undefined,
      area: typeof raw.area === 'string' ? raw.area.trim() : undefined,
      lat: Number(raw.lat),
      lng: Number(raw.lng),
      dur: typeof raw.dur === 'number' ? Math.min(600, Math.max(10, Math.round(raw.dur))) : 60,
      open: typeof raw.open === 'string' ? raw.open : undefined,
      close: typeof raw.close === 'string' ? raw.close : undefined,
      custom: true,
    };
    const checked = placeSchema.safeParse(candidate);
    if (!checked.success) continue;
    const normName = checked.data.name.toLowerCase();
    if (knownNames.has(normName)) continue;
    if (!inJapan(checked.data.lat, checked.data.lng)) continue;
    const place = { ...checked.data };
    if (place.open && place.close && place.open >= place.close) {
      // Places closing after midnight (e.g. 18:00–03:00) clamp to 23:59 for the day planner.
      if (place.close < '06:00') place.close = '23:59';
      else continue;
    }
    const tooClose = [...CATALOGUE, ...trip.places, ...out].some((p) => crowKm(p, place) < 0.15);
    if (tooClose) continue;
    knownNames.add(normName);
    out.push(place);
    if (out.length >= 4) break;
  }
  return out;
}
