import { memo, useContext, useLayoutEffect, useRef, useState, type CSSProperties, type DragEvent, type ReactNode } from 'react';
import { MoreMenu } from '@astryxdesign/core/MoreMenu';
import type { DropdownMenuOption } from '@astryxdesign/core/DropdownMenu';
import { dur, fmtDay, hm, hoursText, toHM, toMin, tripDays } from '../dates';
import { FEATURES, googleMapsDayRoutes, WAYPOINTS_DESKTOP, WAYPOINTS_PHONE } from '../features';
import { GroupContext, PlaceSocial } from '../features/talk/PlaceTalk';
import { localEvents } from '../import/toBookings';
import { closeMin, dayEndpoints, dayStartOf, leaveTime, LUNCH_MIN, travelSplit, type Away, type DaySim, type Row } from '../plan/schedule';
import type { Booking, BookingEvent, ISODate, LatLng, Place, Trip } from '../types';
import { dayColor } from '../hooks/useTripMapData';
import { whoOnFlight } from '../plan/who';
import { modeLabel } from '../plan/geo';
import { airportText, deadlines, flightsLeaving } from '../plan/onTheDay';
import { holdsTicket } from '../plan/reservations';
import { copyTextFallback } from '../utils/clipboard';
import { DAY_NOTE_MAX } from '../plan/trip';
import { DAY_LABEL_MAX } from '../collab/schema';
import { ICheck, IChevronDown, IMove, INav } from './icons';
import { changeText, tripConnections } from '../plan/connections';
import { moveTargets } from '../plan/moveTargets';
import { todayISO } from './NextUp';
import { setNoteOpen, useNoteOpen } from './noteFold';

export const EVENT_LABEL: Record<BookingEvent['type'], string> = {
  arrive: 'Land',
  depart: 'Fly out',
  checkin: 'Check in',
  checkout: 'Check out',
};

/** The hotels a day touches, in the order they happen: the one you check out of, the one you stay in, the one you
 *  check in to. A move day has two (out of one, into the next). */
export function dayStays(trip: Pick<Trip, 'bookings'>, date: ISODate): { b: Booking; what: 'out' | 'stay' | 'in'; time: string }[] {
  const out: { b: Booking; what: 'out' | 'stay' | 'in'; time: string }[] = [];
  for (const b of trip.bookings) {
    if (b.kind !== 'hotel') continue;
    const ci = b.events.find((e) => e.type === 'checkin'), co = b.events.find((e) => e.type === 'checkout');
    if (!ci || !co) continue;
    if (co.date === date) out.push({ b, what: 'out', time: co.time });
    else if (ci.date === date) out.push({ b, what: 'in', time: ci.time });
    else if (ci.date < date && date < co.date) out.push({ b, what: 'stay', time: '' });
  }
  const rank = { out: 0, stay: 1, in: 2 } as const;
  return out.sort((x, y) => rank[x.what] - rank[y.what]);
}

/** A phone or tablet: Google Maps there takes 3 stops between the ends of a route, not 9. */
const PHONE = typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;

const PROBLEM: Record<string, string> = {
  closed: 'Closed this day',
  'too-late': 'Closes before you finish',
  'before-open': 'Opens after this time',
  'wrong-day': 'Misses its set time',
  'over-time': 'Too late for your flight',
  'last-train': 'After the last train: taxi or first train ~5:00',
};

export interface DayProps {
  sim: DaySim;
  /** everything this day shows, as text (dayRenderKeys): equal keys mean the day looks the same */
  dayKey?: string;
  index: number;
  trip: Trip;
  planKey: number;
  /** member id → name, for who is on a flight and who is away */
  names?: Record<string, string>;
  isDaySelected: boolean;
  /** the colour of the city this day is based in: the all-days map draws the day in it */
  stayColor?: string;
  onToggleDay: (d: ISODate) => void;
  hotPlace: string | null;
  onHot: (id: string | null) => void;
  /** a tap on a stop: light up its pin on the map and bring it into view */
  onSpot?: (id: string) => void;
  onDrop: (to: ISODate | 'wish', i?: number) => (e: DragEvent) => void;
  onDragStartId: (id: string) => void;
  onDragPreview: (to: ISODate | 'wish', i?: number) => void;
  onDragFinish: () => void;
  /** 'length': on a touch screen the stop's length is picked from its menu (an inline picker in the middle of the row got hit by thumbs) */
  onMove: (id: string, to: ISODate | 'wish' | 'remove' | 'edit' | 'length' | 'book' | 'next' | 'skip') => void;
  /** today: how many stops are over. They fold into one line, so the day opens at what is still ahead */
  done?: number;
  /** a tap on a day's hotel: its address to show a driver, and its booking details */
  onStay?: (bookingId: string) => void;
  /** directions to a place; `from` when the start is known (the last stop, for the ride back to the hotel) */
  onDir: (to: LatLng & { name: string }, from?: LatLng & { name: string }) => void;
  onFood: (p: Place, meal: 'lunch' | 'dinner', at: number, date?: ISODate) => void;
  /** name a day ("Kyoto"); blank clears it */
  /** add a stop to this day */
  onAdd?: (d: ISODate) => void;
  onLabel?: (d: ISODate, label: string) => void;
  /** a note for the whole day; blank clears it */
  onNote?: (d: ISODate, note: string) => void;
  /** on a touch screen the note opens in a sheet that sits above the keyboard, not as a box in the middle of the list */
  onNoteSheet?: (d: ISODate) => void;
  /** when a day starts ("07:30"), for one day or 'all'; null goes back to the usual */
  onStart?: (d: ISODate | 'all', at: string | null) => void;
  /** how long to spend at a stop, in minutes */
  onDur?: (id: string, min: number) => void;
  /** swap this day's plan with another day's */
  onSwap?: (a: ISODate, b: ISODate) => void;
  /** lock a day so Auto-Plan leaves it as it is, or unlock it */
  onLock?: (d: ISODate, on: boolean) => void;
  /** the plan for this day no longer works (a stop runs late, is closed, misses a ticket, waits an hour): offer the fix here */
  /** re-order this day's own stops; other days are not touched */
  onReplan?: (date: ISODate) => void;
}

