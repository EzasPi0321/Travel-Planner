import { cityTitle, codeOf, codesNamed, FLIGHT_IN, fmtPrice, legRows } from './flightFormat';
import { TimeBox } from './TimeField';
import { memberColor } from '../collab/changes';
import { useEffect, useRef, useState } from 'react';
import type { Booking, BookingEvent, Trip } from '../types';
import { fmtDay } from '../dates';
import { bookingTitle, toBooking } from '../import/toBookings';
import { AIRPORTS } from '../import/parse';
import { IPen, IPlane, IPlus, ITrash } from './icons';
import { useShake } from './motion';
import { windowEvents } from '../plan/schedule';
import { airportText } from '../plan/onTheDay';

/** A flight entered by hand, checked before it is added. Pure, so the rules are tested without a screen. */
export interface FlightForm { flightNo: string; from: string; to: string; departDate: string; departTime: string; arriveDate: string; arriveTime: string; ref: string; /** where it leaves from, as on the ticket: "1", "T3" */ terminal?: string }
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
  return withTerminal(f, toBooking({
    kind: 'flight', ref: f.ref.trim() ? sure(f.ref.trim().toUpperCase()) : null, price: null,
    legs: [{ flightNo: sure(f.flightNo.trim().toUpperCase().replace(/\s+/g, '')), from: sure(f.from), to: sure(f.to),
      depart: sure({ date: f.departDate, time: f.departTime }), arrive: sure({ date: f.arriveDate, time: f.arriveTime }) }],
  }));
}
const withTerminal = (f: FlightForm, b: Booking): Booking => {
  const terminal = f.terminal?.trim().slice(0, 20);
  return terminal ? { ...b, events: b.events.map((e) => (e.type === 'depart' ? { ...e, terminal } : e)) } : b;
};

/** The flights of a booking as forms, one per take-off and landing, to change them. */
export function formsOf(b: Booking): FlightForm[] {
  const out: FlightForm[] = [];
  for (let i = 0; i < b.events.length; i++) {
    const e = b.events[i], next = b.events[i + 1];
    if (e.type !== 'depart') continue;
    const land = next?.type === 'arrive' ? next : undefined;
    out.push({ flightNo: FLIGHT_IN.exec(e.where)?.[1] ?? '', from: codeOf(e.where) ?? '', to: (land && codeOf(land.where)) ?? '',
      departDate: e.date, departTime: e.time, arriveDate: land?.date ?? e.date, arriveTime: land?.time ?? '', ref: b.ref ?? '', ...(e.terminal ? { terminal: e.terminal } : {}) });
  }
  return out;
}

/** What is wrong with a booking's flights, naming the flight when there is more than one. */
export function flightsProblem(fs: FlightForm[]): { at: number; text: string } | null {
  for (let i = 0; i < fs.length; i++) {
    const p = flightProblem(fs[i]);
    if (p) return { at: i, text: fs.length > 1 ? `Flight ${i + 1}: ${p}` : p };
  }
  return null;
}

/** The booking with its flights as edited. Its price and who is on it stay, and a flight not touched keeps its own words. */
export function bookingFromForms(old: Booking, fs: FlightForm[], ref: string): Booking {
  const was = formsOf(old);
  const built = fs.map((f) => flightFromForm(f));
  const title = toBooking({ kind: 'flight', ref: null, price: null, legs: fs.map((f) => ({
    flightNo: { value: f.flightNo.trim(), sure: true }, from: { value: f.from, sure: true }, to: { value: f.to, sure: true },
    depart: { value: { date: f.departDate, time: f.departTime }, sure: true }, arrive: { value: { date: f.arriveDate, time: f.arriveTime }, sure: true } })) }).title;
  const pairs = old.events.reduce<BookingEvent[][]>((acc, e) => { if (e.type === 'depart') acc.push([e]); else acc[acc.length - 1]?.push(e); return acc; }, []);
  const untouched = (i: number) => !!was[i] && JSON.stringify({ ...was[i], ref: '' }) === JSON.stringify({ ...fs[i], ref: '' });
  const route = (x: FlightForm[]) => x.map((f) => `${f.from}${f.to}`).join();
  const { ref: _r, ...rest } = old; void _r;
  return { ...rest, title: route(was) === route(fs) ? old.title : title, ...(ref.trim() ? { ref: ref.trim().toUpperCase() } : {}),
    detail: built.map((b) => b.detail).join(' · '), events: built.flatMap((b, i) => (untouched(i) ? pairs[i] : b.events)) };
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
  /** during the trip: today's flight comes first, flown ones last */
  today?: string;
  /** group members, when in a group: each flight then says who is on it */
  members?: { id: string; name: string; color: string }[];
  meId?: string;
  onSetWho?: (bookingId: string, who: string[] | undefined) => void;
  onAddBookings: (bs: Booking[]) => void;
  onRemoveBooking: (b: Booking) => void;
  /** save a changed flight (same id); without it, flights cannot be edited here */
  onEditBooking?: (b: Booking) => void;
  onOpenImport: () => void;
}

