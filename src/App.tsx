// Core slice: dates + booking import + the day list. The map and planner arrive in the build stage.
import { useState } from 'react';
import { useTrip } from './store';
import type { Booking, Trip } from './types';
import { tripDays, fmtDay } from './dates';
import { ImportSheet } from './ui/ImportSheet';
import { bookingRange, localEvents } from './import/toBookings';
import { IBed, IPlane } from './ui/icons';
import { MapView } from './ui/MapView';

const seed = (): Trip => ({
  version: 1, name: 'Tokyo', start: '2026-12-07', end: '2026-12-09', travellers: 2, places: [], days: {}, wishlist: [], unplaced: [], bookings: [],
  base: { name: 'Tokyo Station area', lat: 35.6812, lng: 139.7671 }, weight: 1, planned: false,
});

export function App() {
  const { trip, update } = useTrip(seed);
  const [importing, setImporting] = useState(false);
  const [banner, setBanner] = useState('');
  const days = tripDays(trip.start, trip.end);

  function add(bs: Booking[]) {
    setImporting(false);
    update((t) => {
      const dupe = (b: Booking) => !!b.ref && t.bookings.some((x) => x.kind === b.kind && x.ref === b.ref);
      const fresh = bs.filter((b) => !dupe(b));
      const msgs: string[] = [];
      if (fresh.length < bs.length) msgs.push(`Skipped ${bs.length - fresh.length} booking${bs.length - fresh.length > 1 ? 's' : ''} already in this trip.`);
      const bookings = [...t.bookings, ...fresh];
      const r = bookingRange(bookings);
      let { start, end } = t;
      if (r && r[1] > end) { end = r[1]; msgs.push(`Trip now ends ${fmtDay(end)} to fit your booking.`); }
      if (r && r[0] < start) { start = r[0]; msgs.push(`Trip now starts ${fmtDay(start)}.`); }
      setBanner(msgs.join(' '));
      return { ...t, bookings, start, end };
    });
  }

  return (
    <div className="app">
      <aside className="side">
        <div className="head">
          <div className="eyebrow">Trip · {trip.travellers} travellers</div>
          <h1>{trip.name}</h1>
          <div className="dates">
            <label>Start<input type="date" value={trip.start} onChange={(e) => update((t) => ({ ...t, start: e.target.value }))} /></label>
            <label>End<input type="date" value={trip.end} onChange={(e) => update((t) => ({ ...t, end: e.target.value }))} /></label>
            <div className="nights"><b>{days.length} days</b>, {Math.max(0, days.length - 1)} nights</div>
          </div>
          {banner && <div className="banner"><span>{banner}</span><button className="xbtn" onClick={() => setBanner('')} aria-label="Dismiss">×</button></div>}
        </div>
        <div className="pane"><div className="pad">
          <button className="btn wide" onClick={() => setImporting(true)}>Import a booking</button>
          {days.map((d, i) => {
            const ev = trip.bookings.flatMap((b) => localEvents(b).filter((e) => e.date === d).map((e) => ({ b, e }))).sort((a, z) => a.e.time.localeCompare(z.e.time));
            return (
              <div key={d} className="day" style={{ padding: '12px 0 4px' }}>
                <h3>Day {i + 1} · {fmtDay(d)}</h3>
                {ev.length ? ev.map(({ b, e }, k) => (
                  <div key={k} className="stop bkg fresh"><div className="t">{e.time}</div>
                    <div className="n"><b>{label(e.type)}</b><small>{e.where}{b.ref ? ` · ref ${b.ref}` : ''}</small></div>
                    <span className="ic" style={{ background: b.kind === 'flight' ? 'var(--blue)' : 'var(--green)', width: 26, height: 26 }}>{b.kind === 'flight' ? <IPlane /> : <IBed />}</span>
                  </div>
                )) : <div className="empty">Nothing booked</div>}
              </div>
            );
          })}
          {(() => {
            const out = trip.bookings.flatMap((b) => localEvents(b).filter((e) => !days.includes(e.date)).map((e) => ({ b, e })));
            return out.length ? (
              <div className="day" style={{ padding: '12px 0 4px' }}>
                <h3>Outside your dates</h3>
                {out.map(({ b, e }, k) => (
                  <div key={k} className="stop bkg"><div className="t">{e.time}</div>
                    <div className="n"><b>{label(e.type)}</b><small>{e.where}</small><div className="tags"><span className="tag warn">{fmtDay(e.date)}</span></div></div>
                    <span className="ic" style={{ background: b.kind === 'flight' ? 'var(--blue)' : 'var(--green)', width: 26, height: 26 }}>{b.kind === 'flight' ? <IPlane /> : <IBed />}</span>
                  </div>
                ))}
              </div>
            ) : null;
          })()}
        </div></div>
      </aside>
      <main className="mapwrap">
        <MapView
          fitKey={trip.bookings.length + ''}
          pins={[
            { id: 'base', pos: trip.base, color: 'var(--ink)', text: 'H', label: trip.base.name, kind: 'base' },
            ...trip.bookings.flatMap((b) => localEvents(b).filter((e) => e.pos).map((e, i) => ({ id: `${b.id}-${i}`, pos: e.pos!, color: 'var(--blue)', text: '✈', label: e.where }))),
          ]}
          lines={[]}
        />
      </main>
      {importing && <ImportSheet onClose={() => setImporting(false)} onAdd={add} />}
    </div>
  );
}

const label = (t: string) => ({ arrive: 'Land', depart: 'Fly out', checkin: 'Check in', checkout: 'Check out' }[t] ?? t);