export const DayBlock = memo(function DayBlock({
  sim,
  index,
  trip,
  planKey,
  names = NO_NAMES,
  isDaySelected,
  stayColor,
  onToggleDay,
  hotPlace,
  onHot,
  onSpot,
  onDrop,
  onDragStartId,
  onDragPreview,
  onDragFinish,
  onMove,
  onDir,
  onFood,
  onAdd,
  onLabel,
  onNote,
  onNoteSheet,
  onStart,
  onLock,
  onDur,
  onSwap,
  onReplan,
  done = 0,
  onStay,
}: DayProps) {
  const [showDone, setShowDone] = useState(false);
  const [over, setOver] = useState(false);
  const [naming, setNaming] = useState(false);
  const label = trip.dayLabels?.[sim.date] ?? '';
  const locked = !!trip.lockedDays?.[sim.date];
  const saveLabel = (v: string) => { setNaming(false); if (v.trim() !== label) onLabel?.(sim.date, v); };
  const [noting, setNoting] = useState(false);
  const dayNote = trip.dayNotes?.[sim.date] ?? '';
  // a long note shows its first two lines; each day opens on its own (kept on this device)
  const noteOpen = useNoteOpen(sim.date);
  const saveNote = (v: string) => { setNoting(false); if (v.trim() !== dayNote) onNote?.(sim.date, v); };
  const editNote = () => (PHONE && onNoteSheet ? onNoteSheet(sim.date) : setNoting(true));
  // every flight leg on this day shows, abroad ones too ("Fly out of Sydney"): only legs in Japan shape the plan
  // a connection (land at CAN, fly on from CAN) is one "Change planes" row: the landing carries it, the departure is left out
  const { changeAt, skip } = tripConnections(trip.bookings);
  const events = trip.bookings.flatMap((b) => (b.kind === 'flight' ? b.events : localEvents(b)).filter((e) => e.date === sim.date && !skip.has(e)).map((e) => ({ b, e })));
  type Item = { at: number; node: ReactNode };
  const meals = mealTags(sim.rows);
  const items: Item[] = sim.rows.map((r, j) => ({
    at: r.start - 0.1,
    node: (
      <StopRow
        key={r.place.id}
        r={r}
        j={j}
        meal={meals.get(r.place.id) ?? null}
        date={sim.date}
        windowStart={sim.window.start}
        trip={trip}
        planKey={planKey}
        hot={hotPlace === r.place.id}
        onHot={onHot}
        onSpot={onSpot}
        onDrop={onDrop}
        onDragStartId={onDragStartId}
        onDragPreview={onDragPreview}
        onDragFinish={onDragFinish}
        onMove={onMove}
        onDir={onDir}
        onFood={onFood}
        onDur={onDur}
      />
    ),
  }));
  // the planner's own lunch break shows as a row, so the time it takes is never an unexplained gap
  sim.rows.forEach((r) => {
    if (!r.lunch) return;
    const from = r.lunch === 'after' ? r.end : r.start - LUNCH_MIN;
    items.push({ at: r.lunch === 'after' ? r.end : from - 0.2, node: (
      <div key={`lunch-${r.place.id}`} className="stop bkg">
        <div className="t num">{clock(from)}</div>
        <div><div className="n"><b>Lunch break</b><small><span className="num">{LUNCH_MIN} min</span> · {r.lunch === 'after' ? `near ${r.place.name}` : `before ${r.place.name}`}</small></div></div>
        <div />
      </div>
    ) });
  });
  // Hotel times are limits, not appointments, and each row's clock is when it really happens:
  // - check-out is when you leave for the first stop (never later than the hotel's 11:00), and comes first;
  // - check-in is when you get there (never before the hotel's 15:00): after the last stop and the ride back, or,
  //   on a landing day with no stops, once you are in from the airport.
  const afterBack: ReactNode[] = [];
  const first = sim.rows[0];
  const leaveAt = first ? (sim.pre ? sim.window.start : leaveTime(sim.rows, 0, sim.date, sim.window.start)) : null;
  events.forEach(({ b, e }, k) => {
    const hotel = b.kind === 'hotel';
    const isOut = hotel && e.type === 'checkout' && leaveAt !== null;
    const isIn = hotel && e.type === 'checkin';
    const limit = toMin(e.time);
    const at = isOut ? Math.min(limit, leaveAt!)
      : isIn ? Math.max(limit, sim.back ? sim.backAt : sim.rows.length ? sim.rows[sim.rows.length - 1].end : sim.window.start)
      : limit;
    const arriveEarly = isIn && sim.back && sim.backAt < limit;
    const note = isOut ? ` · by ${e.time}` : isIn ? ` · from ${e.time}${arriveEarly ? `. You arrive ~${clock(sim.backAt)}: most hotels keep your bags` : ''}` : '';
    const node = (
      <div key={`e${k}`} className="stop bkg">
        <div className="t num">{clock(at)}</div>
        <div>
          <div className="n"><b>{changeAt.has(e) ? 'Change planes' : EVENT_LABEL[e.type]}</b><small>{changeAt.has(e) ? changeText(changeAt.get(e)!) : e.terminal ? `${e.where}, ${airportText({ airport: '', terminal: e.terminal }).replace(/^, /, '')}` : e.where}{note}{b.kind === 'flight' && whoOnFlight(b, names) ? ` · ${whoOnFlight(b, names)}` : ''}</small></div>
          <div className="tags"><span className={`tag ${b.kind === 'flight' ? 'fl' : 'ht'}`}>{b.kind}{b.ref ? <> · <span className="num">{b.ref}</span></> : ''}</span></div>
        </div>
        {/* no directions to an airport abroad (Sydney): only to places in Japan */}
        {(e.pos || b.kind === 'hotel') ? <div className="acts">
          <button className="dir" onClick={() => onDir(e.pos ? { ...e.pos, name: e.where } : trip.base ? { ...trip.base, name: b.title } : { lat: 35.6812, lng: 139.7671, name: e.where })} aria-label={`Directions to ${e.where}`}>
            <INav /><span>Directions</span>
          </button>
        </div> : <div />}
      </div>
    );
    if (isIn && sim.rows.length) afterBack.push(node);
    else items.push({ at: isOut ? -1 : at, node });
  });
  items.sort((a, b) => a.at - b.at);
  // everything up to the end of the last stop that is over; a flight still to come is after it and stays
  const doneBy = done > 0 && sim.rows.length >= done ? sim.rows[done - 1].end : -Infinity;
  const shown = showDone ? items : items.filter((it) => it.at >= doneBy);
  const w = sim.window;
  const nameOf = (id: string) => names[id] ?? 'Someone';
  const ep = dayEndpoints(trip, sim.date);
  // a flight day ends when you have to set off for the airport, the same time the card at the top gives
  const flightOut = w.why?.includes('wrapping up by') ? deadlines(sim, flightsLeaving(trip, sim.date), ep.start ?? dayStays(trip, sim.date).find((x) => x.what !== 'in')?.b.events.find((e) => e.pos)?.pos).find((d) => d.kind === 'flight') : undefined;
  const shownEnd = flightOut ? Math.min(w.end, flightOut.leaveBy) : w.end;
  const movedHotel = !!ep.start && !!ep.end && ep.start.name !== ep.end.name;
  const routes = googleMapsDayRoutes ? googleMapsDayRoutes(sim.rows.map((r) => r.place), ep.start ?? undefined, ep.end ?? undefined, PHONE ? WAYPOINTS_PHONE : WAYPOINTS_DESKTOP) : [];
  const stopName = (n: number) => (n === 0 ? 'start' : n > sim.rows.length ? 'end' : String(n));
  return (
    <section
      id={`day-${sim.date}`}
      data-day={sim.date}
      className={`day ${over ? 'drop' : ''}`}
      style={{ '--day-own': dayColor(index), '--day-stay': stayColor ?? dayColor(index) } as CSSProperties}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragEnter={() => onDragPreview(sim.date)}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { setOver(false); onDrop(sim.date)(e); }}
      aria-label={`Day ${index + 1}${label ? ` · ${label}` : ''}`}
    >
      <h3>
        <button type="button" className="day-toggle" aria-pressed={isDaySelected} onClick={() => onToggleDay(sim.date)} title={isDaySelected ? 'Show all days on map' : `Focus Day ${index + 1} on map`}>
          <span className="dot" style={{ background: sim.rows.length ? 'var(--day-shown)' : '#969188' }} />
          <span>Day {index + 1}{label && <> · <b className="day-label">{label}</b></>} · {fmtDay(sim.date)}</span>
        </button>
        {onLabel && (naming ? (
          <>
            <input
              className="day-label-input"
              autoFocus
              defaultValue={label}
              maxLength={DAY_LABEL_MAX}
              placeholder={dayCity(trip, sim.date) || 'e.g. Kyoto'}
              list={`day-names-${sim.date}`}
              aria-label={`Name Day ${index + 1}`}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur();
                if (e.key === 'Escape') { e.currentTarget.value = label; e.currentTarget.blur(); }
              }}
              onBlur={(e) => saveLabel(e.currentTarget.value)}
            />
            <datalist id={`day-names-${sim.date}`}>{dayNameIdeas(trip, sim.date).map((x) => <option key={x} value={x} />)}</datalist>
          </>
        ) : null)}
        {/* naming, a note, "start every day at", and swapping: once-a-trip things, so one menu instead of four buttons */}
        {!naming && <DayMenu date={sim.date} n={index + 1} trip={trip} label={label}
          onAdd={onAdd ? () => onAdd(sim.date) : undefined}
          onName={onLabel ? () => setNaming(true) : undefined}
          onNote={onNote && !dayNote && !noting ? editNote : undefined}
          onAllStart={onStart && trip.dayStarts?.[sim.date] ? () => onStart('all', toHM(dayStartOf(trip, sim.date))) : undefined}
          onLock={onLock ? () => onLock(sim.date, !locked) : undefined} locked={locked}
          onSwap={onSwap} />}
      </h3>
      <div className="day-meta">
        {/* every day has the same two lines: title and menu, then start time and travel (it used to wrap differently by name length) */}
        <span className="meta">
          {locked && <><span className="day-lock" title="Auto-Plan leaves this day as it is. Unlock it from the day's menu.">Locked</span>{' · '}</>}
          {/* a landing day starts when you are in from the airport, not at a time you pick */}
          {onStart && !sim.window.notHere && sim.window.start <= dayStartOf(trip, sim.date) && <><StartPick date={sim.date} trip={trip} n={index + 1} onStart={onStart} />{sim.rows.length ? ' · ' : ''}</>}
          {sim.rows.length ? (() => { const tr = travelSplit(sim); return <span title={`Travel ${hm(tr.total)}: ${hm(tr.transport)} on transport, ${hm(tr.walk)} walking`}>
            {tr.total ? <><span className="num">{dur(tr.total)}</span> travel</> : 'No travel'}{sim.yen ? <> · <span className="num">¥{sim.yen.toLocaleString()}</span></> : ''}</span>; })() : ''}
          {routes.length > 0 && (
            <>
              {' · '}
              {routes.length === 1
                ? <a className="linkbtn" href={routes[0].url} target="_blank" rel="noopener noreferrer"
                  title="Walking order in Google Maps (tap a stop's Directions for transit)">Route map</a>
                // Google takes only a few stops per link on a phone: the day comes in parts that share their end stop
                : <span className="route-parts">Route {routes.map((r, k) => <span key={k}>{k ? ' · ' : ''}<a className="linkbtn" href={r.url} target="_blank" rel="noopener noreferrer"
                  aria-label={`Walking route, stops ${stopName(r.first)} to ${stopName(r.last)}`}>{stopName(r.first)}–{stopName(r.last)}</a></span>)}</span>}
            </>
          )}
        </span>
      </div>
      {onReplan && (
        <p className="day-warn" role="status">
          {(() => {
            const bad = sim.rows.find((r) => r.problems.length);
            const wait = sim.rows.find((r) => r.wait >= 60);
            const what = bad ? `${bad.place.name}: ${(bad.problems[0] === 'too-late' && bad.start >= closeMin(bad.place) ? `closed by the time you arrive (closes ${toHM(closeMin(bad.place) % 1440)})` : PROBLEM[bad.problems[0]] ?? 'does not fit').toLowerCase()}`
              : wait ? `${wait.place.name}: you wait ${dur(wait.wait)} for it to open` : 'a stop does not fit';
            return <>This day no longer works. {what}.{' '}</>;
          })()}
          <button type="button" className="linkbtn" onClick={() => onReplan(sim.date)}>Re-order this day</button>
        </p>
      )}
      {(() => {
        const stays = dayStays(trip, sim.date);
        if (!stays.length) return null;
        return (
          <div className="day-stay" aria-label={`Hotels for Day ${index + 1}`}>
            {stays.map(({ b, what, time }) => {
              const pos = b.events.find((e) => e.pos)?.pos;
              return (
                <div key={`${b.id}-${what}`} className={`day-stay-row ${what}`}>
                  <div className="day-stay-main">
                    <span className={`day-stay-what ${what}`}>{what === 'out' ? <>Check out · by <span className="num">{time}</span></> : what === 'in' ? <>Check in · from <span className="num">{time}</span></> : 'Staying at'}</span>
                    <b>{b.title}</b>
                    {b.address && <span className="day-stay-addr">{b.address}</span>}
                    {what !== 'stay' && (b.ref || b.pin) && <span className="day-stay-ref">{b.ref && <>Booking <span className="num">{b.ref}</span></>}{b.ref && b.pin ? ' · ' : ''}{b.pin && <>PIN <span className="num">{b.pin}</span></>}</span>}
                    {onStay && <button type="button" className="linkbtn day-stay-taxi" onClick={() => onStay(b.id)} aria-label={`${b.title}: address for a taxi, and booking`}>Address for a taxi</button>}
                  </div>
                  {pos && <button className="dir" onClick={() => onDir({ ...pos, name: b.title })} aria-label={`Directions to ${b.title}`}><INav /><span>Directions</span></button>}
                </div>
              );
            })}
          </div>
        );
      })()}
      {noting ? (
        <textarea
          className="day-note-input"
          autoFocus
          defaultValue={dayNote}
          maxLength={DAY_NOTE_MAX}
          rows={Math.min(8, Math.max(3, dayNote.split('\n').length + 1))}
          placeholder="Anything for the whole day: tickets to collect, cash for the onsen, meet at the hotel lobby at 8"
          aria-label={`Note for Day ${index + 1}`}
          onKeyDown={(e) => {
            if (e.key === 'Escape') { e.currentTarget.value = dayNote; e.currentTarget.blur(); }
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) e.currentTarget.blur();
          }}
          onBlur={(e) => saveNote(e.currentTarget.value)}
        />
      ) : dayNote ? (
        <DayNote key={dayNote} text={dayNote} n={index + 1} open={noteOpen} onOpen={(o) => setNoteOpen(sim.date, o)} onEdit={onNote ? editNote : undefined} />
      ) : null}
      {w.away?.length ? <div className="zone away">{awayNotes(w.away, nameOf).join(' · ')}</div> : null}
      {ep.far && sim.rows.length > 0 && <div className="zone">No hotel booked here yet, so this day starts at its first stop and ends at its last. Add one in Hotels to plan the rides to and from it.</div>}
      {(w.why || movedHotel) && !w.notHere && <div className="zone">{movedHotel ? `From ${ep.start!.name} to ${ep.end!.name}${w.why ? ', ' : ''}` : ''}{w.why ? `${sim.rows.length ? 'Day runs' : 'Free'} ${toHM(w.start)}–${toHM(shownEnd)} (${w.why.replace(`up by ${toHM(w.end)}`, `up by ${toHM(shownEnd)}`)})` : ''}</div>}
      {items.length ? (
        <div className="timeline" style={{ ['--day-color' as string]: sim.rows.length ? 'var(--day-shown)' : 'var(--line)' }}>
          {done > 0 && <button type="button" className="linkbtn day-done" aria-expanded={showDone} onClick={() => setShowDone(!showDone)}>{done} {done === 1 ? 'stop' : 'stops'} done · {showDone ? 'Hide' : 'Show'}</button>}
          {shown.filter((it) => it.at < 0).map((it) => it.node)}
          {/* a move day: the ride to the new hotel comes first, then the bags are dropped and the day starts there */}
          {sim.pre && (showDone || !done) && <>
            <div className={`leg ${sim.pre.leg.walk ? 'walk' : ''}`}>leave <b>{toHM(sim.window.start)}</b> → <b>{toHM(sim.pre.at)}</b> · {modeLabel(sim.pre.leg.mode)} {dur(sim.pre.leg.min)}{sim.pre.leg.yen ? ` · ¥${sim.pre.leg.yen.toLocaleString()}` : ''} to {sim.pre.to.name}</div>
            <div className="stop bkg"><div className="t">{toHM(sim.pre.at)}</div><div><div className="n"><b>Drop your bags</b><small>{sim.pre.to.name} · check-in later</small></div></div><div /></div>
          </>}
          {shown.filter((it) => it.at >= 0).map((it) => it.node)}
          {sim.rows.length > 0 && sim.back && <div className={`leg back ${sim.back.walk ? 'walk' : ''}`}>
            <span>{modeLabel(sim.back.mode)} {sim.back.min} min back to {ep.end?.name}, ~{clock(sim.backAt)}</span>
            {ep.end && (() => { const last = sim.rows[sim.rows.length - 1].place; const end = ep.end; return (
              <button type="button" className="linkbtn" onClick={() => onDir({ lat: end.lat, lng: end.lng, name: end.name }, { lat: last.lat, lng: last.lng, name: last.name })} aria-label={`Directions from ${last.name} back to ${end.name}`}>Directions</button>
            ); })()}
          </div>}
          {afterBack}
        </div>
      ) : <div className="empty">{w.notHere === 'before' ? `Travel day: nothing to plan ${w.why}.` : w.notHere === 'after' ? 'After your flight home: nothing to plan.' : w.end - w.start < 60 ? 'No free time this day' : 'Nothing planned yet'}
        {onAdd && !w.notHere && w.end - w.start >= 60 && <button type="button" className="chip day-add" onClick={() => onAdd(sim.date)}>Add a stop</button>}</div>}
    </section>
  );
}, sameDay);