/** The fields of one flight. `tried` marks what is wrong once someone has tried to save. */
function LegFields({ f, set, autoFocus }: { f: FlightForm; set: (f: FlightForm) => void; autoFocus?: boolean }) {
  const code = (v: string) => v.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3);
  const known = (c: string) => (CODE.test(c) ? AIRPORTS[c]?.name : undefined);
  return (
    <>
      <label className="fr"><span>Flight</span><input data-field="flightNo" value={f.flightNo} maxLength={10} placeholder="QF25" autoFocus={autoFocus} onChange={(e) => set({ ...f, flightNo: e.target.value })} /></label>
      <div className="fr"><span>From → to</span><div className="two">
        <input data-field="from" aria-label="From airport code" value={f.from} placeholder="SYD" onChange={(e) => set({ ...f, from: code(e.target.value) })} />
        <input data-field="to" aria-label="To airport code" value={f.to} placeholder="HND" onChange={(e) => set({ ...f, to: code(e.target.value) })} />
      </div></div>
      {(known(f.from) || known(f.to)) && <p className="note" style={{ margin: '0 0 6px 104px' }}>{known(f.from) ?? f.from} → {known(f.to) ?? f.to}</p>}
      <div className="fr"><span>Leaves</span><div className="two when">
        <input type="date" aria-label="Departure date" value={f.departDate} onChange={(e) => set({ ...f, departDate: e.target.value, arriveDate: f.arriveDate < e.target.value ? e.target.value : f.arriveDate })} />
        <TimeBox data-field="departTime" aria-label="Departure time" value={f.departTime} onChange={(v) => set({ ...f, departTime: v })} />
      </div></div>
      <label className="fr"><span>Terminal</span><input value={f.terminal ?? ''} maxLength={20} placeholder="Optional, e.g. 1" onChange={(e) => set({ ...f, terminal: e.target.value })} /></label>
      <div className="fr"><span>Lands</span><div className="two when">
        <input data-field="arriveDate" type="date" aria-label="Arrival date" value={f.arriveDate} onChange={(e) => set({ ...f, arriveDate: e.target.value })} />
        <TimeBox data-field="arriveTime" aria-label="Arrival time" value={f.arriveTime} onChange={(v) => set({ ...f, arriveTime: v })} />
      </div></div>
    </>
  );
}
/** The first field to fix, to put the cursor there. */
const wrongField = (f: FlightForm) => (!f.flightNo.trim() ? 'flightNo' : !CODE.test(f.from) ? 'from' : !CODE.test(f.to) || f.from === f.to ? 'to'
  : !TIME.test(f.departTime) ? 'departTime' : f.arriveDate < f.departDate ? 'arriveDate' : 'arriveTime');

