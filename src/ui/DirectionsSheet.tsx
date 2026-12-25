import { useState } from 'react';
import type { LatLng } from '../types';
import { Sheet } from './Sheet';
import { crowKm, leg, mapsLink } from '../plan/geo';
import { appleMapsUrl, isIOS } from './openMaps';
import { ITrain, IWalk } from './icons';

interface Props {
  open?: boolean;
  to: LatLng & { name: string };
  /** the hotel you start from that day */
  base?: LatLng & { name: string };
  /** the stop before this one that day (or the last stop, for the ride back to the hotel): where you will be */
  prev?: LatLng & { name: string };
  /** the ride back to the hotel at the end of the day: `prev` is the day's last stop */
  isBack?: boolean;
  /** on the day itself: start from where the phone is, not from where the plan says you should be */
  live?: boolean;
  onClose: () => void;
}
type From = { pos: LatLng; name: string; kind: 'prev' | 'hotel' | 'here' };

/** From the stop before (where you will be), the hotel, or where you are now. Estimates here; real steps in Google Maps. */
export function DirectionsSheet({ open = true, to, base, prev, isBack, live, onClose }: Props) {
  // with no start location and no hotel, there is nothing to start from until the browser shares a location
  const [from, setFrom] = useState<From | null>(live ? null : prev ? { pos: prev, name: prev.name, kind: 'prev' } : base ? { pos: base, name: base.name, kind: 'hotel' } : null);
  const [msg, setMsg] = useState('');
  const locate = () => {
    if (!('geolocation' in navigator)) { setMsg('This browser cannot share your location.'); return; }
    setMsg('Finding you…');
    navigator.geolocation.getCurrentPosition(
      (p) => { setFrom({ pos: { lat: p.coords.latitude, lng: p.coords.longitude }, name: 'Your location', kind: 'here' }); setMsg(''); },
      () => setMsg(from ? `Location is blocked, so this still starts from ${from.name}.` : 'Location is blocked. Google Maps can still use your location.'),
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 60000 },
    );
  };
  const far = from ? crowKm(from.pos, to) > 60 : false;
  const modes = from ? [0, 2].map((w) => leg(from.pos, to, w as 0 | 2)) : [];
  return (
    <Sheet open={open} title={`Directions to ${to.name}`} onClose={onClose}
      foot={(() => {
        const start = from && from.kind !== 'here' ? from.pos : undefined;
        const google = mapsLink(to, 'transit', start);
        // on an iPhone: the phone's own Apple Maps first (the owner's pick), Google Maps beside it; elsewhere one wide button
        return isIOS()
          ? <span className="map-pick">
            <a className="btn" href={appleMapsUrl(to, start)} target="_blank" rel="noopener noreferrer">Apple Maps</a>
            <a className="btn outline" href={google} target="_blank" rel="noopener noreferrer">Google Maps</a>
          </span>
          : <a className="btn wide" data-wide="true" style={{ textAlign: 'center', textDecoration: 'none' }} href={google} target="_blank" rel="noopener noreferrer">Open in Google Maps</a>;
      })()}>
      <div className="pad">
        <div className="card-b" style={{ marginTop: 0, display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{ flex: 1 }}>{from ? <>From <b>{from.name}</b>{from.kind === 'prev' && <span className="note">{isBack ? ' (last stop)' : ' (stop before)'}</span>}{from.kind === 'hotel' && <span className="note"> (hotel)</span>}</> : <>From <b>where you are</b><span className="note"> ({isIOS() ? 'the maps app' : 'Google Maps'} uses your location)</span></>}</span>
        </div>
        <div className="dir-from" role="group" aria-label="Start from">
          {prev && from?.kind !== 'prev' && <button className="linkbtn" onClick={() => { setFrom({ pos: prev, name: prev.name, kind: 'prev' }); setMsg(''); }}>From {prev.name}</button>}
          {base && !isBack && from?.kind !== 'hotel' && <button className="linkbtn" onClick={() => { setFrom({ pos: base, name: base.name, kind: 'hotel' }); setMsg(''); }}>From the hotel</button>}
          {from && from.kind !== 'here' && live && <button className="linkbtn" onClick={() => { setFrom(null); setMsg(''); }}>From where I am</button>}
          {from?.kind !== 'here' && !live && <button className="linkbtn" onClick={locate}>Use my location</button>}
        </div>
        {msg && <p className="note">{msg}</p>}
        {!from ? null : far ? <p className="note">You are {Math.round(crowKm(from.pos, to))} km away, too far for a city estimate. Google Maps will plan the whole trip.</p> : (
          <div style={{ marginTop: 12 }}>
            {modes.filter((m, i) => i === 0 || m.walk !== modes[0].walk).map((m, i) => (
              <div key={i} className="stop" style={{ gridTemplateColumns: '32px 1fr auto', alignItems: 'center' }}>
                <span className="ic" style={{ background: m.walk ? 'var(--ok)' : 'var(--accent)' }}>{m.walk ? <IWalk /> : <ITrain />}</span>
                <div className="n">{m.walk ? 'Walk' : m.mode === 'road' ? 'Bus, car or ferry' : m.mode === 'shinkansen' ? 'Shinkansen' : m.mode === 'express' ? 'Express train' : 'Train or subway'}<small>{m.km.toFixed(1)} km by street{m.walk ? '' : m.mode === 'train' ? ', includes 8 min station access' : m.mode === 'road' ? ', no train line here' : ', inter-city rail estimate'}</small></div>
                <div style={{ textAlign: 'right' }}><b className="num">{m.min} min</b><div className="note num">{m.yen ? `~¥${m.yen.toLocaleString()}` : 'Free'}</div></div>
              </div>
            ))}
          </div>
        )}
        <p className="note" style={{ marginTop: 10 }}>{isIOS() ? 'Open Apple Maps or Google Maps' : 'Open Google Maps'} for live platforms and departures.</p>
      </div>
    </Sheet>
  );
}