/** The day's note: two lines, then "More". A tap on the words opens the whole note to read; Edit is its own button. */
function DayNote({ text, n, open, onOpen, onEdit }: { text: string; n: number; open: boolean; onOpen: (o: boolean) => void; onEdit?: () => void }) {
  const ref = useRef<HTMLElement | null>(null);
  // whether two lines are enough depends on the panel's width, so it is measured
  const [long, setLong] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || open) return;
    const look = () => { if (el.clientHeight) setLong(el.scrollHeight > el.clientHeight + 2); };
    look();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(look);
    ro.observe(el);
    return () => ro.disconnect();
  }, [open, text]);
  const body = <span ref={ref} className={`day-note-text ${open ? '' : 'two'}`}>{text}</span>;
  return (
    <div className="day-note-wrap">
      {long || open
        ? <button type="button" className="day-note" onClick={() => onOpen(!open)} aria-expanded={open} aria-label={`Note for Day ${n}: ${text}`}>{body}</button>
        : <p className="day-note">{body}</p>}
      {onEdit && (open || !long) && <button type="button" className="linkbtn day-note-edit" onClick={onEdit} aria-label={`Edit the note for Day ${n}`}>Edit</button>}
      {(long || open) && <button type="button" className="linkbtn day-note-more" aria-expanded={open} aria-label={open ? `Less of the Day ${n} note` : `More of the Day ${n} note`} onClick={() => onOpen(!open)}>{open ? 'Less' : 'More'}</button>}
    </div>
  );
}

