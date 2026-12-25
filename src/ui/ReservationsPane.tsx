// The Bookings tab: every ticket, table and ride that has to be reserved, built from the stops that carry a booking.
// "To book" comes first, then what is booked. The general "Before you go" checklist sits under it.
import { useState } from 'react';
import { fmtDay } from '../dates';
import { Checklist } from '../features';
import { bookingRows, bookingUrl, cleanName, type BookingRow } from '../plan/reservations';
import { openExtra, openHint, openingOf, openMs, openText, toBookOrder } from '../plan/opens';
import type { ISODate, Reservation, Trip } from '../types';
import { ICheck, IExternal, IPlane } from './icons';

const EMPTY = 'Nothing needs booking yet. In the plan, open a stop’s menu and pick “Needs booking”.';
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
  const nowMs = Date.now();
  const [editing, setEditing] = useState<string | null>(null);
  /** marked as booked just now: the row stays where it is, so it does not vanish from under your thumb */
  const [fresh, setFresh] = useState<ReadonlySet<string>>(() => new Set());
  const inToday = (r: BookingRow) => !!today && r.date === today;
  const now = rows.filter(inToday);
  const rest = rows.filter((r) => !inToday(r));
  const isFresh = (r: BookingRow) => fresh.has(r.place.id) && r.place.reservation!.status === 'booked';
  // a row just marked is sorted as if it were still to book
  const groups = toBookOrder(rest.map((r) => (isFresh(r) ? { ...r, place: { ...r.place, reservation: { ...r.place.reservation!, status: 'todo' as const } } } : r)), nowMs);
  const real = new Map(rest.map((r) => [r.place.id, r]));
  const todo = rest.filter((r) => r.place.reservation!.status === 'todo').length;
  // on the trip, what is behind you goes last
  const done = rest.filter((r) => r.place.reservation!.status === 'booked' && !isFresh(r)).sort((a, b) => (today ? +((a.date ?? '9') < today) - +((b.date ?? '9') < today) : 0));

  const mark = (id: string, r: Reservation, booked: boolean) => {
    onSet(id, { ...r, status: booked ? 'booked' : 'todo' });
    setFresh((x) => { const n = new Set(x); if (booked) n.add(id); else n.delete(id); return n; });
  };
  const row = ({ place: p, date, time }: BookingRow) => {
    const r = p.reservation!;
    const booked = r.status === 'booked';
    const opening = booked ? null : openingOf(r.opens, date);
    const extra = openExtra(r.opens, opening);
    const link = bookingUrl(r.url);
    const name = cleanName(p.name);
    return (
      <div key={p.id} className={`bk resv ${booked ? 'is-booked' : ''}`}>
        <span className={`resv-kind ${r.kind}`}>{r.kind === 'ride' ? <IPlane /> : KIND[r.kind][0]}</span>
        <div>
          <b>{name}</b>
          <div className="d">
            <div>
              <span className="tag">{KIND[r.kind]}</span>{' '}
              {date ? <button type="button" className="linkbtn" onClick={() => onShowDay(date)}>{fmtDay(date)}{time ? <> · <span className="num">{time}</span></> : ''}</button> : 'Not on a day yet'}
            </div>
            {opening && <div className={openMs(opening) <= nowMs ? 'resv-open' : undefined}>{openText(opening, nowMs)}</div>}
            {!booked && extra && <div>{opening ? `${extra[0].toUpperCase()}${extra.slice(1)}` : `Booking opens ${extra}`}</div>}
            {r.note && <div>{r.note}</div>}
            {(r.ref || r.pin) && <div>{r.ref && <>Booking <span className="num">{r.ref}</span></>}{r.ref && r.pin ? ' · ' : ''}{r.pin && <>PIN <span className="num">{r.pin}</span></>}</div>}
            {link && <a className="linkbtn resv-link" href={link} target="_blank" rel="noopener noreferrer">{booked ? 'Booking page' : 'Book online'}<IExternal /></a>}
          </div>
          {booked && fresh.has(p.id) && editing !== p.id && (
            <div className="resv-fresh" role="status">Booked. {!r.ref && <><button type="button" className="linkbtn" onClick={() => setEditing(p.id)} aria-label={`Add the booking number for ${name}`}>Add booking number</button> · </>}
              <button type="button" className="linkbtn" onClick={() => mark(p.id, r, false)} aria-label={`Undo: ${name} is not booked`}>Undo</button></div>
          )}
        </div>
        <div className="resv-acts">
          <button type="button" className={`chip ${booked ? 'active-chip' : ''}`} aria-pressed={booked}
            onClick={() => mark(p.id, r, !booked)}
            aria-label={booked ? `${name} is booked. Mark it not booked` : `Mark ${name} as booked`}>
            {booked ? <><ICheck />Booked</> : 'Mark booked'}
          </button>
          {editing !== p.id && <button type="button" className="linkbtn" onClick={() => setEditing(p.id)} aria-label={`Details for ${name}`}>Details</button>}
        </div>
        {editing === p.id && <ResvForm r={r} date={date} onSave={(x) => { onSet(p.id, x); setEditing(null); }} onRemove={() => { onSet(p.id, null); setEditing(null); }} onCancel={() => setEditing(null)} />}
      </div>
    );
  };
  const group = (title: string, list: { place: { id: string } }[]) => list.length > 0 && <><h3 className="resv-sub">{title}</h3>{list.map((x) => row(real.get(x.place.id)!))}</>;
  const shown = groups.open.length + groups.any.length + groups.later.length;

  return (
    <div className="pane" role="tabpanel" id="panel-bookings" aria-label="Bookings" key="bookings">
      <div className="pad">
        {now.length > 0 && <><h2 className="resv-h">Today</h2>{now.map(row)}</>}
        <h2 className="resv-h">To book<span className="note">{todo ? `${todo} left` : ''}</span></h2>
        {shown ? <>
          {group('Open now', groups.open)}
          {/* headings only help when there is more than one group */}
          {groups.open.length || groups.later.length ? group('No opening date given', groups.any) : groups.any.map((x) => row(real.get(x.place.id)!))}
          {group('Opens later', groups.later)}
        </> : <div className="empty">{rows.length ? (now.some((r) => r.place.reservation!.status === 'todo') ? 'Nothing else to book.' : 'All booked.') : EMPTY}</div>}
        {done.length > 0 && <>
          <h2 className="resv-h">Booked<span className="note">{done.length}</span></h2>
          {done.map(row)}
        </>}
        {Checklist && <Checklist key={`todos-${resets}`} />}
      </div>
    </div>
  );
}

