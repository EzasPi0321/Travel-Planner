// The trip's Start and End boxes. A date box sends a value for every key pressed (0002, 0020, 0202… on the way to 2027),
// and each of those used to move the whole trip: nothing is applied until you leave the boxes, press Enter or say so.
import { useRef, useState } from 'react';
import { addDays, fmtDay, isISO } from '../dates';
import { MAX_TRIP_DAYS, setDates, shiftTripDates, tripLength } from '../plan/trip';
import type { ISODate, Trip } from '../types';

export interface DateChange {
  start: ISODate; end: ISODate;
  /** the whole trip moves to new dates, each stop keeping its day of the trip */
  moves: boolean;
  /** stops that lose their day and go to the wishlist */
  lost: number;
  /** why these dates cannot be used, in words */
  problem?: string;
}

const onDays = (t: Trip) => Object.values(t.days).reduce((n, ids) => n + ids.length, 0);

/** What new dates would do to the trip. A start after the trip's end moves the whole trip, at the same length. */
export function planDates(t: Trip, start: string, end: string): DateChange {
  const base = { start, end, moves: false, lost: 0 };
  if (!isISO(start) || !isISO(end)) return { ...base, problem: 'Finish typing the date, or press Escape to keep the old one.' };
  if (start > t.end && end === t.end) {
    const to = addDays(start, tripLength(t.start, t.end) - 1);
    return { start, end: to, moves: true, lost: Math.max(0, onDays(t) - onDays(shiftTripDates(t, start, to))) };
  }
  if (end < start) return { ...base, problem: 'The trip has to end on or after the day it starts.' };
  if (tripLength(start, end) > MAX_TRIP_DAYS) return { ...base, problem: `That is ${tripLength(start, end).toLocaleString('en-AU')} days. A trip here can be up to ${MAX_TRIP_DAYS} days long.` };
  return { ...base, lost: onDays(t) - onDays(setDates(t, start, end)) };
}
/** Move the whole trip to these dates, each stop keeping its day of the trip: what the date poll does. */
export function moveDates(t: Trip, start: ISODate, end: ISODate): DateChange {
  return { start, end, moves: true, lost: Math.max(0, onDays(t) - onDays(shiftTripDates(t, start, end))) };
}
/** The question asked before a date change, the same wherever the dates are changed. */
export const datesQuestion = (c: DateChange) => `${c.moves ? 'Move the whole trip' : 'Change the trip'} to ${fmtDay(c.start)} – ${fmtDay(c.end)}?`;
export const lostText = (n: number) => (n > 0 ? `${n} ${n === 1 ? 'stop' : 'stops'} would lose ${n === 1 ? 'its' : 'their'} day and go to the wishlist.` : '');
export const applyDates = (t: Trip, c: DateChange): Trip => (c.problem ? t : c.moves ? shiftTripDates(t, c.start, c.end) : setDates(t, c.start, c.end));

export function TripDates({ trip, onApply }: { trip: Trip; onApply: (c: DateChange) => void }) {
  const [draft, setDraft] = useState<{ start?: string; end?: string }>({});
  /** the change is waiting for a yes: it would take stops off their days */
  const [asked, setAsked] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const start = draft.start ?? trip.start, end = draft.end ?? trip.end;
  const changed = start !== trip.start || end !== trip.end;
  const plan = changed ? planDates(trip, start, end) : null;
  const clear = () => { setDraft({}); setAsked(false); };
  const apply = () => { if (plan && !plan.problem) { onApply(plan); clear(); } };
  /** done typing: apply when nothing is lost, else ask */
  const settle = () => {
    if (!plan) { clear(); return; }
    if (plan.problem || plan.lost || plan.moves) setAsked(true); else apply();
  };
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') { e.preventDefault(); settle(); }
    if (e.key === 'Escape' && changed) { e.stopPropagation(); clear(); }
  };
  // a tap on a button here must not first count as leaving the box
  const stay = (e: React.MouseEvent) => e.preventDefault();
  return (
    <div ref={box} className="trip-dates" onKeyDown={keys} onBlur={(e) => { if (!box.current?.contains(e.relatedTarget)) settle(); }}>
      <label>Start<input type="date" value={start} aria-invalid={asked && !!plan?.problem} onChange={(e) => { setAsked(false); setDraft((d) => ({ ...d, start: e.target.value })); }} /></label>
      <label>End<input type="date" value={end} aria-invalid={asked && !!plan?.problem} onChange={(e) => { setAsked(false); setDraft((d) => ({ ...d, end: e.target.value })); }} /></label>
      {plan && (
        <div className="trip-dates-ask note" role="status">
          {plan.problem ? asked && <span style={{ color: 'var(--err)' }}>{plan.problem}</span>
            : <span>{datesQuestion(plan)}{plan.lost > 0 && <b> {lostText(plan.lost)}</b>}</span>}
          {(!plan.problem || asked) && (
            <span className="trip-dates-acts">
              {!plan.problem && <button type="button" className="linkbtn" onMouseDown={stay} onClick={apply}>{plan.moves ? 'Move the trip' : 'Change dates'}</button>}
              <button type="button" className="linkbtn" onMouseDown={stay} onClick={clear}>Keep {fmtDay(trip.start)} – {fmtDay(trip.end)}</button>
            </span>
          )}
        </div>
      )}
    </div>
  );
}
