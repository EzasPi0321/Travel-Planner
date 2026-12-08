// Restaurants near a stop: Google Places Nearby Search through the server, with the key kept here, cached and capped.
// Google is stubbed: no real key and no network in these tests.
import { describe, expect, it, vi } from 'vitest';
import { createServer } from 'node:http';
import { createHandler } from './app';
import { createMemoryStore } from './store';
import { FOOD_FIELD_MASK, FOOD_LIMITS, openAt } from './food';

const FAKE_KEY = 'test-key-not-real';
const KYOTO = { lat: 34.9671, lng: 135.7727 };

// Monday 11:00–15:00 and 17:00–22:00 only
const lunchAndDinnerMonday = { periods: [{ open: { day: 1, hour: 11, minute: 0 }, close: { day: 1, hour: 15, minute: 0 } }, { open: { day: 1, hour: 17, minute: 0 }, close: { day: 1, hour: 22, minute: 0 } }] };
const googleAnswer = {
  places: [
    { id: 'p1', displayName: { text: 'Honke Owariya' }, primaryTypeDisplayName: { text: 'Soba Noodle Shop' }, location: { latitude: 34.968, longitude: 135.773 },
      rating: 4.3, userRatingCount: 2100, priceLevel: 'PRICE_LEVEL_MODERATE', priceRange: { startPrice: { currencyCode: 'JPY', units: '1000' }, endPrice: { currencyCode: 'JPY', units: '2000' } },
      googleMapsUri: 'https://maps.google.com/?cid=1', regularOpeningHours: lunchAndDinnerMonday },
    { id: 'p2', displayName: { text: 'Night Bar' }, location: { latitude: 34.9665, longitude: 135.772 }, rating: 4.8, userRatingCount: 9,
      regularOpeningHours: { periods: [{ open: { day: 1, hour: 20, minute: 0 }, close: { day: 2, hour: 2, minute: 0 } }] } },
    { id: 'p3', displayName: { text: 'No Hours Ramen' }, location: { latitude: 34.967, longitude: 135.774 }, rating: 4.1, userRatingCount: 400 },
    { id: 'bad', displayName: { text: 'No location' } },
  ],
};

function stubGoogle(answer: () => Response = () => new Response(JSON.stringify(googleAnswer), { status: 200 })) {
  return vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => answer());
}

async function withServer(opts: { googleMapsKey?: string; fetchImpl?: typeof fetch }, fn: (get: (q: string) => Promise<{ status: number; body: any; text: string }>) => Promise<void>) {
  const srv = createServer(createHandler({ store: createMemoryStore(), ...opts }));
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', () => r()));
  const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  const get = async (q: string) => { const r = await fetch(`${base}/api/food/nearby?${q}`); const text = await r.text(); return { status: r.status, body: JSON.parse(text), text }; };
  try { await fn(get); } finally { await new Promise<void>((r) => srv.close(() => r())); }
}
const q = (o: Record<string, string | number>) => new URLSearchParams(Object.entries(o).map(([k, v]) => [k, String(v)])).toString();

