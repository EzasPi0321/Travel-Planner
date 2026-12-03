// Live place search across Japan: uses Google Places API (New) when a Google key is set,
// and falls back to OpenStreetMap Nominatim (free, no key) otherwise.

export interface PlaceHit {
  id: string;
  name: string;
  subtitle: string;
  city?: string;
  /** the ward or neighbourhood, in English */
  area?: string;
  lat: number;
  lng: number;
  open?: string;
  close?: string;
  source: 'google' | 'osm';
}

const pad2 = (n: number) => String(n).padStart(2, '0');

export async function searchJapanPlaces(query: string, googleKey?: string): Promise<PlaceHit[]> {
  return (await searchJapan(query, googleKey)).hits;
}

/** Search, with what to tell the user when Google could not be used. If Google refuses (the key lacks Places API
 *  (New), is restricted, or is over quota), the free OpenStreetMap search answers instead, so a search never just
 *  fails on a key problem. */
export async function searchJapan(query: string, googleKey?: string): Promise<{ hits: PlaceHit[]; note?: string }> {
  const q = query.trim();
  if (!q) return { hits: [] };
  if (!googleKey) return { hits: await searchOsmPlaces(q) };
  try {
    return { hits: await searchGooglePlaces(q, googleKey) };
  } catch (e) {
    return { hits: await searchOsmPlaces(q), note: googleProblem((e as Error).message) };
  }
}

/** A Google error, in words the owner can act on. */
export function googleProblem(msg: string): string {
  const why = /\b403\b|PERMISSION_DENIED|not been used|disabled/i.test(msg)
    ? 'Google place search is not switched on for this Google key. In Google Cloud Console, enable "Places API (New)" for the project and allow it in the key\'s API restrictions.'
    : /\b400\b|API_KEY_INVALID|INVALID_ARGUMENT/i.test(msg) ? 'Google did not accept this Google key. Check it in Settings.'
    : /\b429\b|RESOURCE_EXHAUSTED|quota/i.test(msg) ? 'The Google key has used up its place searches for now.'
    : 'Google search is not reachable right now.';
  return `${why} Showing OpenStreetMap results instead.`;
}

interface GooglePlaceItem {
  id?: string;
  displayName?: { text?: string };
  formattedAddress?: string;
  location?: { latitude?: number; longitude?: number };
  regularOpeningHours?: {
    periods?: {
      open?: { hour?: number; minute?: number };
      close?: { hour?: number; minute?: number };
    }[];
  };
}

export async function searchGooglePlaces(query: string, apiKey: string): Promise<PlaceHit[]> {
  const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': apiKey,
      'X-Goog-FieldMask': 'places.id,places.displayName,places.formattedAddress,places.location,places.regularOpeningHours',
    },
    body: JSON.stringify({
      textQuery: /japan/i.test(query) ? query : `${query}, Japan`,
      languageCode: 'en',
      maxResultCount: 8,
    }),
  });
  if (!res.ok) {
    const err = await res.text().catch(() => '');
    throw new Error(`Google Places error ${res.status}${err ? `: ${err.slice(0, 120)}` : ''}`);
  }
  const data = (await res.json()) as { places?: GooglePlaceItem[] };
  return (data.places ?? [])
    .filter((p) => p.location?.latitude !== undefined && p.location?.longitude !== undefined)
    .map((p, i) => {
      const first = p.regularOpeningHours?.periods?.[0];
      const open = first?.open?.hour !== undefined ? `${pad2(first.open.hour)}:${pad2(first.open.minute ?? 0)}` : undefined;
      const close = first?.close?.hour !== undefined ? `${pad2(first.close.hour)}:${pad2(first.close.minute ?? 0)}` : undefined;
      return {
        id: p.id ?? `g-${i}`,
        name: p.displayName?.text ?? query,
        subtitle: p.formattedAddress?.replace(/, Japan$/i, '') ?? 'Japan',
        lat: +p.location!.latitude!.toFixed(5),
        lng: +p.location!.longitude!.toFixed(5),
        // hours past midnight (22:00 to 04:30) are kept: the close is the next morning
        open: open && close && open !== close ? open : undefined,
        close: open && close && open !== close ? close : undefined,
        source: 'google' as const,
      };
    });
}