function ResvForm({ r, date, onSave, onRemove, onCancel }: { r: Reservation; date: ISODate | null; onSave: (r: Reservation) => void; onRemove: () => void; onCancel: () => void }) {
  const [f, setF] = useState(r);
  const field = (k: 'ref' | 'pin' | 'opens' | 'note' | 'url', label: string, max: number, placeholder: string) => (
    <label className="fr"><span>{label}</span>
      <input value={f[k] ?? ''} maxLength={max} placeholder={placeholder} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
    </label>
  );
  const clean = (x: Reservation): Reservation => {
    const out: Reservation = { kind: x.kind, status: x.status };
    for (const k of ['ref', 'pin', 'opens', 'note'] as const) { const v = x[k]?.trim(); if (v) out[k] = v; }
    const link = bookingUrl(x.url); if (link) out.url = link;
    return out;
  };
  // say how the words were read, so a date the list cannot use shows before it is saved
  const opening = openingOf(f.opens, date);
  const badLink = !!f.url?.trim() && !bookingUrl(f.url);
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
      {f.opens?.trim() && <p className="note resv-hint">{openHint(opening, Date.now())}</p>}
      {field('url', 'Link', 400, 'The page to book it on')}
      {badLink && <p className="note resv-hint amount-problem" role="alert">That does not look like a web address.</p>}
      {field('note', 'Note', 200, 'e.g. 4 people, ask about wetsuits')}
      <div className="samples">
        <button type="button" className="btn" style={{ fontSize: 'var(--text-3)', padding: '8px 14px' }} disabled={badLink} onClick={() => onSave(clean(f))}>Save</button>
        <button type="button" className="ghost" onClick={onCancel}>Cancel</button>
        <button type="button" className="linkbtn" onClick={onRemove}>Doesn’t need booking</button>
      </div>
    </div>
  );
}
