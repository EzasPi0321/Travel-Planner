// Find anything in the trip by name: a stop, a hotel or a flight. A 25-day plan is some 45 phone screens long, so
// scrolling for "the ramen place" is not an answer.
import { useMemo, useState } from 'react';
import { findInTrip, type Found } from '../plan/find';
import type { ISODate, Trip } from '../types';
import type { DaySim } from '../plan/schedule';
import { IBed, IPlane, IPlus, ISearch } from './icons';
import { Sheet } from './Sheet';

export function FindSheet({ open = true, trip, sims, today, onStop, onDay, onAdd, onClose }: {
  open?: boolean; trip: Trip; sims: DaySim[];
  /** during the trip: what is still ahead comes first */
  today?: ISODate;
  onStop: (id: string) => void; onDay: (d: ISODate) => void; onAdd: () => void; onClose: () => void;
}) {
  const [q, setQ] = useState('');
  const hits = useMemo(() => findInTrip(trip, sims, q, today), [trip, sims, q, today]);
  const go = (h: Found) => (h.kind === 'stop' ? onStop(h.id) : onDay(h.date!));
  return (
    <Sheet open={open} title="Find in this trip" onClose={onClose}
      foot={<button type="button" className="ghost" onClick={onAdd}><IPlus />Add a new place</button>}>
      <div className="pad">
        <div className="input-box">
          <ISearch />
          <input value={q} autoFocus enterKeyHint="search" autoComplete="off" autoCorrect="off" aria-label="Find a stop, hotel or flight" placeholder="Stop, hotel, city or booking number"
            onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => {
              // the same key press would land on the Find button, which takes focus back as this closes, and open it again
              if (e.key === 'Enter' && !e.nativeEvent.isComposing && hits[0]) { e.preventDefault(); go(hits[0]); }
            }} />
        </div>
        <p className="note" role="status">{!q.trim() ? `${trip.places.length} places in this trip.` : hits.length ? `${hits.length} found` : `Nothing in this trip matches “${q.trim()}”.`}</p>
        <ul className="find-list">
          {hits.slice(0, 40).map((h) => (
            <li key={`${h.kind}-${h.id}-${h.date ?? ''}`}>
              <button type="button" className="find-row" onClick={() => go(h)}>
                {h.kind === 'hotel' ? <IBed /> : h.kind === 'flight' ? <IPlane /> : null}
                <span><b>{h.name}</b><small className="num">{h.when}</small></span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </Sheet>
  );
}
