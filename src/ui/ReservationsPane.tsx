// The Bookings tab: every ticket, table and ride that has to be reserved, built from the stops that carry a booking.
// "To book" comes first, then what is booked. The general "Before you go" checklist sits under it.
import { useState } from 'react';
import { fmtDay } from '../dates';
import { Checklist } from '../features';
import { bookingRows, cleanName, type BookingRow } from '../plan/reservations';
import type { ISODate, Reservation, Trip } from '../types';
import { ICheck, IPlane } from './icons';

const KIND: Record<Reservation['kind'], string> = { ticket: 'Ticket', meal: 'Meal', ride: 'Ride' };

interface Props {
  trip: Trip;
  resets: number;
  /** during the trip: what is booked for today comes first */
  today?: ISODate;
  /** set or clear a stop's booking */
  onSet: (id: string, r: Reservation | null) => void;
  /** open the plan at this day */
  onShowDay: (d: ISODate) => void;
}

export function ReservationsPane({ trip, resets, today, onSet, onShowDay }: Props) {
  const rows = bookingRows(trip);
  const now = today ? rows.filter((r) => r.date === today) : [];
  const rest = rows.filter((r) => !now.includes(r));
  const todo = rest.filter((r) => r.place.reservation!.status === 'todo');
  // on the trip, what is behind you goes last
  const done = rest.filter((r) => r.place.reservation!.status === 'booked').sort((a, b) => (today ? +((a.date ?? '9') < today) - +((b.date ?? '9') < today) : 0));
  const [editing, setEditing] = useState<string | null>(null);

  const row = ({ place: p, date, time }: BookingRow) => {
    const r = p.reservation!;
    const booked = r.status === 'booked';
    return (
      <div key={p.id} className={`bk resv ${booked ? 'is-booked' : ''}`}>
        <span className={`resv-kind ${r.kind}`}>{r.kind === 'ride' ? <IPlane /> : KIND[r.kind][0]}</span>
        <div>
          <b>{cleanName(p.name)}</b>
          <div className="d">
            <div>
              <span className="tag">{KIND[r.kind]}</span>{' '}
              {date ? <button type="button" className="linkbtn" onClick={() => onShowDay(date)}>{fmtDay(date)}{time ? <> · <span className="num">{time}</span></> : ''}</button> : 'Not on a day yet'}
            </div>
            {!booked && r.opens && <div>Booking opens {r.opens}</div>}
            {r.note && <div>{r.note}</div>}
            {(r.ref || r.pin) && <div>{r.ref && <>Booking <span className="num">{r.ref}</span></>}{r.ref && r.pin ? ' · ' : ''}{r.pin && <>PIN <span className="num">{r.pin}</span></>}</div>}
          </div>
          {editing === p.id && <ResvForm r={r} onSave={(x) => { onSet(p.id, x); setEditing(null); }} onRemove={() => { onSet(p.id, null); setEditing(null); }} onCancel={() => setEditing(null)} />}
        </div>
        <div className="resv-acts">
          <button type="button" className={`chip ${booked ? 'active-chip' : ''}`} aria-pressed={booked}
            onClick={() => onSet(p.id, { ...r, status: booked ? 'todo' : 'booked' })}
            aria-label={booked ? `${cleanName(p.name)} is booked. Mark it not booked` : `Mark ${cleanName(p.name)} as booked`}>
            {booked ? <><ICheck />Booked</> : 'Mark booked'}
          </button>
          {editing !== p.id && <button type="button" className="linkbtn" onClick={() => setEditing(p.id)} aria-label={`Details for ${cleanName(p.name)}`}>Details</button>}
        </div>
      </div>
    );
  };

  return (
    <div className="pane" role="tabpanel" id="panel-bookings" aria-label="Bookings" key="bookings">
      <div className="pad">
        {now.length > 0 && <><h2 className="resv-h">Today</h2>{now.map(row)}</>}
        <h2 className="resv-h">To book<span className="note">{todo.length ? `${todo.length} left` : ''}</span></h2>
        {todo.length ? todo.map(row) : <div className="empty">{rows.length ? (now.some((r) => r.place.reservation!.status === 'todo') ? 'Nothing else to book.' : 'All booked.') : 'Nothing needs booking yet. In the plan, open a stop’s menu and pick “Needs booking”.'}</div>}
        {done.length > 0 && <>
          <h2 className="resv-h">Booked<span className="note">{done.length}</span></h2>
          {done.map(row)}
        </>}
        {Checklist && <Checklist key={`todos-${resets}`} />}
      </div>
    </div>
  );
}

function ResvForm({ r, onSave, onRemove, onCancel }: { r: Reservation; onSave: (r: Reservation) => void; onRemove: () => void; onCancel: () => void }) {
  const [f, setF] = useState(r);
  const field = (k: 'ref' | 'pin' | 'opens' | 'note', label: string, max: number, placeholder: string) => (
    <label className="fr"><span>{label}</span>
      <input value={f[k] ?? ''} maxLength={max} placeholder={placeholder} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
    </label>
  );
  const clean = (x: Reservation): Reservation => {
    const out: Reservation = { kind: x.kind, status: x.status };
    for (const k of ['ref', 'pin', 'opens', 'note'] as const) { const v = x[k]?.trim(); if (v) out[k] = v; }
    return out;
  };
  return (
    <div className="form-pane resv-form">
      <label className="fr"><span>Kind</span>
        <select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as Reservation['kind'] })}>
          <option value="ticket">Ticket</option><option value="meal">Meal</option><option value="ride">Ride</option>
        </select>
      </label>
      {field('ref', 'Booking no.', 80, 'Confirmation number')}
      {field('pin', 'PIN', 20, 'If the site gives one')}
      {field('opens', 'Opens', 80, 'e.g. 10 Feb, 10:00 JST')}
      {field('note', 'Note', 200, 'e.g. 4 people, ask about wetsuits')}
      <div className="samples">
        <button type="button" className="btn" style={{ fontSize: 'var(--text-3)', padding: '8px 14px' }} onClick={() => onSave(clean(f))}>Save</button>
        <button type="button" className="ghost" onClick={onCancel}>Cancel</button>
        <button type="button" className="linkbtn" onClick={onRemove}>Doesn’t need booking</button>
      </div>
    </div>
  );
}