describe('GET /api/food/nearby', () => {
  it('F1 with no key it says so and never calls Google', async () => {
    const g = stubGoogle();
    await withServer({ fetchImpl: g as unknown as typeof fetch }, async (get) => {
      const r = await get(q({ ...KYOTO, at: 720, dow: 1 }));
      expect(r.status).toBe(503);
      expect(r.body.reason).toBe('no-key');
    });
    expect(g).not.toHaveBeenCalled();
  });

  it('F2 asks Nearby Search for restaurants with a narrow field mask, and keeps the key off the answer', async () => {
    const g = stubGoogle();
    await withServer({ googleMapsKey: FAKE_KEY, fetchImpl: g as unknown as typeof fetch }, async (get) => {
      const r = await get(q({ ...KYOTO, at: 720, dow: 1 }));
      expect(r.status).toBe(200);
      expect(r.text).not.toContain(FAKE_KEY);
      const [url, init] = g.mock.calls[0];
      expect(String(url)).toBe('https://places.googleapis.com/v1/places:searchNearby');
      const h = init!.headers as Record<string, string>;
      expect(h['X-Goog-Api-Key']).toBe(FAKE_KEY);
      expect(h['X-Goog-FieldMask']).toBe(FOOD_FIELD_MASK);
      expect(FOOD_FIELD_MASK).not.toMatch(/places\.\*|reviews|photos|editorialSummary/);
      const sent = JSON.parse(String(init!.body));
      expect(sent.includedPrimaryTypes).toContain('restaurant');
      expect(sent.includedTypes).toBeUndefined();
      expect(sent.locationRestriction.circle.radius).toBe(FOOD_LIMITS.radiusM);

      const byId = Object.fromEntries(r.body.places.map((p: { id: string }) => [p.id, p]));
      expect(Object.keys(byId)).toEqual(['p1', 'p2', 'p3']); // the one with no location is dropped
      expect(byId.p1).toMatchObject({ name: 'Honke Owariya', kind: 'Soba Noodle Shop', rating: 4.3, userRatingCount: 2100, priceLevel: 2, priceRange: '¥1,000–2,000', mapsUrl: 'https://maps.google.com/?cid=1', openAtMeal: true });
      expect(byId.p1.walkMin).toBeGreaterThan(0);
      expect(byId.p1.meters).toBeGreaterThan(50);
      expect(byId.p2.openAtMeal).toBe(false); // a bar that opens at 20:00 is shut at noon
      expect(byId.p3.openAtMeal).toBeNull(); // no hours on Google
    });
  });

  it('F3 caches by ~100 m square: a second look nearby, even at another time, does not call Google again', async () => {
    const g = stubGoogle();
    await withServer({ googleMapsKey: FAKE_KEY, fetchImpl: g as unknown as typeof fetch }, async (get) => {
      expect((await get(q({ ...KYOTO, at: 720, dow: 1 }))).body.cached).toBe(false);
      const again = await get(q({ lat: KYOTO.lat + 0.0002, lng: KYOTO.lng, at: 1140, dow: 1 }));
      expect(again.body.cached).toBe(true);
      // the meal-time filter runs after the cache: at 19:00 the soba shop is open, the bar still shut
      const p2 = again.body.places.find((p: { id: string }) => p.id === 'p2');
      expect(p2.openAtMeal).toBe(false);
      expect(again.body.places.find((p: { id: string }) => p.id === 'p1').openAtMeal).toBe(true);
    });
    expect(g).toHaveBeenCalledTimes(1);
  });

  it('F4 caps one address per hour, so a loop cannot run up the bill', async () => {
    const g = stubGoogle();
    await withServer({ googleMapsKey: FAKE_KEY, fetchImpl: g as unknown as typeof fetch }, async (get) => {
      for (let i = 0; i < FOOD_LIMITS.perAddressPerHour; i++) expect((await get(q({ lat: 35 + i * 0.01, lng: 135 }))).status).toBe(200);
      const over = await get(q({ lat: 36, lng: 135 }));
      expect(over.status).toBe(429);
      expect(over.body.reason).toBe('rate-limit');
      expect((await get(q({ lat: 35, lng: 135 }))).status).toBe(200); // cached squares still answer
    });
    expect(g).toHaveBeenCalledTimes(FOOD_LIMITS.perAddressPerHour);
  });

  it('F5 a Google refusal becomes a plain error, and bad coordinates are refused before any call', async () => {
    const g = stubGoogle(() => new Response(JSON.stringify({ error: { status: 'PERMISSION_DENIED' } }), { status: 403 }));
    await withServer({ googleMapsKey: FAKE_KEY, fetchImpl: g as unknown as typeof fetch }, async (get) => {
      const r = await get(q({ ...KYOTO }));
      expect(r.status).toBe(502);
      expect(r.body.reason).toBe('google');
      expect(r.body.error).toMatch(/Places API \(New\)/);
      expect(r.text).not.toContain(FAKE_KEY);
      expect((await get('lat=abc&lng=1')).status).toBe(400);
      expect((await get('lat=95&lng=1')).status).toBe(400);
    });
    expect(g).toHaveBeenCalledTimes(1);
  });
});

describe('openAt', () => {
  it('F6 reads Google periods, including ones past midnight and past Saturday', () => {
    expect(openAt(lunchAndDinnerMonday.periods, 1, 12 * 60)).toBe(true);
    expect(openAt(lunchAndDinnerMonday.periods, 1, 16 * 60)).toBe(false);
    expect(openAt(lunchAndDinnerMonday.periods, 2, 12 * 60)).toBe(false);
    const lateSat = [{ open: { day: 6, hour: 22, minute: 0 }, close: { day: 0, hour: 3, minute: 0 } }];
    expect(openAt(lateSat, 0, 60)).toBe(true);
    expect(openAt(lateSat, 0, 4 * 60)).toBe(false);
    expect(openAt([{ open: { day: 0, hour: 0, minute: 0 } }], 3, 600)).toBe(true); // open around the clock
    expect(openAt(undefined, 1, 600)).toBeNull();
  });
});
