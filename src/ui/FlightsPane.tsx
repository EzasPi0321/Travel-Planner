import { cityTitle, codesNamed, fmtPrice, legRows } from './flightFormat';
import { useRef, useState } from 'react';
import type { Booking, Trip } from '../types';
import { fmtDay } from '../dates';
import { bookingTitle, toBooking } from '../import/toBookings';
import { AIRPORTS } from '../import/parse';
import { IPlane, IPlus, ITrash } from './icons';
import { useShake } from './motion';
import { windowEvents } from '../plan/schedule';

/** A flight entered by hand, checked before it is added. Pure, so the rules are tested without a screen. */
export interface FlightForm { flightNo: string; from: string; to: string; departDate: string; departTime: string; arriveDate: string; arriveTime: string; ref: string }
export const emptyFlight = (date: string): FlightForm => ({ flightNo: '', from: '', to: '', departDate: date, departTime: '', arriveDate: date, arriveTime: '', ref: '' });

const DATE = /^\d{4}-\d{2}-\d{2}$/, TIME = /^([01]\d|2[0-3]):[0-5]\d$/, CODE = /^[A-Z]{3}$/;

/** What is wrong with a hand-entered flight, in words; empty when it can be added. */
export function flightProblem(f: FlightForm): string {
  if (!f.flightNo.trim()) return 'Add the flight number, like QF25.';
  if (!CODE.test(f.from) || !CODE.test(f.to)) return 'Use three-letter airport codes, like SYD and HND.';
  if (f.from === f.to) return 'The flight has to land somewhere else.';
  if (!DATE.test(f.departDate) || !TIME.test(f.departTime) || !DATE.test(f.arriveDate) || !TIME.test(f.arriveTime)) return 'Add the date and time it leaves and lands.';
  // local times differ across time zones, so a landing on an earlier date than the departure is the only sure mistake
  if (f.arriveDate < f.departDate) return 'It cannot land on an earlier date than it leaves.';
  return '';
}

/** The booking for a hand-entered flight: the same shape as one read from a confirmation email. */
export function flightFromForm(f: FlightForm): Booking {
  const sure = <T,>(value: T) => ({ value, sure: true });
  return toBooking({
    kind: 'flight', ref: f.ref.trim() ? sure(f.ref.trim().toUpperCase()) : null, price: null,
    legs: [{ flightNo: sure(f.flightNo.trim().toUpperCase().replace(/\s+/g, '')), from: sure(f.from), to: sure(f.to),
      depart: sure({ date: f.departDate, time: f.departTime }), arrive: sure({ date: f.arriveDate, time: f.arriveTime }) }],
  });
}

/** When a flight leaves: its first departure, for sorting. */
const leaves = (b: Booking) => b.events.filter((e) => e.type === 'depart').map((e) => `${e.date} ${e.time}`).sort()[0] ?? '';

/** When each person lands in and leaves the country, from the flights they are on. Pure, for the side-by-side list. */
export function arrivals(bookings: Booking[], ids: string[]): { id: string; lands?: { date: string; time: string }; leaves?: { date: string; time: string } }[] {
  return ids.map((id) => {
    // a flight inside Japan (Haneda → Naha) is neither landing in the country nor leaving it
    const evs = bookings.filter((b) => b.kind === 'flight' && (!b.who || b.who.includes(id))).flatMap(windowEvents);
    const key = (e: { date: string; time: string }) => `${e.date} ${e.time}`;
    const lands = evs.filter((e) => e.type === 'arrive').sort((x, y) => key(x).localeCompare(key(y)))[0];
    const leaves = evs.filter((e) => e.type === 'depart' && (!lands || key(e) > key(lands))).sort((x, y) => key(y).localeCompare(key(x)))[0];
    return { id, lands: lands && { date: lands.date, time: lands.time }, leaves: leaves && { date: leaves.date, time: leaves.time } };
  });
}

interface Props {
  trip: Trip;
  /** group members, when in a group: each flight then says who is on it */
  members?: { id: string; name: string; color: string }[];
  meId?: string;
  onSetWho?: (bookingId: string, who: string[] | undefined) => void;
  onAddBookings: (bs: Booking[]) => void;
  onRemoveBooking: (b: Booking) => void;
  onOpenImport: () => void;
}

