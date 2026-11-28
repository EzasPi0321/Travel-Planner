// Feature: food near a stop. Cut by deleting src/features/food and its line in src/features/index.ts.
// SAMPLE DATA: made-up restaurants with made-up ratings, generated near each stop. Phase 2 swaps in Google Places
// plus licensed Tabelog-style scores; the card shapes stay the same.
import type { Place } from '../../types';
import { Sheet } from '../../ui/Sheet';
import { toHM } from '../../dates';
import { mapsLink } from '../../plan/geo';

const KINDS: [string, string, string, number][] = [
  ['Soba', 'そば', 'Kurumi', 20], ['Tonkatsu', 'とんかつ', 'Hinata', 35], ['Sushi', '鮨', 'Shiosai', 205], ['Ramen', 'らぁめん', 'Kaede', 350],
  ['Yakitori', '焼鳥', 'Tsubame', 25], ['Tempura', '天ぷら', 'Ichika', 45], ['Udon', 'うどん', 'Mori', 140], ['Kissaten', '喫茶', 'Akari', 30],
  ['Izakaya', '居酒屋', 'Nagi', 15], ['Curry', 'カレー', 'Hoshi', 40],
];

function rng(seed: string) { let s = 7; for (const c of seed) s = (s * 31 + c.charCodeAt(0)) % 2147483647; return () => (s = (s * 16807) % 2147483647) / 2147483647; }

export interface Spot { name: string; jp: string; kind: string; google: number; reviews: number; tabelog: number; walk: number; lunch: string; dinner: string; hue: number; lat: number; lng: number }
export function spotsNear(p: Place, meal: 'lunch' | 'dinner'): Spot[] {
  const r = rng(p.id + meal);
  return [...KINDS].sort(() => r() - 0.5).slice(0, 4).map(([kind, jp, name, hue], i) => ({
    name: `${kind} ${name}`, jp: `${jp} ${name}`, kind,
    google: +(4 + r() * 0.7).toFixed(1), reviews: Math.round(120 + r() * 2400), tabelog: +(3.3 + r() * 0.5).toFixed(2),
    walk: 2 + Math.round(r() * 6),
    lunch: ['¥1,000–1,999', '¥1,000–1,999', '¥2,000–2,999', '¥999 or less'][i], dinner: ['¥3,000–3,999', '¥5,000–5,999', '¥6,000–7,999', '¥2,000–2,999'][i],
    hue, lat: p.lat + (r() - 0.5) * 0.004, lng: p.lng + (r() - 0.5) * 0.004,
  })).sort((a, b) => b.tabelog - a.tabelog);
}

export function FoodSheet({ place, meal, at, onClose }: { place: Place; meal: 'lunch' | 'dinner'; at: number; onClose: () => void }) {
  const spots = spotsNear(place, meal);
  return (
    <Sheet eyebrow={`${meal === 'lunch' ? 'Lunch' : 'Dinner'} near this stop · ${toHM(at)}`} title={`Food near ${place.name}`} onClose={onClose}>
      <div className="pad">
        <p className="note" style={{ marginTop: 0 }}>Google ratings next to Tabelog scores, where 3.5 and up is top tier. <span className="code">SAMPLE DATA</span> Live ratings come in phase 2.</p>
        <div style={{ display: 'grid', gap: 10 }}>
          {spots.map((s) => (
            <article key={s.name} className="card-b" style={{ marginTop: 0, padding: 0, overflow: 'hidden' }}>
              <div style={{ height: 56, background: `linear-gradient(120deg, hsl(${s.hue} 42% 58%), hsl(${s.hue + 25} 38% 36%))`, display: 'flex', alignItems: 'flex-end', padding: '0 12px 6px', color: '#fff', fontSize: 30, fontFamily: 'var(--serif)' }} aria-hidden>{s.jp.split(' ')[0]}</div>
              <div style={{ padding: '10px 12px' }}>
                <b>{s.name}</b> <span className="note">{s.jp} · {s.kind}</span>
                <div style={{ display: 'flex', gap: 8, margin: '8px 0 6px' }}>
                  <div className="card-b" style={{ flex: 1, margin: 0, padding: '6px 8px' }}><div className="eyebrow">Google</div><b style={{ fontFamily: 'var(--mono)', fontSize: 18 }}>{s.google.toFixed(1)}★</b> <span className="note">{s.reviews.toLocaleString()}</span></div>
                  <div className="card-b" style={{ flex: 1, margin: 0, padding: '6px 8px', ...(s.tabelog >= 3.5 ? { background: '#fff8dc', borderColor: '#d8b84a' } : {}) }}><div className="eyebrow">Tabelog{s.tabelog >= 3.5 ? ' · top tier' : ''}</div><b style={{ fontFamily: 'var(--mono)', fontSize: 18, color: s.tabelog >= 3.5 ? '#8a5a00' : undefined }}>{s.tabelog.toFixed(2)}</b></div>
                </div>
                <div className="note" style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                  <span>{s.walk} min walk · {meal === 'lunch' ? `lunch ${s.lunch}` : `dinner ${s.dinner}`}</span>
                  <a href={mapsLink(s, 'walking')} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--blue)' }}>Walk there</a>
                </div>
                {meal === 'dinner' && <div className="note" style={{ color: 'var(--warn-ink)', marginTop: 4 }}>Lunch here costs {s.lunch}: the same kitchen for less.</div>}
              </div>
            </article>
          ))}
        </div>
      </div>
    </Sheet>
  );
}