/** Keys for each day of the trip: the day's plan, its name, note, start time, hotel ends and bookings, plus what the
 *  move and swap menus list for every day. Built once per edit, so the comparison below is a string compare. */
export function dayRenderKeys(trip: Trip, sims: DaySim[]): Record<ISODate, string> {
  const menus = JSON.stringify([trip.start, trip.end, tripDays(trip.start, trip.end).map((d) => [trip.dayLabels?.[d] ?? '', dayCity(trip, d), (trip.days[d] ?? []).length > 0])]);
  const shared = JSON.stringify([trip.base ?? null, trip.dayStart ?? null, trip.bookings]) + menus;
  return Object.fromEntries(sims.map((s) => [s.date, JSON.stringify([s, trip.dayLabels?.[s.date] ?? '', trip.dayNotes?.[s.date] ?? '', trip.dayStarts?.[s.date] ?? null, !!trip.lockedDays?.[s.date], dayEndpoints(trip, s.date), trip.days[s.date] ?? []]) + shared]));
}

const NO_NAMES: Record<string, string> = {};
const PASS = new Set(['trip', 'sim', 'dayKey', 'hotPlace']);
/** Redraw a day only when something it shows has changed. */
function sameDay(a: DayProps, b: DayProps): boolean {
  if (!a.dayKey || a.dayKey !== b.dayKey) return false;
  for (const k of Object.keys(b) as (keyof DayProps)[]) if (!PASS.has(k) && a[k] !== b[k]) return false;
  if (Object.keys(a).length !== Object.keys(b).length) return false;
  if (a.hotPlace !== b.hotPlace) {
    const here = (id: string | null) => !!id && b.sim.rows.some((r) => r.place.id === id);
    if (here(a.hotPlace) || here(b.hotPlace)) return false;
  }
  return true;
}

