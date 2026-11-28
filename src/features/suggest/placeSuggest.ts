import { CATALOGUE } from '../../data/places';
import { AI_MODEL } from '../../import/model';
import { newId } from '../../import/toBookings';
import { crowKm } from '../../plan/geo';
import type { Place, Trip } from '../../types';

/** Recommend unvisited places from the local Japan catalogue, matching the trip's cities
 *  and proximity to existing stops so suggestions work offline with zero API keys. */
export function suggestFromCatalogue(trip: Trip, have: Set<string>, limit = 6): Place[] {
  const existing = trip.places;
  const cities = new Set(existing.map((p) => p.city ?? 'Tokyo'));
  const hasLunch = existing.some((p) => p.meal === 'lunch');
  const hasDinner = existing.some((p) => p.meal === 'dinner');
  const centroid = existing.length
    ? {
        lat: existing.reduce((s, p) => s + p.lat, 0) / existing.length,
        lng: existing.reduce((s, p) => s + p.lng, 0) / existing.length,
      }
    : { lat: 35.6812, lng: 139.7671 };

  const scored = CATALOGUE.filter((p) => !have.has(p.id)).map((p) => {
    let score = 0;
    const city = p.city ?? 'Tokyo';
    if (cities.has(city)) score += 30;
    const dist = crowKm(centroid, p);
    score += Math.max(0, 20 - dist * 1.5);
    if (!hasLunch && p.meal === 'lunch') score += 8;
    if (!hasDinner && p.meal === 'dinner') score += 8;
    if (!p.fee) score += 2;
    return { p, score };
  });

  scored.sort((a, b) => b.score - a.score || a.p.name.localeCompare(b.p.name));
  return scored.slice(0, limit).map((x) => x.p);
}

/** Optional Claude-powered place suggestions using the user's saved Anthropic key. */
export async function aiPlaceSuggestions(apiKey: string, trip: Trip): Promise<Place[]> {
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
  const existingNames = trip.places.map((p) => p.name).join(', ') || 'None yet';
  const cities = [...new Set(trip.places.map((p) => p.city ?? 'Tokyo'))].join(', ') || 'Tokyo';
  const res = await client.messages.create({
    model: AI_MODEL,
    max_tokens: 900,
    messages: [{
      role: 'user',
      content: `Suggest 4 distinct places to visit in ${cities}, Japan that are NOT already in this list: ${existingNames}.
Return ONLY a JSON array of objects with fields: name, city, area, lat (number), lng (number), dur (minutes number 30..180), open ("HH:MM"), close ("HH:MM").`,
    }],
  });
  const text = res.content.map((b) => (b.type === 'text' ? b.text : '')).join('\n');
  const match = text.match(/\[[\s\S]*\]/);
  if (!match) return [];
  const parsed = JSON.parse(match[0]) as Array<Partial<Place>>;
  return parsed
    .filter((x) => typeof x.name === 'string' && typeof x.lat === 'number' && typeof x.lng === 'number')
    .slice(0, 4)
    .map((x) => ({
      id: newId('ai'),
      name: String(x.name).slice(0, 120),
      city: typeof x.city === 'string' ? x.city.slice(0, 80) : undefined,
      area: typeof x.area === 'string' ? x.area.slice(0, 80) : undefined,
      lat: x.lat!,
      lng: x.lng!,
      dur: typeof x.dur === 'number' && x.dur >= 10 && x.dur <= 600 ? Math.round(x.dur) : 60,
      open: typeof x.open === 'string' && /^\d{2}:\d{2}$/.test(x.open) ? x.open : undefined,
      close: typeof x.close === 'string' && /^\d{2}:\d{2}$/.test(x.close) ? x.close : undefined,
      custom: true,
    }));
}
