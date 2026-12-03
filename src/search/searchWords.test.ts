// Search results a friend can read, and suggestions for the trip's own cities (ship test round 6: F4, F5).
import { describe, expect, it, vi } from 'vitest';
import { searchJapan, searchOsmPlaces } from './placesSearch';
import { suggestFromCatalogue } from '../features/suggest/placeSuggest';
import { placeLine, tripCitiesOf } from '../ui/AddPlaceSheet';
import { CATALOGUE } from '../data/places';
import { seedTrip } from '../data/seed';

describe('search and suggestions', () => {
  it('SW1 "ramen" drops results that are only the word, and shows English names and areas', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => ([
        { place_id: 1, name: 'Ramen', type: 'restaurant', display_name: 'Ramen, 栄通り, 三軒茶屋一丁目, Japan', lat: '35.6', lon: '139.6', namedetails: { name: 'Ramen' }, address: { suburb: '三軒茶屋' } },
        { place_id: 2, name: 'ラーメン', type: 'restaurant', display_name: 'ラーメン, 江戸見坂, Japan', lat: '35.6', lon: '139.7', namedetails: { name: 'ラーメン' }, address: {} },
        { place_id: 3, name: 'ラーメン 江戸見坂', type: 'restaurant', display_name: 'ラーメン 江戸見坂, Japan', lat: '35.6', lon: '139.7', namedetails: { name: 'ラーメン 江戸見坂' }, address: {} },
        { place_id: 4, name: 'Ichiran Shibuya', type: 'restaurant', display_name: 'Ichiran Shibuya, Jinnan, Shibuya, Tokyo, Japan', lat: '35.66', lon: '139.70', namedetails: { name: '一蘭 渋谷店', 'name:en': 'Ichiran Shibuya' }, address: { suburb: 'Jinnan', city: 'Shibuya' } },
      ]),
    })));
    const hits = await searchOsmPlaces('ramen');
    vi.unstubAllGlobals();
    expect(hits.map((h) => h.name)).toEqual(['Ichiran Shibuya']);
    expect(hits[0].subtitle).toBe('Restaurant · Jinnan, Shibuya · 一蘭 渋谷店');
    expect(hits[0].area).toBe('Jinnan');
  });

  it('SW2 a Tokyo trip is suggested Tokyo places only, and a place reads the same in every list', () => {
    const t = seedTrip();
    const cities = tripCitiesOf(t);
    const sugs = suggestFromCatalogue(t, new Set(t.places.map((p) => p.id)), 6);
    expect(sugs.length).toBeGreaterThan(0);
    for (const p of sugs) expect(cities.has(p.city ?? 'Tokyo')).toBe(true);
    const closed = CATALOGUE.find((p) => p.closedNote && p.fee)!;
    expect(placeLine(closed)).toContain(closed.closedNote!);
    expect(placeLine(closed)).toContain(`¥${closed.fee!.toLocaleString()}`);
    expect(tripCitiesOf({ ...t, places: [], cities: [] })).toEqual(new Set(['Tokyo']));
  });

  it('SW3 a search for a real name that finds exactly that name keeps it (round 9: F4)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ([
      { place_id: 7, name: 'Hotel Gracery Shinjuku', type: 'hotel', display_name: 'Hotel Gracery Shinjuku, Kabukicho, Shinjuku, Tokyo, Japan', lat: '35.6948', lon: '139.7016', namedetails: { name: 'ホテルグレイスリー新宿', 'name:en': 'Hotel Gracery Shinjuku' }, address: { suburb: 'Kabukicho', city: 'Shinjuku' } },
    ]) })));
    const hits = await searchOsmPlaces('Hotel Gracery Shinjuku');
    vi.unstubAllGlobals();
    expect(hits.map((h) => h.name)).toEqual(['Hotel Gracery Shinjuku']);
  });

  it('SW4 when Google refuses the key, the free search answers and says why, in words', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => (String(url).includes('googleapis')
      ? { ok: false, status: 403, text: async () => '{ "error": { "code": 403, "status": "PERMISSION_DENIED" } }' }
      : { ok: true, json: async () => ([{ place_id: 9, name: 'Tokyo DisneySea', type: 'theme_park', display_name: 'Tokyo DisneySea, Maihama, Urayasu, Chiba, Japan', lat: '35.6267', lon: '139.8851', namedetails: { name: '東京ディズニーシー', 'name:en': 'Tokyo DisneySea' }, address: { suburb: 'Maihama', city: 'Urayasu' } }]) })));
    const r = await searchJapan('DisneySea', 'AIza-test');
    vi.unstubAllGlobals();
    expect(r.hits.map((h) => h.name)).toEqual(['Tokyo DisneySea']);
    expect(r.note).toContain('Places API (New)');
    expect(r.note).not.toContain('PERMISSION_DENIED');
  });
});

