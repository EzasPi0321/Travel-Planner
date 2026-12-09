// How long to spend at a stop, picked on a touch screen from the stop's ⋮ menu.
import type { Place } from '../types';
import { dur } from '../dates';
import { durChoices } from './DayBlock';
import { Sheet } from './Sheet';

export function LengthSheet({ place, open, onPick, onClose }: { place: Place; open: boolean; onPick: (min: number) => void; onClose: () => void }) {
  return (
    <Sheet title={`Time at ${place.name}`} open={open} onClose={onClose}>
      <div className="pad length-grid" role="radiogroup" aria-label={`Time at ${place.name}`}>
        {durChoices(place.dur).map((m) => (
          <button key={m} type="button" role="radio" aria-checked={m === place.dur} className={`chip num ${m === place.dur ? 'active-chip' : ''}`} onClick={() => onPick(m)}>
            {dur(m)}
          </button>
        ))}
      </div>
    </Sheet>
  );
}