/** A time of day; past midnight it says so instead of showing 25:16. */
export function clock(m: number): string {
  return m >= 24 * 60 ? `${toHM(m - 24 * 60)} (next day)` : toHM(m);
}

/** Which stop offers "Lunch nearby" and which "Dinner nearby": at most one of each per day, on the first stop that
 *  ends in that meal's window (lunch 11:30-14:30, dinner 18:00-21:30). A place's own meal kind wins its window. */
export function mealTags(rows: Pick<Row, 'place' | 'start' | 'end'>[]): Map<string, 'lunch' | 'dinner'> {
  const out = new Map<string, 'lunch' | 'dinner'>();
  const window = { lunch: [11 * 60 + 30, 14 * 60 + 30], dinner: [18 * 60, 21 * 60 + 30] } as const;
  for (const meal of ['lunch', 'dinner'] as const) {
    const [from, to] = window[meal];
    const fits = rows.filter((r) => r.end >= from && r.end <= to && !out.has(r.place.id));
    const pick = fits.find((r) => r.place.meal === meal) ?? fits[0];
    if (pick) out.set(pick.place.id, meal);
  }
  return out;
}

/** Who is not part of a day's plan: people who arrive together, or have flown home, share one line. */
export function awayNotes(away: Away[], nameOf: (id: string) => string): string[] {
  const same = new Map<string, Away[]>();
  for (const a of away) { const k = `${a.why}|${a.date ?? ''}|${a.at ?? ''}`; same.set(k, [...(same.get(k) ?? []), a]); }
  return [...same.values()].map((as) => {
    if (as.length === 1) return awayNote(as[0], nameOf);
    const [a] = as, all = as.map((x) => nameOf(x.id));
    // a copy of a group trip, opened alone, has no names
    const n = all.every((x) => x === 'Someone') ? `${all.length} people` : `${all.slice(0, -1).join(', ')} and ${all[all.length - 1]}`;
    if (a.why === 'not-yet') return `Before ${n} arrive (${[a.date ? fmtDay(a.date) : '', a.at].filter(Boolean).join(', ')})`;
    if (a.why === 'gone') return `${n} have flown home`;
    if (a.why === 'lands-late') return `${n} land${a.at ? ` at ${a.at}` : ''} and join later`;
    return `${n} fly out${a.at ? ` at ${a.at}` : ''}`;
  });
}

