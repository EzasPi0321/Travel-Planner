import { describe, expect, it, vi } from 'vitest';
import { searchGooglePlaces, searchOsmPlaces } from './placesSearch';

describe('Japan place search mapping (mocked fetch)', () => {
  it('maps Google Places API (New) responses with hours', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => ({
        places: [{
          id: 'g1',
          displayName: { text: 'Kinkaku-ji' },
          formattedAddress: '1 Kinkakujicho, Kita Ward, Kyoto, Japan',
          location: { latitude: 35.0394, longitude: 135.7292 },
          regularOpeningHours: { periods: [{ open: { hour: 9, minute: 0 }, close: { hour: 17, minute: 0 } }] },
        }],
      }),
    })));
    const hits = await searchGooglePlaces('Kinkaku-ji', 'test-key');
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({
      name: 'Kinkaku-ji',
      lat: 35.0394,
      lng: 135.7292,
      open: '09:00',
      close: '17:00',
      source: 'google',
    });
    vi.unstubAllGlobals();
  });

  it('maps OpenStreetMap Nominatim responses for no-key Japan search', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => ([{
        place_id: 42,
        name: 'Fushimi Inari Taisha',
        display_name: 'Fushimi Inari Taisha, Fushimi Ward, Kyoto, Japan',
        lat: '34.9671',
        lon: '135.7727',
        address: { city: 'Kyoto' },
      }]),
    })));
    const hits = await searchOsmPlaces('Fushimi Inari');
    expect(hits[0]).toMatchObject({
      name: 'Fushimi Inari Taisha',
      city: 'Kyoto',
      lat: 34.9671,
      lng: 135.7727,
      source: 'osm',
    });
    vi.unstubAllGlobals();
  });
});