/** The Flights tab: every flight in the trip in order, and a short form to add one by hand. */
export function FlightsPane({ trip, members = [], meId, onSetWho, onAddBookings, onRemoveBooking, onOpenImport }: Props) {
  const grouped = members.length > 1 && !!onSetWho;
  const [justMe, setJustMe] = useState(false);
  const all = trip.bookings.filter((b) => b.kind === 'flight').sort((a, b) => leaves(a).localeCompare(leaves(b)));
  const flights = grouped && justMe && meId ? all.filter((b) => !b.who || b.who.includes(meId)) : all;
  const onIt = (b: Booking, id: string) => !b.who || b.who.includes(id);
  const toggle = (b: Booking, id: string) => {
    const cur = b.who ?? members.map((m) => m.id);
    const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
    if (!next.length) return; // a flight has at least one person on it
    // always the names, never "everyone": a friend who joins later is not put on a flight they did not book
    onSetWho!(b.id, members.map((m) => m.id).filter((x) => next.includes(x)));
  };
  const [adding, setAdding] = useState(false);
  const [f, setF] = useState<FlightForm>(() => emptyFlight(trip.start));
  const [tried, setTried] = useState(false);
  const [shaking, triggerShake] = useShake();
  const flightNoRef = useRef<HTMLInputElement>(null);
  const fromRef = useRef<HTMLInputElement>(null);
  const toRef = useRef<HTMLInputElement>(null);
  const depTimeRef = useRef<HTMLInputElement>(null);
  const arrTimeRef = useRef<HTMLInputElement>(null);
  const problem = flightProblem(f);
  const code = (v: string) => v.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3);
  const known = (c: string) => (CODE.test(c) ? AIRPORTS[c]?.name : undefined);

  return (
    <div className="pad">
      <div style={{ display: 'flex', gap: 8 }}>
        <button className={adding ? 'ghost' : 'btn'} data-wide="true" style={{ flex: 1 }} onClick={() => { setAdding(!adding); setTried(false); }}>{adding ? 'Cancel' : <><IPlus />Add a flight</>}</button>
        <button className="ghost" onClick={onOpenImport}>Paste confirmation</button>
      </div>

      {adding && (
        <div className={`form-pane ${shaking ? 'shake' : ''}`} style={{ marginTop: 12 }}>
          <label className="fr"><span>Flight</span><input ref={flightNoRef} value={f.flightNo} maxLength={10} placeholder="QF25" autoFocus onChange={(e) => setF({ ...f, flightNo: e.target.value })} /></label>
          <div className="fr"><span>From → to</span><div className="two">
            <input ref={fromRef} aria-label="From airport code" value={f.from} placeholder="SYD" onChange={(e) => setF({ ...f, from: code(e.target.value) })} />
            <input ref={toRef} aria-label="To airport code" value={f.to} placeholder="HND" onChange={(e) => setF({ ...f, to: code(e.target.value) })} />
          </div></div>
          {(known(f.from) || known(f.to)) && <p className="note" style={{ margin: '0 0 6px 104px' }}>{known(f.from) ?? f.from} → {known(f.to) ?? f.to}</p>}
          <div className="fr"><span>Leaves</span><div className="two when">
            <input type="date" aria-label="Departure date" value={f.departDate} onChange={(e) => setF({ ...f, departDate: e.target.value, arriveDate: f.arriveDate < e.target.value ? e.target.value : f.arriveDate })} />
            <input ref={depTimeRef} type="time" aria-label="Departure time" value={f.departTime} onChange={(e) => setF({ ...f, departTime: e.target.value })} />
          </div></div>
          <div className="fr"><span>Lands</span><div className="two when">
            <input type="date" aria-label="Arrival date" value={f.arriveDate} onChange={(e) => setF({ ...f, arriveDate: e.target.value })} />
            <input ref={arrTimeRef} type="time" aria-label="Arrival time" value={f.arriveTime} onChange={(e) => setF({ ...f, arriveTime: e.target.value })} />
          </div></div>
          <label className="fr"><span>Booking ref</span><input value={f.ref} maxLength={20} placeholder="Optional" onChange={(e) => setF({ ...f, ref: e.target.value })} /></label>
          {tried && problem && <p className="note" role="status" style={{ color: 'var(--err)' }}>{problem}</p>}
          <button className="btn wide" data-wide="true" style={{ marginTop: 8 }} onClick={() => {
            setTried(true);
            if (problem) {
              triggerShake();
              if (!f.flightNo.trim()) flightNoRef.current?.focus();
              else if (!CODE.test(f.from)) fromRef.current?.focus();
              else if (!CODE.test(f.to) || f.from === f.to) toRef.current?.focus();
              else if (!TIME.test(f.departTime)) depTimeRef.current?.focus();
              else arrTimeRef.current?.focus();
              return;
            }
            onAddBookings([flightFromForm(f)]);
            setF(emptyFlight(f.arriveDate)); setTried(false); setAdding(false);
          }}>Add flight</button>
        </div>
      )}

      {grouped && all.some((b) => b.who) && (
        <>
          <h2>Who lands and leaves when</h2>
          {arrivals(all, members.map((m) => m.id)).map((r) => { const m = members.find((x) => x.id === r.id)!; return (
            <div key={r.id} className="arrival-row">
              <span className="dot" style={{ background: m.color }} /><b>{m.name}</b>
              <span className="note">{r.lands ? `lands ${fmtDay(r.lands.date)} ${r.lands.time}` : 'no landing entered'} · {r.leaves ? `leaves ${fmtDay(r.leaves.date)} ${r.leaves.time}` : 'no departure entered'}</span>
            </div>
          ); })}
          <p className="note">Shared days are planned from when everyone is in until the first person has to fly. Someone not there yet, or gone, is left out of that day's plan, and the day says so.</p>
        </>
      )}
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 }}>
        <h2>{grouped && justMe ? 'Your flights' : 'Flights'}</h2>
        {grouped && meId && <button type="button" className="linkbtn" onClick={() => setJustMe(!justMe)}>{justMe ? 'Show everyone' : 'Just mine'}</button>}
      </div>
      {flights.length ? flights.map((b) => (
        <div key={b.id} className="bk">
          <span className="ic" style={{ background: 'var(--accent)' }}><IPlane /></span>
          <div>
            {/* cities first, then how many flights and what it cost: the reference and flight numbers are details, below */}
            <b>{cityTitle(bookingTitle(b))}</b>
            <div className="note" style={{ margin: 0 }}>{(() => { const n = legRows(b.events).length; return `${n} ${n === 1 ? 'flight' : 'flights'}`; })()}{b.price ? <> · total <span className="num">{fmtPrice(b.price)}</span></> : ''}</div>
            {grouped && (
              <div className="samples" style={{ margin: '6px 0 2px' }} role="group" aria-label={`Who is on ${bookingTitle(b)}`}>
                {members.map((m) => { const on = onIt(b, m.id); return (
                  <button key={m.id} type="button" className="chip" aria-pressed={on} onClick={() => toggle(b, m.id)}
                    style={on ? { background: m.color, color: '#fff', borderColor: m.color } : undefined}>{m.name}</button>
                ); })}
              </div>
            )}
            {(() => {
              // one short row per flight, aligned like a timetable: date, then where and when it leaves and lands, then the flight number
              const rows = legRows(b.events);
              const named = codesNamed(rows);
              return (
                <div className="flight-legs">
                  <div className="legs" role="list" aria-label={`Flights on ${cityTitle(bookingTitle(b))}`}>
                    {rows.map((r, i) => (
                      <div key={i} className="leg" role="listitem">
                        <span className="num leg-day">{r.day.replace(/^\w+,\s*/, '')}</span>
                        <span className="num">{r.from} {r.leaves ?? ''} → {r.to} {r.lands ?? ''}{r.nextDay && <sup title="the next day"> +1</sup>}</span>
                        <span className="leg-no">{r.no ?? ''}</span>
                      </div>
                    ))}
                  </div>
                  <div className="note leg-foot">
                    {/* a narrow card has no room for the flight-number column: the numbers move down here */}
                    {rows.some((r) => r.no) && <span className="leg-nos">Flights {rows.map((r) => r.no).filter(Boolean).join(', ')}. </span>}
                    {named}{named && b.ref ? ' · ' : ''}{b.ref && <>Booking ref <span className="num">{b.ref}</span></>}
                  </div>
                </div>
              );
            })()}
          </div>
          <button className="icon-btn" aria-label={`Remove ${bookingTitle(b)}`} onClick={() => onRemoveBooking(b)}><ITrash /></button>
        </div>
      )) : <div className="empty">{all.length ? 'None of these flights are yours.' : 'No flights yet'}</div>}
    </div>
  );
}