/** One line for someone who is not part of a day's plan. */
export function awayNote(a: Away, nameOf: (id: string) => string): string {
  const n = nameOf(a.id);
  if (a.why === 'not-yet') return `Before ${n} arrives (${[a.date ? fmtDay(a.date) : '', a.at].filter(Boolean).join(', ')})`;
  if (a.why === 'gone') return `${n} has flown home`;
  if (a.why === 'lands-late') return `${n} lands${a.at ? ` at ${a.at}` : ''} and joins later`;
  return `${n} flies out${a.at ? ` at ${a.at}` : ''}`;
}

const StopRow = memo(function StopRow({
  r,
  j,
  meal,
  date,
  trip,
  planKey,
  hot,
  windowStart,
  onHot,
  onSpot,
  onDrop,
  onDragStartId,
  onDragPreview,
  onDragFinish,
  onMove,
  onDir,
  onFood,
  onDur,
}: {
  r: Row;
  j: number;
  /** the one stop of the day that offers a lunch or dinner search */
  meal: 'lunch' | 'dinner' | null;
  date: ISODate;
  windowStart: number;
  trip: Trip;
  planKey: number;
  hot: boolean;
  onHot: (id: string | null) => void;
  /** a tap on a stop: light up its pin on the map and bring it into view */
  onSpot?: (id: string) => void;
} & Pick<DayProps, 'onDrop' | 'onDragStartId' | 'onDragPreview' | 'onDragFinish' | 'onMove' | 'onDir' | 'onFood' | 'onDur'>) {
  const p = r.place;
  const [dragging, setDragging] = useState(false);
  const [durOpen, setDurOpen] = useState(false);
  const tags: ReactNode[] = [];
  // only a time that is on a ticket or booking says Ticket; a time the group just set (a sunset, an early start) says so plainly
  // the day is already in the header: name its date only when the set time is on another day
  if (p.fixed) tags.push(<span key="f" className="meta-inline lock">{holdsTicket(p) ? 'Ticket for' : 'Set for'} {p.fixed.date !== date ? `${fmtDay(p.fixed.date)} ` : ''}<span className="num">{p.fixed.time}</span></span>);
  // a stop that has to be reserved says whether it is, so what is left to book shows while looking at a day
  if (p.reservation) tags.push(p.reservation.status === 'booked'
    ? p.reservation.ref || p.reservation.pin
      ? <RefTag key="r" refNo={p.reservation.ref} pin={p.reservation.pin} name={p.name} />
      : <span key="r" className="tag resv-booked"><ICheck />Booked</span>
    : <span key="r" className="tag resv-todo">To book</span>);
  r.problems.forEach((pr) => {
    // reached after closing is worse than running over it: say the doors are shut, and when
    if (pr === 'too-late' && r.start >= closeMin(p)) tags.push(<span key={pr} className="tag bad">Closed by the time you arrive (closes {toHM(closeMin(p) % 1440)})</span>);
    else tags.push(<span key={pr} className="tag warn">{pr === 'too-late' ? `Closes at ${toHM(closeMin(p) % 1440)}, before you finish` : PROBLEM[pr]}</span>);
  });
  // no "Open on Tue" tag when all is well: a tag only appears when there is something to act on (a closed day shows as a problem)
  if (r.wait >= 10) tags.push(<span key="w" className="meta-inline">Wait {dur(r.wait)}{p.open && r.start === toMin(p.open) ? ' for opening' : ''}</span>);
  if (meal && FEATURES.food) {
    tags.push(
      <button key="m" className="tag meal" onClick={() => onFood(p, meal, meal === 'lunch' ? Math.max(r.end, 11 * 60 + 30) : Math.max(r.end, 18 * 60), date)}>
        {meal === 'lunch' ? 'Lunch nearby' : 'Dinner nearby'}
      </button>,
    );
  }
  const leaveAt = j === 0 ? leaveTime([r], 0, date, windowStart) : r.arrive - r.leg.min;
  return (
    <>
      {!r.leg.none && <div className={`leg ${r.leg.walk ? 'walk' : ''}`}>
        {j === 0 ? <>leave <b className="num">{toHM(leaveAt)}</b> → <b className="num">{toHM(leaveAt + r.leg.min)}</b> · </> : ''}
        {modeLabel(r.leg.mode)} · <span className="num">{dur(r.leg.min)}{r.leg.yen ? ` · ¥${r.leg.yen.toLocaleString()}` : ''}</span>
      </div>}
      <div
        className={`stop ${dragging ? 'dragging' : ''} ${hot ? 'hot' : ''}`}
        data-stop={p.id}
        key={`${p.id}-${planKey}`}
        draggable
        onPointerEnter={(e) => { if (e.pointerType === 'mouse') onHot(p.id); }}
        onPointerLeave={(e) => { if (e.pointerType === 'mouse') onHot(null); }}
        // the keyboard gets what the mouse gets: tabbing into a stop lights its pin, tabbing out turns it off
        onFocus={(e) => { if ((e.target as Element).matches?.(':focus-visible')) onHot(p.id); }}
        onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) onHot(null); }}
        onDragStart={(e) => { e.dataTransfer.setData('text/place', p.id); e.dataTransfer.effectAllowed = 'move'; onDragStartId(p.id); setDragging(true); }}
        onDragEnd={() => { setDragging(false); onDragFinish(); }}
        onDragEnter={(e) => { e.stopPropagation(); onDragPreview(date, j); }}
        onDrop={onDrop(date, j)}
        onDragOver={(e) => e.preventDefault()}
        onClick={(e) => { if (!(e.target as Element).closest('button, select, a, input, textarea, [role="menu"]')) onSpot?.(p.id); }}
      >
        <div className="t num">
          <span className="stop-clock">{clock(r.start)}</span>
          <span className="stop-num" aria-label={`Stop ${j + 1} on the map`}>{j + 1}</span>
        </div>
        <div>
          <div className="n">{p.name}<small>{p.area ? `${p.area} · ` : ''}{onDur && !PHONE ? (
            // only the chosen length until someone reaches for it: 15 options on each of 130 stops slowed every redraw
            // shown as text the size of its line, the picker invisible over it (as the day's start time)
            <span className="dur-wrap num"><span className="dur-shown" aria-hidden="true">{dur(p.dur)}<IChevronDown /></span>
            <select className="dur-pick" value={p.dur} onChange={(e) => onDur(p.id, +e.target.value)} aria-label={`Time at ${p.name}`} title="How long to spend here"
              onClick={(e) => e.stopPropagation()} onPointerDown={() => setDurOpen(true)} onFocus={() => setDurOpen(true)} onKeyDown={() => setDurOpen(true)}>
              {(durOpen ? durChoices(p.dur) : [p.dur]).map((m) => <option key={m} value={m}>{dur(m)}</option>)}
            </select></span>
          ) : <span className="num">{dur(p.dur)}</span>}{p.fee ? <span className="num">{` · ¥${p.fee.toLocaleString()}`}</span> : ''}</small></div>
          <PlaceSocial placeId={p.id} />
          {tags.length > 0 && <div className="tags">{tags}</div>}
        </div>
        <div className="acts">
          <button className="dir" onClick={() => onDir(p)} aria-label={`Directions to ${p.name}`}><INav /><span>Directions</span></button>
          <MoveMenu id={p.id} trip={trip} here={date} onMove={onMove} />
        </div>
      </div>
    </>
  );
});

