// What the marks on the map mean. Open on a wide screen, one small button on a phone, where the map is short.
import { useState } from 'react';

export function MapKey({ cities, flights }: { /** the all-days map: each city's colour; empty when one day is shown */ cities: { name: string; color: string }[]; flights: boolean }) {
  const [open, setOpen] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.('(min-width: 1100px)').matches);
  return (
    <div className="map-key">
      {open && (
        <ul id="map-key" aria-label="Map key">
          {cities.map((c) => <li key={c.name}><i className="k-dot" style={{ background: c.color }} />{c.name}</li>)}
          <li><i className="k-hotel" />Hotel</li>
          <li><i className="k-walk" />Walk</li>
          <li><i className="k-ride" />Ride</li>
          {flights && <li><i className="k-flight" />Flight</li>}
        </ul>
      )}
      <button type="button" aria-expanded={open} aria-controls="map-key" onClick={() => setOpen((o) => !o)}>{open ? 'Hide key' : 'Key'}</button>
    </div>
  );
}
