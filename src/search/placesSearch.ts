// Live place search across Japan: uses Google Places API (New) when a Google key is set,
// and falls back to OpenStreetMap Nominatim (free, no key) otherwise.

export interface PlaceHit {
  id: string;
  name: string;
  subtitle: string;
  city?: string;
  lat: number;
  lng: number;
  open?: string;
  close?: string;
  source: 'google' | 'osm';
}

const pad2 = (n: number) => String(n).padStart(2, '0');

export async function searchJapanPlaces(query: string, googleKey?: string): Promise<PlaceHit[]> {
  const q = query.trim();
  if (!q) return [];
  if (googleKey) return searchGooglePlaces(q, googleKey);
  return searchOsmPlaces(q);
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
        open: open && close && open < close ? open : undefined,
        close: open && close && open < close ? close : undefined,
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
  address?: { city?: string; town?: string; village?: string; state?: string; suburb?: string };
}

export async function searchOsmPlaces(query: string): Promise<PlaceHit[]> {
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&countrycodes=jp&limit=8&q=${encodeURIComponent(query)}`;
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`Place search failed (${res.status})`);
  const rows = (await res.json()) as OsmItem[];
  return rows.map((r) => {
    const parts = r.display_name.split(',').map((s) => s.trim());
    const name = r.name || parts[0] || query;
    const city = r.address?.city ?? r.address?.town ?? r.address?.village ?? r.address?.state;
    return {
      id: `osm-${r.place_id}`,
      name,
      subtitle: parts.slice(1, 4).join(', ') || city || 'Japan',
      city,
      lat: +parseFloat(r.lat).toFixed(5),
      lng: +parseFloat(r.lon).toFixed(5),
      source: 'osm' as const,
    };
  });
}