/** A booked stop's number, right on the stop: at the gate it is the one thing you need. A tap copies it. */
function RefTag({ refNo, pin, name }: { refNo?: string; pin?: string; name: string }) {
  const [copied, setCopied] = useState(false);
  const all = [refNo, pin && `PIN ${pin}`].filter(Boolean).join(' · ');
  return (
    <button type="button" className="tag resv-booked resv-ref" aria-label={`Copy the booking number for ${name}: ${all}`}
      onClick={() => { void copyTextFallback(refNo ?? pin!).then((ok) => { if (ok) { setCopied(true); window.setTimeout(() => setCopied(false), 1800); } }); }}>
      <ICheck />{copied ? 'Copied' : <>Booked · <span className="num">{all}</span></>}
    </button>
  );
}

function MoveMenu({ id, trip, here, onMove }: { id: string; trip: Trip; here: string; onMove: DayProps['onMove'] }) {
  const social = useContext(GroupContext);
  const place = trip.places.find((p) => p.id === id);
  const name = place?.name ?? '';
  const go = (v: ISODate | 'wish' | 'remove' | 'edit' | 'length' | 'book' | 'next' | 'skip') => () => onMove(id, v);
  // each day says which city it is in, and moving a stop to a day in another city asks first
  const mine = place ? place.city ?? 'Tokyo' : '';
  const talk: DropdownMenuOption[] = social?.talk ? (() => {
    const g = social.group;
    const n = g.state.comments.filter((c) => c.placeId === id).length;
    return [
      { id: 'talk', label: n ? `Comments (${n})` : 'Comment…', onClick: () => social.openTalk(id) },
      { type: 'divider' as const },
    ];
  })() : [];
  const all = tripDays(trip.start, trip.end);
  const { near, rest } = moveTargets(all, here === 'wish' ? 'wish' : here, (d) => dayCity(trip, d), mine, 6, todayISO());
  const dayItem = (d: ISODate): DropdownMenuOption => {
    const i = all.indexOf(d);
    const city = dayCity(trip, d);
    const named = trip.dayLabels?.[d];
    return {
      id: d,
      label: `Day ${i + 1} · ${fmtDay(d)}`,
      description: [named, city && city !== named ? city : ''].filter(Boolean).join(' · ') || 'Nothing planned yet',
      isDisabled: d === here,
      onClick: () => onMove(id, d),
    };
  };
  const items: DropdownMenuOption[] = [
    // on the day itself: plans change on the spot
    ...(here === todayISO() ? [{ id: 'next', label: 'Do this next', onClick: go('next') }, { id: 'skip', label: 'Skip this today', onClick: go('skip') }, { type: 'divider' as const }] : []),
    ...talk,
    ...(PHONE && place ? [{ id: 'length', label: `Time here · ${dur(place.dur)}…`, onClick: go('length') }, { type: 'divider' as const }] : []),
    ...near.map(dayItem),
    ...(rest.length ? [{ id: 'other-days', label: 'Other days', items: rest.map(dayItem) }] : []),
    { id: 'wish', label: 'Wishlist', isDisabled: here === 'wish', onClick: go('wish') },
    { type: 'divider' },
    { id: 'edit', label: 'Edit details…', onClick: go('edit') },
    { id: 'book', label: place?.reservation ? 'Doesn’t need booking' : 'Needs booking', onClick: go('book') },
    { type: 'divider' },
    { id: 'remove', label: 'Remove from trip', variant: 'destructive', onClick: go('remove') },
  ];
  return (
    <MoreMenu
      label={name || 'Options'}
      icon={<IMove />}
      items={items}
      placement="below"
      alignment="end"
      presentation="adaptive"
    />
  );
}

export const Bucket = memo(function Bucket({
  title,
  note,
  ids,
  trip,
  why,
  onDrop,
  onMove,
  onDir,
  tone,
}: {
  title: string;
  note: string;
  ids: string[];
  trip: Trip;
  why?: Record<string, string>;
  onDrop: (e: DragEvent) => void;
  onMove: DayProps['onMove'];
  onDir: DayProps['onDir'];
  tone?: 'warn';
}) {
  if (tone === 'warn' && !ids.length) return null;
  const places = ids.map((id) => trip.places.find((p) => p.id === id)).filter((p): p is Place => !!p);
  return (
    <section className="day" id={tone === 'warn' ? 'day-unfit' : 'day-wish'} tabIndex={-1} onDragOver={(e) => e.preventDefault()} onDrop={onDrop} aria-label={title}>
      <h3><span className="dot" style={{ background: tone === 'warn' ? 'var(--err)' : '#625D55' }} /><span>{title}</span>{places.length > 0 && <span className="cnt num">{places.length}</span>}</h3>
      <div className="note" style={{ marginBottom: 4 }}>{note}</div>
      {places.map((p) => (
        <div key={p.id} className="stop" draggable onDragStart={(e) => e.dataTransfer.setData('text/place', p.id)} style={{ gridTemplateColumns: '1fr auto' }}>
          <div>
            <div className="n">{p.name}<small>{p.area ?? 'Your place'}{p.closedNote ? ` · ${p.closedNote}` : ''}{p.open ? ` · ${hoursText(p.open, p.close)}` : ''}</small></div>
            <PlaceSocial placeId={p.id} />
            {why?.[p.id] && <div className="tags"><span className="tag warn">{why[p.id]}</span></div>}
            {p.fixed && <div className="tags"><span className="tag lock">{holdsTicket(p) ? 'ticket' : 'set time'} {fmtDay(p.fixed.date)} {p.fixed.time}</span></div>}
          </div>
          <div className="acts">
            <button className="dir" onClick={() => onDir(p)} aria-label={`Directions to ${p.name}`}><INav /><span>Directions</span></button>
            <MoveMenu id={p.id} trip={trip} here={tone === 'warn' ? 'unplaced' : 'wish'} onMove={onMove} />
          </div>
        </div>
      ))}
    </section>
  );
});