const FLIGHT_IN = /^([A-Z0-9]{2}\s?\d{1,4})\s+(?:from|lands at|to|departs|leaves)\s+/i;

/** "Sat, 3 Apr 10:40 Kansai → 13:05 Haneda": each take-off with the landing that follows it on one line. */
export function legLines(events: { type: string; date: string; time?: string; where: string }[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < events.length; i++) {
    const e = events[i];
    const next = events[i + 1];
    if (e.type === 'depart' && next && next.type !== 'depart') {
      const sameDay = next.date === e.date;
      // "CZ302 from Sydney (SYD)" and "CZ302 lands at CAN": the flight number once, then just the places
      const no = FLIGHT_IN.exec(e.where)?.[1] ?? FLIGHT_IN.exec(next.where)?.[1];
      const place = (w: string) => w.replace(FLIGHT_IN, '').trim() || w;
      out.push(`${no ? `${no} · ` : ''}${fmtDay(e.date)} ${e.time ?? ''} ${place(e.where)} → ${sameDay ? '' : `${fmtDay(next.date)} `}${next.time ?? ''} ${place(next.where)}`.replace(/\s+/g, ' ').trim());
      i++;
    } else out.push(`${e.type === 'depart' ? 'Leaves' : 'Lands'} ${fmtDay(e.date)} ${e.time ?? ''} · ${e.where}`.replace(/\s+/g, ' ').trim());
  }
  return out;
}
