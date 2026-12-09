// Feature: food near a stop. Cut by deleting src/features/food and its line in src/features/index.ts.
// Real restaurants with Google ratings come from the trip server (GET /api/food/nearby), which keeps the Google key.
// Tabelog has no public API and its terms forbid scraping, so each card links to a Tabelog search instead of a score.
// With no server key, or when the search fails, the sheet offers searches near the stop that open Google Maps there:
// real restaurants, just without ratings in the app (made-up sample cards were no use to someone standing there).
import { useEffect, useState } from 'react';
import type { ISODate, Place } from '../../types';
import { Sheet } from '../../ui/Sheet';
import { toHM, weekday } from '../../dates';
import { mapsLink } from '../../plan/geo';
import type { FoodPlace } from '../../../server/food';

/** One card: a real Google place, or a made-up sample when real ones can't be had. */
export interface Spot {
  id: string;
  name: string;
  kind?: string;
  rating?: number;
  reviews?: number;
  /** "¥2,000–3,000", or ¥ signs for Google's price band */
  price?: string;
  walk: number;
  mapsUrl: string;
  lat: number;
  lng: number;
  hue: number;
  openAtMeal: boolean | null;
  sample?: boolean;
}

const KINDS: [string, string, number][] = [
  ['Soba', 'Kurumi', 20], ['Tonkatsu', 'Hinata', 35], ['Sushi', 'Shiosai', 205], ['Ramen', 'Kaede', 350],
  ['Yakitori', 'Tsubame', 25], ['Tempura', 'Ichika', 45], ['Udon', 'Mori', 140], ['Kissaten', 'Akari', 30],
  ['Izakaya', 'Nagi', 15], ['Curry', 'Hoshi', 40],
];

function rng(seed: string) { let s = 7; for (const c of seed) s = (s * 31 + c.charCodeAt(0)) % 2147483647; return () => (s = (s * 16807) % 2147483647) / 2147483647; }
const hueOf = (s: string) => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };

/** What to look for near a stop when the app cannot search itself: each opens a Google Maps search right there. */
export const SEARCHES: Record<'lunch' | 'dinner', string[]> = {
  lunch: ['Ramen', 'Soba', 'Udon', 'Sushi', 'Tonkatsu', 'Teishoku', 'Curry rice', 'Cafe'],
  dinner: ['Izakaya', 'Yakitori', 'Sushi', 'Ramen', 'Yakiniku', 'Okonomiyaki', 'Tempura', 'Shabu-shabu'],
};
export const searchNear = (what: string, p: Pick<Place, 'lat' | 'lng'>) =>
  `https://www.google.com/maps/search/${encodeURIComponent(what)}/@${p.lat.toFixed(5)},${p.lng.toFixed(5)},17z`;

/** Made-up restaurants near a stop. No longer shown; kept for the ranking tests' shape. */
export function spotsNear(p: Place, meal: 'lunch' | 'dinner'): Spot[] {
  const r = rng(p.id + meal);
  return [...KINDS].sort(() => r() - 0.5).slice(0, 4).map(([kind, name, hue], i) => {
    const lat = p.lat + (r() - 0.5) * 0.004, lng = p.lng + (r() - 0.5) * 0.004;
    return {
      id: `sample-${i}`, name: `${kind} ${name}`, kind, sample: true,
      rating: +(4 + r() * 0.7).toFixed(1), reviews: Math.round(120 + r() * 2400), walk: 2 + Math.round(r() * 6),
      price: meal === 'lunch' ? ['¥1,000–1,999', '¥1,000–1,999', '¥2,000–2,999', '¥999 or less'][i] : ['¥3,000–3,999', '¥5,000–5,999', '¥6,000–7,999', '¥2,000–2,999'][i],
      hue, lat, lng, mapsUrl: mapsLink({ lat, lng }, 'walking'), openAtMeal: null,
    };
  });
}

/** Rating pulled toward a typical 3.9 until a place has a few hundred reviews: a 4.9 from 12 people ranks below a 4.4 from 2,000. */
export function weightedRating(rating: number | undefined, reviews: number | undefined, prior = 3.9, m = 150): number {
  if (rating === undefined || !reviews) return 0;
  return (reviews / (reviews + m)) * rating + (m / (reviews + m)) * prior;
}

export function rankSpots(spots: Spot[]): Spot[] {
  return [...spots].sort((a, b) => weightedRating(b.rating, b.reviews) - weightedRating(a.rating, a.reviews) || a.walk - b.walk);
}

export function fromGoogle(p: FoodPlace): Spot {
  return {
    id: p.id, name: p.name, kind: p.kind, rating: p.rating, reviews: p.userRatingCount,
    price: p.priceRange ?? (p.priceLevel ? '¥'.repeat(p.priceLevel) : undefined),
    walk: p.walkMin, mapsUrl: p.mapsUrl, lat: p.lat, lng: p.lng, hue: hueOf(p.kind ?? p.name), openAtMeal: p.openAtMeal,
  };
}

/** Tabelog's own keyword search for a restaurant's name: no scraping, the person reads the score on Tabelog. */
export const tabelogSearch = (name: string) => `https://tabelog.com/rstLst/?vs=1&sk=${encodeURIComponent(name)}`;

type Load =
  | { state: 'loading' }
  | { state: 'live'; spots: Spot[]; noneOpen: boolean }
  | { state: 'sample'; why: string };