/** The day's menu: name it, add a note, start every day at this day's time, and a list of the other days to swap
 *  with, each with its name or city so you can tell them apart. */
function DayMenu({ date, n, trip, label, onAdd, onName, onNote, onAllStart, onLock, locked, onSwap }: {
  date: ISODate; n: number; trip: Trip; label: string;
  onAdd?: () => void; onName?: () => void; onNote?: () => void; onAllStart?: () => void; onLock?: () => void; locked: boolean; onSwap?: DayProps['onSwap'];
}) {
  const head: DropdownMenuOption[] = [
    ...(onAdd ? [{ id: 'add', label: 'Add a stop', onClick: onAdd }] : []),
    ...(onLock ? [{ id: 'lock', label: locked ? 'Unlock for Auto-Plan' : 'Lock: Auto-Plan leaves this day as it is', onClick: onLock }] : []),
    ...(onName ? [{ id: 'name', label: label ? 'Rename this day' : 'Name this day', onClick: onName }] : []),
    ...(onNote ? [{ id: 'note', label: 'Add a note', onClick: onNote }] : []),
    ...(onAllStart ? [{ id: 'all', label: `Start every day at ${toHM(dayStartOf(trip, date))}`, onClick: onAllStart }] : []),
  ];
  // the days to swap with are one line that opens a list: a 25-day trip has 24 of them
  const [open, setOpen] = useState(false);
  const all = tripDays(trip.start, trip.end);
  const swaps: DropdownMenuOption[] = onSwap ? all.flatMap((d, i) => (d === date ? [] : [{
    id: d, label: `Day ${i + 1} · ${fmtDay(d)}`, description: trip.dayLabels?.[d] || dayCity(trip, d) || ((trip.days[d] ?? []).length ? undefined : 'Nothing planned yet'), onClick: () => onSwap(date, d),
  }])) : [];
  const items = [...head, ...(head.length && swaps.length ? [{ type: 'divider' as const }] : []), ...(swaps.length ? [{ id: 'swap', label: 'Swap with another day…', items: swaps }] : [])];
  if (!items.length) return null;
  // the menu's lines are built only while it is open: 25 menus kept ~230 hidden lines in the page
  return <span className="day-swap"><MoreMenu label={`Day ${n} options`} icon={<IMove />} size="sm" items={open ? items : items.slice(0, 1)}
    isMenuOpen={open} onOpenChange={setOpen} /></span>;
}

/** Lengths to offer for a stop: 15 minutes to 8 hours, and its own length if that is not one of them. */
const DUR_STEPS = [15, 30, 45, 60, 75, 90, 120, 150, 180, 210, 240, 300, 360, 420, 480];
export function durChoices(cur: number): number[] {
  return DUR_STEPS.includes(cur) ? DUR_STEPS : [...DUR_STEPS, cur].sort((a, b) => a - b);
}

const START_TIMES = Array.from({ length: 53 }, (_, i) => { const m = 300 + i * 15; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; });

/** When the day starts: 05:00 to 18:00 in quarter hours. */
function StartPick({ date, trip, n, onStart }: { date: ISODate; trip: Trip; n: number; onStart: NonNullable<DayProps['onStart']> }) {
  const at = toHM(dayStartOf(trip, date));
  // a list of 24-hour times like every other time in the app (a time field showed "04:30 PM" on 12-hour phones);
  // picking one saves it, so nothing half-typed reaches the group
  // only the chosen time until someone reaches for it: 53 times on each of 25 days was 1,300 hidden options
  const [open, setOpen] = useState(false);
  const times = !open ? [at] : START_TIMES.includes(at) ? START_TIMES : [...START_TIMES, at].sort();
  return (
    <span className="day-start">
      <label>
        <span>Start</span>
        {/* the time is plain text the size of the line around it; the real picker lies invisibly over it (phones force
            16px text in form fields, which looked out of place in a 12px line) */}
        <span className="start-pick">
          <span className="start-shown" aria-hidden="true">{at}</span>
          <select value={at} aria-label={`Day ${n} starts at`} onPointerDown={() => setOpen(true)} onFocus={() => setOpen(true)} onKeyDown={() => setOpen(true)} onChange={(e) => { if (e.target.value !== at) onStart(date, e.target.value); }}>
            {times.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </span>
      </label>
    </span>
  );
}

/** Names to offer for a day: its own city first, then the trip's other cities. */
export function dayNameIdeas(t: Trip, d: ISODate): string[] {
  const all = [dayCity(t, d), ...(t.cities ?? []), ...t.places.map((p) => p.city ?? 'Tokyo')].filter(Boolean);
  return [...new Set(all)].slice(0, 8);
}

/** The city a day is in: where most of its stops are. '' for a day with nothing on it. */
export function dayCity(t: Trip, d: ISODate): string {
  const n = new Map<string, number>();
  for (const id of t.days[d] ?? []) { const p = t.places.find((x) => x.id === id); if (p) n.set(p.city ?? 'Tokyo', (n.get(p.city ?? 'Tokyo') ?? 0) + 1); }
  return [...n.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
}
