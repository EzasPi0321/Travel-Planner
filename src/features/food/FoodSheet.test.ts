// @vitest-environment jsdom
// The Food sheet: real Google places from the trip server, ranked by rating and review count, with a Tabelog search
// link in place of a score; searches around the stop when the server has no key or can't be reached.
import { createElement, act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FoodSheet, rankSpots, tabelogSearch, weightedRating, type Spot } from './FoodSheet';
import type { FoodPlace } from '../../../server/food';
import type { Place } from '../../types';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const stop: Place = { id: 'fushimi', name: 'Fushimi Inari', lat: 34.9671, lng: 135.7727, dur: 90 };
const place = (o: Partial<FoodPlace> & Pick<FoodPlace, 'id' | 'name'>): FoodPlace => ({
  mapsUrl: `https://maps.google.com/?cid=${o.id}`, lat: 34.967, lng: 135.773, meters: 300, walkMin: 5, openAtMeal: true, ...o,
});

let root: Root | null = null;
let host: HTMLElement | null = null;
afterEach(() => { act(() => root?.unmount()); host?.remove(); root = null; host = null; vi.restoreAllMocks(); });

async function show(answer: () => Promise<Response>, date = '2027-03-15') {
  const f = vi.spyOn(globalThis, 'fetch').mockImplementation(answer);
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { root!.render(createElement(FoodSheet, { place: stop, meal: 'lunch', at: 750, date, onClose: () => {} })); });
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  return f;
}
const jsonResponse = (body: unknown, status = 200) => async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const names = () => [...host!.querySelectorAll('article b:first-child')].map((b) => b.textContent);

describe('FoodSheet', () => {
  it('FS1 shows real places best first, drops ones shut at the meal, and links Tabelog instead of a score', async () => {
    const f = await show(jsonResponse({ cached: false, places: [
      place({ id: 'a', name: 'Tiny Perfect', rating: 5.0, userRatingCount: 6, kind: 'Sushi Restaurant' }),
      place({ id: 'b', name: 'Honke Owariya', rating: 4.4, userRatingCount: 2100, kind: 'Soba Noodle Shop', priceRange: '¥1,000–2,000' }),
      place({ id: 'c', name: 'Night Bar', rating: 4.7, userRatingCount: 900, openAtMeal: false }),
      place({ id: 'd', name: 'Ramen Ichi', rating: 4.2, userRatingCount: 800, openAtMeal: null, priceLevel: 1 }),
    ] }));
    const asked = new URL(String(f.mock.calls[0][0]), 'http://x');
    expect(asked.pathname).toBe('/api/food/nearby');
    expect(Object.fromEntries(asked.searchParams)).toEqual({ lat: '34.9671', lng: '135.7727', at: '750', dow: '1' }); // 15 Mar 2027 is a Monday

    expect(names()).toEqual(['Honke Owariya', 'Ramen Ichi', 'Tiny Perfect']);
    const text = host!.textContent!;
    expect(text).not.toMatch(/Sample/);
    expect(text).toContain('2,100 reviews');
    expect(text).toContain('¥1,000–2,000');
    expect(text).toContain('hours not on Google');
    expect(text).toContain('3.5+ is top tier');
    const tabelog = [...host!.querySelectorAll('a')].filter((a) => a.textContent === 'Search on Tabelog');
    expect(tabelog).toHaveLength(3);
    expect(tabelog[0].getAttribute('href')).toBe(tabelogSearch('Honke Owariya'));
    expect(tabelog[0].getAttribute('href')).toBe('https://tabelog.com/rstLst/?vs=1&sk=Honke%20Owariya');
    expect([...host!.querySelectorAll('a')].some((a) => a.getAttribute('href') === 'https://maps.google.com/?cid=b')).toBe(true);
    // no made-up Tabelog score like 3.62 anywhere
    expect(text).not.toMatch(/\b3\.\d\d\b/);
  });

  it('FS2 with no Google key on the server, offers real searches around the stop instead of made-up places', async () => {
    await show(jsonResponse({ error: 'no key', reason: 'no-key' }, 503));
    const text = host!.textContent!;
    expect(text).toContain('No ratings here right now.');
    expect(text).toContain('no Google key');
    expect(names()).toHaveLength(0);
    expect(text).not.toMatch(/sample/i);
    const links = [...host!.querySelectorAll<HTMLAnchorElement>('.food-searches a')].map((a) => a.href);
    expect(links.length).toBeGreaterThan(4);
    expect(links[0]).toContain('/maps/search/Ramen/@34.96710,135.77270,17z');
  });

  it('FS3 when the server cannot be reached, still offers the searches', async () => {
    await show(async () => { throw new TypeError('Failed to fetch'); });
    expect(host!.textContent).toContain('No ratings here right now.');
    expect(host!.textContent).toContain('not reachable');
    expect(host!.querySelectorAll('.food-searches a').length).toBeGreaterThan(4);
  });

  it('FS4 says it is loading while the search runs', async () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise(() => {}));
    root = createRoot(host);
    await act(async () => { root!.render(createElement(FoodSheet, { place: stop, meal: 'dinner', at: 1110, onClose: () => {} })); });
    expect(host.textContent).toContain('Finding restaurants near Fushimi Inari');
    expect(host.querySelectorAll('article')).toHaveLength(0);
  });
});

describe('ranking', () => {
  it('FS5 weighs rating by review count', () => {
    expect(weightedRating(4.4, 2100)).toBeGreaterThan(weightedRating(5, 6));
    expect(weightedRating(undefined, 100)).toBe(0);
    const s = (id: string, rating: number, reviews: number, walk = 5): Spot => ({ id, name: id, rating, reviews, walk, mapsUrl: '', lat: 0, lng: 0, hue: 0, openAtMeal: true });
    expect(rankSpots([s('few', 4.9, 10), s('many', 4.3, 3000), s('mid', 4.5, 500)]).map((x) => x.id)).toEqual(['mid', 'many', 'few']);
  });
});