export function FoodSheet({ open = true, place, meal, at, date, onClose }: { open?: boolean; place: Place; meal: 'lunch' | 'dinner'; at: number; date?: ISODate; onClose: () => void }) {
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const dow = date ? weekday(date) : undefined;
  useEffect(() => {
    const ctl = new AbortController();
    setLoad({ state: 'loading' });
    const q = new URLSearchParams({ lat: String(place.lat), lng: String(place.lng), at: String(at % 1440), ...(dow !== undefined ? { dow: String(dow) } : {}) });
    fetch(`/api/food/nearby?${q}`, { signal: ctl.signal })
      .then(async (r) => {
        const body = r.headers.get('content-type')?.includes('json') ? await r.json() as { places?: FoodPlace[]; error?: string; reason?: string } : {};
        if (!r.ok || !body.places) {
          setLoad({ state: 'sample', why: body.reason === 'no-key' ? 'This trip server has no Google key yet.' : body.error ?? 'The restaurant search is not reachable from here.' });
          return;
        }
        const all = rankSpots(body.places.map(fromGoogle).filter((s) => s.rating !== undefined));
        const openOnes = all.filter((s) => s.openAtMeal !== false);
        if (!all.length) { setLoad({ state: 'sample', why: 'Google found no rated restaurants within a short walk.' }); return; }
        setLoad({ state: 'live', spots: (openOnes.length ? openOnes : all).slice(0, 8), noneOpen: !openOnes.length });
      })
      .catch((e: Error) => { if (e.name !== 'AbortError') setLoad({ state: 'sample', why: 'The restaurant search is not reachable from here.' }); });
    return () => ctl.abort();
  }, [place.lat, place.lng, at, dow]);

  const spots = load.state === 'live' ? load.spots : [];
  const when = `${meal} at ${toHM(at % 1440)}`;
  // a meal placeholder is called "Dinner": name where it is instead ("Food near Asakusa", not "Food near Dinner")
  const here = /^(breakfast|lunch|dinner)$/i.test(place.name.trim()) ? place.area ?? place.city ?? 'this stop' : place.name;
  return (
    <Sheet open={open} eyebrow={`${meal === 'lunch' ? 'Lunch' : 'Dinner'} near stop · ${toHM(at % 1440)}`} title={`Food near ${here}`} onClose={onClose}>
      <div className="pad">
        {load.state !== 'sample' && <p className="note" style={{ marginTop: 0 }}>
          Google ratings, best first: a high rating from many reviews beats a perfect one from a few. Tabelog has no public ratings feed, so
          each card links to a Tabelog search: 3.5+ there is top tier.
        </p>}
        {load.state === 'loading' && <p className="note" role="status">Finding restaurants near {here}…</p>}
        {load.state === 'sample' && (
          <>
            <p className="notes" role="status"><b>No ratings here right now.</b> {load.why} Search right around {here} instead: each opens Google Maps there, with real places, ratings and opening hours.</p>
            <div className="food-searches" role="list" aria-label={`Food searches near ${here}`}>
              {SEARCHES[meal].map((k) => (
                <a key={k} role="listitem" className="chip" href={searchNear(k, place)} target="_blank" rel="noopener noreferrer">{k} nearby</a>
              ))}
              <a role="listitem" className="chip" href={searchNear(meal === 'lunch' ? 'lunch' : 'dinner', place)} target="_blank" rel="noopener noreferrer">Any {meal} nearby</a>
            </div>
            <p className="note">On Tabelog, search the station or area name: 3.5+ there is top tier. <a href={tabelogSearch(place.area ?? place.name)} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--accent)', fontWeight: 500 }}>Tabelog for {place.area ?? place.name}</a></p>
          </>
        )}
        {load.state === 'live' && (
          <p className="note" role="status">
            {load.noneOpen ? `None of these list hours open for ${when}: check before you go.` : `Open for ${when}${dow === undefined ? '' : ' that day'}, or with no hours on Google.`} Within about a 10 minute walk.
          </p>
        )}
        <div style={{ display: 'grid', gap: 10 }}>
          {spots.map((s) => (
            <article key={s.id} className="card-b" style={{ marginTop: 0, padding: 0, overflow: 'hidden' }}>
              <div style={{ height: 36, background: `hsl(${s.hue} 38% 42%)`, display: 'flex', alignItems: 'flex-end', padding: '0 12px 6px', color: '#fff', fontSize: 14, fontWeight: 600 }} aria-hidden>{s.sample ? `Sample · ${s.kind}` : s.kind ?? 'Restaurant'}</div>
              <div style={{ padding: '12px' }}>
                <b>{s.name}</b>{s.sample && <span className="note"> (sample)</span>}
                <div style={{ display: 'flex', gap: 8, margin: '8px 0 6px' }}>
                  <div className="card-b" style={{ flex: 1, margin: 0, padding: '8px', background: 'var(--paper)' }}>
                    <div className="sh-sub">{s.sample ? 'Google (sample)' : 'Google'}</div>
                    <b style={{ fontSize: 16 }}>{s.rating?.toFixed(1)}</b> <span className="note">{(s.reviews ?? 0).toLocaleString()} reviews</span>
                  </div>
                  <div className="card-b" style={{ flex: 1, margin: 0, padding: '8px', background: 'var(--paper)' }}>
                    <div className="sh-sub">Tabelog (3.5+ is top tier)</div>
                    <a href={tabelogSearch(s.name)} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--accent)', fontWeight: 500 }}>Search on Tabelog</a>
                  </div>
                </div>
                <div className="note" style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                  <span>{s.walk} min walk{s.price ? ` · ${s.price}` : ''}{s.openAtMeal === null && !s.sample ? ' · hours not on Google' : ''}</span>
                  <span style={{ display: 'flex', gap: 12 }}>
                    {!s.sample && <a href={s.mapsUrl} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--accent)', fontWeight: 500 }}>Google Maps</a>}
                    <a href={mapsLink(s, 'walking')} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--accent)', fontWeight: 500 }}>Walk there</a>
                  </span>
                </div>
              </div>
            </article>
          ))}
        </div>
      </div>
    </Sheet>
  );
}
