import { useMemo, useState } from 'react';
import { fmtDay } from '../dates';
import { localHotelSuggestions, type HotelSuggestion } from '../import/hotelSearch';
import { AI_MODEL } from '../import/model';
import type { Trip } from '../types';
import { IExternal, IPlus, Spinner } from './icons';
import { Expander, useDelayedBusy } from './motion';

interface Props {
  trip: Trip;
  apiKey: string;
  open: boolean;
  onToggle: () => void;
  onLinkKey: () => void;
  onAddBookedHotel: (s: HotelSuggestion) => void;
}

export function HotelFinderDrawer({ trip, apiKey, open, onToggle, onLinkKey, onAddBookedHotel }: Props) {
  const [aiHotels, setAiHotels] = useState<HotelSuggestion[] | null>(null);
  const [aiHotelBusy, setAiHotelBusy] = useState(false);
  const [aiHotelErr, setAiHotelErr] = useState('');
  const showAiHotelSpin = useDelayedBusy(aiHotelBusy);

  const hotelAdvice = useMemo(() => aiHotels ?? localHotelSuggestions(trip), [aiHotels, trip]);

  const askClaudeHotels = async () => {
    if (!apiKey) { onLinkKey(); return; }
    setAiHotelBusy(true); setAiHotelErr('');
    try {
      const { aiHotelSuggestions } = await import('../import/hotelAdvisor');
      const res = await aiHotelSuggestions(apiKey, trip);
      setAiHotels(res);
    } catch (e) {
      setAiHotelErr((e as Error).message);
    } finally {
      setAiHotelBusy(false);
    }
  };

  return (
    <>
      <div className="hotel-bar">
        <span>No hotel booked yet</span>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <button className="linkbtn" aria-expanded={open} onClick={onToggle}>
            {open ? 'Hide stays' : 'Find stays for your stops'}
          </button>
        </div>
      </div>
      <Expander open={open}>
        <div className="hotel-drawer" aria-label="Hotel suggestions">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 6 }}>
            <span className="note">{aiHotels ? `Claude suggestions (${AI_MODEL})` : 'Best areas for your stops'}</span>
            {/* no key: no button (a friend cannot add one; the owner finds keys in Settings) */}
            {apiKey && <button className="chip" disabled={aiHotelBusy} onClick={askClaudeHotels}>
              {showAiHotelSpin && <Spinner />}
              {showAiHotelSpin ? 'Asking Claude…' : 'Ask Claude'}
            </button>}
          </div>
          {aiHotelErr && <p className="note" style={{ color: 'var(--err)' }}>{aiHotelErr}</p>}
          {!hotelAdvice.length && <p className="note" style={{ margin: '4px 0 0' }}>Put a few stops on your days first. Then this suggests an area to stay near each city's stops, with Booking.com and Trip.com links.</p>}
          {hotelAdvice.map((s, idx) => (
            <div key={idx} className="stop" style={{ gridTemplateColumns: '1fr', gap: 4 }}>
              <div className="n"><b>{s.hotelIdea}</b> <small>{s.city} · {fmtDay(s.checkIn)} – {fmtDay(s.checkOut)}</small></div>
              <div className="note">{s.why}</div>
              <div className="samples" style={{ marginTop: 4 }}>
                <button className="chip active-chip" onClick={() => onAddBookedHotel(s)}><IPlus />Add booked</button>
                <a className="chip ext" style={{ textDecoration: 'none' }} href={s.bookingUrl} target="_blank" rel="noopener noreferrer">Booking.com<IExternal /></a>
                <a className="chip ext" style={{ textDecoration: 'none' }} href={s.tripUrl} target="_blank" rel="noopener noreferrer">Trip.com<IExternal /></a>
              </div>
            </div>
          ))}
        </div>
      </Expander>
    </>
  );
}
