import { useMemo, useState } from 'react';
import type { LatLng, Place } from '../types';
import { CATALOGUE } from '../data/places';
import { Sheet } from './Sheet';
import { DOW } from '../dates';
import { newId } from '../import/toBookings';

interface Props { have: Set<string>; onAdd: (p: Place) => void; onClose: () => void; picked: LatLng | null; onPickMode: () => void }

export function AddPlaceSheet({ have, onAdd, onClose, picked, onPickMode }: Props) {
  const [q, setQ] = useState('');
  const [mode, setMode] = useState<'search' | 'own'>(picked ? 'own' : 'search');
  const [own, setOwn] = useState({ name: '', dur: '60', open: '09:00', close: '18:00', lat: picked ? String(picked.lat) : '', lng: picked ? String(picked.lng) : '', closed: [] as number[] });
  const hits = useMemo(() => {
    const s = q.trim().toLowerCase();
    return CATALOGUE.filter((p) => !s || p.name.toLowerCase().includes(s) || (p.area ?? '').toLowerCase().includes(s));
  }, [q]);
  const lat = parseFloat(own.lat), lng = parseFloat(own.lng);
  const ownOk = own.name.trim() && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && +own.dur > 0 && own.open < own.close;

  return (
    <Sheet eyebrow="Add a place" title={mode === 'search' ? 'Find a place in Tokyo' : 'Add your own place'} onClose={onClose}
      foot={mode === 'own' ? <>
        <button className="btn" disabled={!ownOk} onClick={() => onAdd({ id: newId('p'), name: own.name.trim(), lat, lng, dur: +own.dur, open: own.open, close: own.close, closedDays: own.closed.length ? own.closed : undefined, closedNote: own.closed.length ? 'Closed ' + own.closed.map((d) => DOW[d]).join(', ') : undefined, custom: true })}>Add to wishlist</button>
        <button className="ghost" onClick={() => setMode('search')}>Back to search</button>
      </> : undefined}>
      {mode === 'search' ? (
        <div className="pad">
          <input className="paste" style={{ minHeight: 0, fontFamily: 'var(--serif)', fontSize: 16 }} autoFocus placeholder="Search places or areas: Ueno, garden, museum…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search places" />
          <div style={{ marginTop: 8 }}>
            {hits.map((p) => (
              <div key={p.id} className="stop" style={{ gridTemplateColumns: '1fr auto' }}>
                <div className="n">{p.name}<small>{p.area}{p.open ? ` · ${p.open}–${p.close}` : ''}{p.closedNote ? ` · ${p.closedNote}` : ''}{p.fee ? ` · ¥${p.fee.toLocaleString()}` : ' · free'}</small></div>
                {have.has(p.id) ? <span className="note" style={{ paddingTop: 6 }}>In trip</span> : <button className="chip" onClick={() => onAdd({ ...p })}>Add</button>}
              </div>
            ))}
            {!hits.length && <div className="empty">Nothing in the built-in list matches “{q}”. Add it as your own place.</div>}
          </div>
          <button className="ghost" style={{ marginTop: 12, width: '100%' }} onClick={() => setMode('own')}>Add your own place by name and map position</button>
          <p className="note">Hours and closed days are typical values. Check before you go.</p>
        </div>
      ) : (
        <div className="pad">
          <label className="fr" style={{ opacity: 1, animation: 'none' }}><span>Name</span><input value={own.name} onChange={(e) => setOwn({ ...own, name: e.target.value })} placeholder="Ramen shop from a friend" autoFocus /></label>
          <div className="fr" style={{ opacity: 1, animation: 'none' }}><span>Position</span>
            <div className="two"><input aria-label="Latitude" inputMode="decimal" value={own.lat} onChange={(e) => setOwn({ ...own, lat: e.target.value })} placeholder="35.68" /><input aria-label="Longitude" inputMode="decimal" value={own.lng} onChange={(e) => setOwn({ ...own, lng: e.target.value })} placeholder="139.76" /></div>
          </div>
          <button className="linkbtn" style={{ margin: '2px 0 8px 100px', fontSize: 13.5 }} onClick={onPickMode}>Tap the map to set the position</button>
          <div className="fr" style={{ opacity: 1, animation: 'none' }}><span>Open</span><div className="two"><input type="time" aria-label="Opens" value={own.open} onChange={(e) => setOwn({ ...own, open: e.target.value })} /><input type="time" aria-label="Closes" value={own.close} onChange={(e) => setOwn({ ...own, close: e.target.value })} /></div></div>
          <label className="fr" style={{ opacity: 1, animation: 'none' }}><span>Minutes there</span><input type="number" min={10} max={600} step={5} value={own.dur} onChange={(e) => setOwn({ ...own, dur: e.target.value })} /></label>
          <div className="fr" style={{ opacity: 1, animation: 'none' }}><span>Closed on</span>
            <div className="samples" style={{ margin: 0 }}>{DOW.map((d, i) => (
              <button key={d} className="chip" aria-pressed={own.closed.includes(i)} style={own.closed.includes(i) ? { background: 'var(--ink)', color: '#fff', borderColor: 'var(--ink)' } : undefined}
                onClick={() => setOwn({ ...own, closed: own.closed.includes(i) ? own.closed.filter((x) => x !== i) : [...own.closed, i] })}>{d}</button>
            ))}</div>
          </div>
          {!ownOk && own.name && <p className="note">Needs a name, a map position, and an opening time before the closing time.</p>}
        </div>
      )}
    </Sheet>
  );
}