interface OsmItem {
  place_id: number;
  display_name: string;
  lat: string;
  lon: string;
  name?: string;
  type?: string;
  namedetails?: Record<string, string>;
  address?: { city?: string; town?: string; village?: string; state?: string; province?: string; suburb?: string; quarter?: string; neighbourhood?: string; city_district?: string };
}

/** Words that name a kind of place, not a place, with their Japanese spellings: a result named only this tells a friend nothing. */
const KIND_WORDS: Record<string, string[]> = {
  ramen: ['ramen', 'ラーメン', 'らーめん', '拉麺'], sushi: ['sushi', '寿司', 'すし', '鮨'], udon: ['udon', 'うどん'], soba: ['soba', 'そば', '蕎麦'],
  cafe: ['cafe', 'café', 'coffee', 'カフェ', '喫茶'], izakaya: ['izakaya', '居酒屋'], yakitori: ['yakitori', '焼鳥', '焼き鳥'], onsen: ['onsen', '温泉'],
  temple: ['temple', '寺'], shrine: ['shrine', '神社'], park: ['park', '公園'], bar: ['bar', 'バー'],
};
const hasLatin = (s: string) => /[a-z]/i.test(s);
const KIND_LABEL: Record<string, string> = { restaurant: 'Restaurant', fast_food: 'Quick eats', cafe: 'Café', bar: 'Bar', pub: 'Bar', place_of_worship: 'Temple or shrine', attraction: 'Sight', museum: 'Museum', park: 'Park', viewpoint: 'Viewpoint', hotel: 'Hotel', station: 'Station', shop: 'Shop' };

/** A result is only a kind word (or a kind word and a street name) with no English name: drop it. */
export function isGenericHit(name: string, query: string, hasEnglishName: boolean): boolean {
  const q = query.trim().toLowerCase();
  const words = KIND_WORDS[q];
  // only a search for a kind of place ("ramen") can return results that are just that word; a search for a real
  // name ("Hotel Gracery Shinjuku") that finds exactly that name has found it
  if (!words) return false;
  const n = name.trim().toLowerCase();
  if (words.includes(n)) return true;
  if (hasEnglishName) return false;
  // "Ramen 栄通り", "ラーメン 江戸見坂": the kind word, then something that is not a name a visitor could read
  const rest = words.reduce((s, w) => s.replace(w, ''), n).trim();
  return words.some((w) => n.startsWith(w)) && !hasLatin(rest);
}

export async function searchOsmPlaces(query: string): Promise<PlaceHit[]> {
  // English names and addresses where OpenStreetMap has them; ask for a few more, since generic ones are dropped
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&namedetails=1&accept-language=en&countrycodes=jp&limit=15&q=${encodeURIComponent(query)}`;
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`Place search failed (${res.status})`);
  const rows = (await res.json()) as OsmItem[];
  const out: PlaceHit[] = [];
  for (const r of rows) {
    const parts = r.display_name.split(',').map((s) => s.trim());
    const en = r.namedetails?.['name:en'];
    const local = r.namedetails?.name ?? r.name ?? parts[0] ?? query;
    const name = en || r.name || parts[0] || query;
    if (isGenericHit(name, query, !!en)) continue;
    const a = r.address ?? {};
    const city = a.city ?? a.town ?? a.village ?? a.province ?? a.state;
    const area = [a.suburb ?? a.city_district ?? a.quarter ?? a.neighbourhood, city].filter((x): x is string => !!x && hasLatin(x));
    const kind = r.type ? KIND_LABEL[r.type] : undefined;
    // the Japanese name too, when the English one differs, so it matches the sign outside
    const also = en && local !== en ? local : '';
    const subtitle = [kind, [...new Set(area)].join(', ') || parts.slice(1, 4).filter(hasLatin).join(', '), also].filter(Boolean).join(' · ');
    out.push({ id: `osm-${r.place_id}`, name, subtitle: subtitle || city || 'Japan', city, area: area.find((x) => x !== city), lat: +parseFloat(r.lat).toFixed(5), lng: +parseFloat(r.lon).toFixed(5), source: 'osm' as const });
    if (out.length >= 8) break;
  }
  return out;
}
