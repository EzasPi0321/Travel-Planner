import { useState } from 'react';
import type { LatLng } from '../types';
import { Sheet } from './Sheet';
import { crowKm, leg, mapsLink } from '../plan/geo';
import { ITrain, IWalk } from './icons';

interface Props { open?: boolean; to: LatLng & { name: string }; base?: LatLng & { name: string }; onClose: () => void }

/** From where you are now (when the browser allows it), else from where you stay. Estimates here; real steps in Google Maps. */
export function DirectionsSheet({ open = true, to, base, onClose }: Props) {
  // with no start location and no hotel, there is nothing to start from until the browser shares a location
  const [from, setFrom] = useState<{ pos: LatLng; name: string; real: boolean } | null>(base ? { pos: base, name: base.name, real: false } : null);
  const [msg, setMsg] = useState('');
  const locate = () => {
    if (!('geolocation' in navigator)) { setMsg('This browser cannot share your location.'); return; }
    setMsg('Finding you…');
    navigator.geolocation.getCurrentPosition(
      (p) => { setFrom({ pos: { lat: p.coords.latitude, lng: p.coords.longitude }, name: 'Your location', real: true }); setMsg(''); },
      () => setMsg(base ? 'Location is blocked, so this starts from where you stay. Google Maps can still use your location.' : 'Location is blocked. Google Maps can still use your location.'),
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 60000 },
    );
  };
  const far = from ? crowKm(from.pos, to) > 60 : false;
  const modes = from ? [0, 2].map((w) => leg(from.pos, to, w as 0 | 2)) : [];
  return (
    <Sheet open={open} eyebrow="Directions" title={`To ${to.name}`} onClose={onClose}
      foot={<a className="btn wide" data-wide="true" style={{ textAlign: 'center', textDecoration: 'none' }} href={mapsLink(to)} target="_blank" rel="noopener noreferrer">Open in Google Maps</a>}>
      <div className="pad">
        <div className="card-b" style={{ marginTop: 0, display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{ flex: 1 }}>{from ? <>From <b>{from.name}</b>{!from.real && <span className="note"> (hotel base)</span>}</> : 'No start location set'}</span>
          {!from?.real && <button className="linkbtn" onClick={locate}>Use my location</button>}
        </div>
        {msg && <p className="note">{msg}</p>}
        {!from ? null : far ? <p className="note">You are {Math.round(crowKm(from.pos, to))} km away, too far for a city estimate. Google Maps will plan the whole trip.</p> : (
          <div style={{ marginTop: 12 }}>
            {modes.filter((m, i) => i === 0 || m.walk !== modes[0].walk).map((m, i) => (
              <div key={i} className="stop" style={{ gridTemplateColumns: '32px 1fr auto', alignItems: 'center' }}>
                <span className="ic" style={{ background: m.walk ? 'var(--ok)' : 'var(--accent)' }}>{m.walk ? <IWalk /> : <ITrain />}</span>
                <div className="n">{m.walk ? 'Walk' : m.mode === 'road' ? 'Bus, car or ferry' : m.mode === 'shinkansen' ? 'Shinkansen' : m.mode === 'express' ? 'Express train' : 'Train or subway'}<small>{m.km.toFixed(1)} km by street{m.walk ? '' : m.mode === 'train' ? ', includes 8 min station access' : m.mode === 'road' ? ', no train line here' : ', inter-city rail estimate'}</small></div>
                <div style={{ textAlign: 'right' }}><b>{m.min} min</b><div className="note">{m.yen ? `~¥${m.yen.toLocaleString()}` : 'Free'}</div></div>
              </div>
            ))}
          </div>
        )}
        <p className="note" style={{ marginTop: 12 }}>Times and fares are estimates from distance, not timetables. Google Maps gives the real lines, platforms and departures.</p>
      </div>
    </Sheet>
  );
}
