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

const hueOf = (s: string) => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };

/** What to look for near a stop when the app cannot search itself: each opens a Google Maps search right there. */
export const SEARCHES: Record<'lunch' | 'dinner', string[]> = {
  lunch: ['Ramen', 'Soba', 'Udon', 'Sushi', 'Tonkatsu', 'Teishoku', 'Curry rice', 'Cafe'],
  dinner: ['Izakaya', 'Yakitori', 'Sushi', 'Ramen', 'Yakiniku', 'Okonomiyaki', 'Tempura', 'Shabu-shabu'],
};
export const searchNear = (what: string, p: Pick<Place, 'lat' | 'lng'>) =>
  `https://www.google.com/maps/search/${encodeURIComponent(what)}/@${p.lat.toFixed(5)},${p.lng.toFixed(5)},17z`;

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
    <Sheet open={open} eyebrow={`${meal === 'lunch' ? 'Lunch' : 'Dinner'} · ${toHM(at % 1440)}`} title={`Food near ${here}`} onClose={onClose}>
      <div className="pad">
        {load.state !== 'sample' && <p className="note" style={{ marginTop: 0 }}>
          Ranked by Google rating and review count. On Tabelog, 3.5+ is top tier.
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
        <div className="food-list">
          {spots.map((s) => (
            <article key={s.id} className="food-row">
              <div className="food-top">
                <div>
                  <b>{s.name}</b>{s.sample && <span className="note"> (sample)</span>}
                  <div className="note">{s.kind ?? 'Restaurant'} · <span className="num">{s.walk} min walk</span>{s.price ? <> · <span className="num">{s.price}</span></> : ''}{s.openAtMeal === null && !s.sample ? ' · hours not on Google' : ''}</div>
                </div>
                <div className="food-score">
                  <span className="num">★ {s.rating?.toFixed(1)}</span>
                  <small className="num">{(s.reviews ?? 0).toLocaleString()} reviews</small>
                </div>
              </div>
              <div className="food-links">
                <a href={tabelogSearch(s.name)} target="_blank" rel="noopener noreferrer" className="linkbtn">Search on Tabelog</a>
                {!s.sample && <a href={s.mapsUrl} target="_blank" rel="noopener noreferrer" className="linkbtn">Google Maps</a>}
                <a href={mapsLink(s, 'walking')} target="_blank" rel="noopener noreferrer" className="linkbtn">Walk there</a>
              </div>
            </article>
          ))}
        </div>
      </div>
    </Sheet>
  );
}