/** The Flights tab: every flight in the trip in order, and a short form to add one by hand. */
export function FlightsPane({ trip, today, members = [], meId, onSetWho, onAddBookings, onRemoveBooking, onEditBooking, onOpenImport }: Props) {
  const grouped = members.length > 1 && !!onSetWho;
  const [justMe, setJustMe] = useState(false);
  // one booking can hold the way there and the way back: it is over only when its last flight is
  const flies = (b: Booking) => !!today && b.events.some((e) => e.date === today);
  const rank = (b: Booking) => (!today ? 0 : flies(b) ? 0 : b.events.every((e) => e.date < today) ? 2 : 1);
  const all = trip.bookings.filter((b) => b.kind === 'flight').sort((a, b) => rank(a) - rank(b) || leaves(a).localeCompare(leaves(b)));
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
  const formRef = useRef<HTMLDivElement>(null);
  const problem = flightProblem(f);
  /** the booking being changed, in place in the list */
  const [edit, setEdit] = useState<{ id: string; legs: FlightForm[]; ref: string } | null>(null);
  const editing = edit && all.find((b) => b.id === edit.id);
  const editProblem = edit ? flightsProblem(edit.legs) : null;
  const goTo = (at: number, field: string) => formRef.current?.querySelectorAll<HTMLInputElement>(`[data-field="${field}"]`)[at]?.focus();
  // the form opens where the card was: bring it into view when the card was at the bottom of the list
  const editId = editing ? edit.id : '';
  useEffect(() => { if (editId) formRef.current?.scrollIntoView?.({ block: 'nearest' }); }, [editId]);

  return (
    <div className="pad">
      <div style={{ display: 'flex', gap: 8 }}>
        <button className={adding ? 'ghost' : 'btn'} data-wide="true" style={{ flex: 1 }} onClick={() => { setAdding(!adding); setEdit(null); setTried(false); }}>{adding ? 'Cancel' : <><IPlus />Add a flight</>}</button>
        <button className="ghost" onClick={onOpenImport}>Paste confirmation</button>
      </div>

      {adding && (
        <div ref={formRef} className={`form-pane ${shaking ? 'shake' : ''}`} style={{ marginTop: 12 }}>
          <LegFields f={f} set={setF} autoFocus />
          <label className="fr"><span>Booking ref</span><input value={f.ref} maxLength={20} placeholder="Optional" onChange={(e) => setF({ ...f, ref: e.target.value })} /></label>
          {tried && problem && <p className="note" role="status" style={{ color: 'var(--err)' }}>{problem}</p>}
          <button className="btn wide" data-wide="true" style={{ marginTop: 8 }} onClick={() => {
            setTried(true);
            if (problem) {
              triggerShake();
              goTo(0, wrongField(f));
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
              <span className="dot" style={{ background: memberColor(m.color) }} /><b>{m.name}</b>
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
      {flights.length ? flights.map((b) => (edit && editing?.id === b.id ? (
        <div key={b.id} ref={formRef} className={`form-pane ${shaking ? 'shake' : ''}`} role="group" aria-label={`Change ${bookingTitle(b)}`} style={{ marginBottom: 8 }}>
          {edit.legs.map((l, i) => (
            <div key={i} role="group" aria-label={edit.legs.length > 1 ? `Flight ${i + 1} of ${edit.legs.length}` : undefined}>
              {edit.legs.length > 1 && <h3>Flight {i + 1} of {edit.legs.length}</h3>}
              <LegFields f={l} autoFocus={i === 0} set={(x) => setEdit({ ...edit, legs: edit.legs.map((y, j) => (j === i ? x : y)) })} />
            </div>
          ))}
          <label className="fr"><span>Booking ref</span><input value={edit.ref} maxLength={20} placeholder="Optional" onChange={(e) => setEdit({ ...edit, ref: e.target.value })} /></label>
          {tried && editProblem && <p className="note" role="status" style={{ color: 'var(--err)' }}>{editProblem.text}</p>}
          <div className="samples">
            <button type="button" className="btn" onClick={() => {
              setTried(true);
              if (editProblem) { triggerShake(); goTo(editProblem.at, wrongField(edit.legs[editProblem.at])); return; }
              onEditBooking!(bookingFromForms(b, edit.legs, edit.ref));
              setEdit(null); setTried(false);
            }}>Save flight</button>
            <button type="button" className="ghost" onClick={() => { setEdit(null); setTried(false); }}>Cancel</button>
          </div>
        </div>
      ) : (
        <div key={b.id} className="bk">
          <span className="ic" style={{ background: 'var(--accent)' }}><IPlane /></span>
          <div>
            {/* cities first, then how many flights and what it cost: the reference and flight numbers are details, below */}
            {flies(b) && <span className="tag resv-booked">Today</span>} <b>{cityTitle(bookingTitle(b))}</b>
            <div className="note" style={{ margin: 0 }}>{(() => { const n = legRows(b.events).length; return `${n} ${n === 1 ? 'flight' : 'flights'}`; })()}{b.price ? <> · total <span className="num">{fmtPrice(b.price)}</span></> : ''}</div>
            {grouped && (
              <div className="samples" style={{ margin: '6px 0 2px' }} role="group" aria-label={`Who is on ${bookingTitle(b)}`}>
                {members.map((m) => { const on = onIt(b, m.id); return (
                  <button key={m.id} type="button" className="chip" aria-pressed={on} onClick={() => toggle(b, m.id)}
                    style={on ? { background: memberColor(m.color), color: '#fff', borderColor: memberColor(m.color) } : undefined}>{m.name}</button>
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
                    {b.events.filter((e) => e.terminal).map((e) => `${airportText({ airport: codeOf(e.where), terminal: e.terminal })}. `)}{named}{named && b.ref ? ' · ' : ''}{b.ref && <>Booking ref <span className="num">{b.ref}</span></>}
                  </div>
                </div>
              );
            })()}
          </div>
          <div className="bk-acts">
            {onEditBooking && <button className="icon-btn" aria-label={`Change ${bookingTitle(b)}`} title="Change" onClick={() => { setAdding(false); setTried(false); setEdit({ id: b.id, legs: formsOf(b), ref: b.ref ?? '' }); }}><IPen /></button>}
            <button className="icon-btn" aria-label={`Remove ${bookingTitle(b)}`} title="Remove" onClick={() => onRemoveBooking(b)}><ITrash /></button>
          </div>
        </div>
      ))) : <div className="empty">{all.length ? 'None of these flights are yours.' : 'No flights yet'}</div>}
    </div>
  );
}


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
