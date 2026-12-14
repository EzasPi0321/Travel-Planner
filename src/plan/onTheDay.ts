// On the day: "leave by" countdowns for the things that will not wait (a ticketed entry time, a flight), and the
// running-late check. The app does not know where you are: it knows the plan and the phone's clock. When the clock
// says you should already have left a stop, it asks; your answer pushes the rest of the day back.
import type { ISODate, Trip } from '../types';
import { toHM, toMin } from '../dates';
import { BEFORE_FLIGHT, type DaySim, type Row } from './schedule';
import { crowKm, modeLabel } from './geo';
import type { LatLng } from '../types';

/** Time to find the platform or the entrance on top of the ride itself. */
export const LEAVE_BUFFER = 10;
/** From this many minutes before "leave by" the countdown turns amber, and red from SOON_RED. */
export const SOON_AMBER = 45, SOON_RED = 10;
/** The check asks once you are this many minutes past when you should have left. */
export const LATE_ASK = 5;
/** A countdown shows from this many minutes before its leave time: further off it is just noise. */
export const SHOW_FROM = 180;

export interface Deadline {
  kind: 'ticket' | 'flight';
  /** what will not wait: "Ghibli Museum", "flight CZ302" */
  name: string;
  /** when it happens, minutes from midnight */
  at: number;
  /** when to set off from the stop before it */
  leaveBy: number;
  /** "train 17 min", "to the airport" */
  how: string;
  /** the ride itself, without the buffer */
  ride: number;
  /** the time is on a ticket or booking (not just a time the group set) */
  booked?: boolean;
}

/** Today's fixed times in order: ticketed stops (leave the stop before in time for the ride plus a buffer) and
 *  departing flights (head for the airport when the plan's flight cut-off starts). */
export function deadlines(sim: DaySim, flights: { name: string; time: string }[] = []): Deadline[] {
  const out: Deadline[] = [];
  for (const r of sim.rows) {
    const f = r.place.fixed;
    if (!f || f.date !== sim.date) continue;
    const at = toMin(f.time);
    const ride = r.leg.none ? 0 : r.leg.min;
    out.push({ kind: 'ticket', name: r.place.name, at, leaveBy: at - ride - LEAVE_BUFFER, ride, how: ride ? `${modeLabel(r.leg.mode)} ${ride} min` : 'from where you are', ...(r.place.booked ? { booked: true } : {}) });
  }
  for (const fl of flights) {
    const at = toMin(fl.time);
    out.push({ kind: 'flight', name: fl.name, at, leaveBy: at - BEFORE_FLIGHT, ride: 0, how: 'to the airport' });
  }
  return out.sort((a, b) => a.leaveBy - b.leaveBy);
}

export type Tone = 'calm' | 'soon' | 'now' | 'late';

/** The next deadline still worth showing (its time has not passed, and its leave time is under 3 hours away), with how
 *  long is left and how urgent it is. */
export function nextDeadline(list: Deadline[], nowMin: number): (Deadline & { left: number; tone: Tone; now: number }) | null {
  const d = list.find((x) => x.at > nowMin);
  if (!d) return null;
  const left = d.leaveBy - nowMin;
  if (left > SHOW_FROM) return null;
  const tone: Tone = left < 0 ? 'late' : left <= SOON_RED ? 'now' : left <= SOON_AMBER ? 'soon' : 'calm';
  return { ...d, left, tone, now: nowMin };
}

/** The countdown's words: "leave by 11:33, in 18 min", and once that has passed, when you would get there leaving
 *  now: still in time, or how far after the ticket time. */
export function countdownText(d: Deadline & { left: number; now: number }): string {
  const at = `${d.kind === 'flight' ? 'Flight' : d.booked ? 'Ticket' : 'Set time'} ${toHM(d.at)}`;
  if (d.left < 0) {
    if (d.kind === 'flight') return `${at} · head to the airport now, ${-d.left} min later than planned`;
    const there = d.now + d.ride, after = there - d.at;
    return `${at} · leave now, there ${toHM(there)} (${after > 0 ? `${after} min late` : 'just in time'}) · ${d.how}`;
  }
  if (d.left === 0) return `${at} · leave now (${d.how})`;
  const left = d.left >= 60 ? `${Math.floor(d.left / 60)}h ${String(d.left % 60).padStart(2, '0')}m` : `${d.left} min`;
  return `${at} · leave by ${toHM(d.leaveBy)}, in ${left} (${d.how})`;
}

/** Should you already have left a stop? Between two stops on the plan (the clock says you are travelling), once the
 *  time to set off has passed by LATE_ASK minutes: the stop you may still be at, and by how much. Never for the first
 *  stop of the day (there is no stop before it), and never once you said you had left it. */
export function dueToLeave(rows: Row[], nextIndex: number, nowMin: number, left: ReadonlySet<string> = new Set()): { from: Row; to: Row; leaveAt: number; lateBy: number } | null {
  if (nextIndex < 1 || nextIndex >= rows.length) return null;
  const from = rows[nextIndex - 1], to = rows[nextIndex];
  if (left.has(from.place.id)) return null;
  const leaveAt = to.arrive - (to.leg.none ? 0 : to.leg.min);
  const lateBy = nowMin - leaveAt;
  return lateBy >= LATE_ASK ? { from, to, leaveAt, lateBy } : null;
}

/** Push the rest of a day back: the stop you are at takes `minutes` longer, so every later stop moves with it.
 *  Ticketed stops keep their time; the day's checks then say if one is now missed. */
export function pushBack(trip: Trip, placeId: string, minutes: number): Trip {
  return { ...trip, places: trip.places.map((p) => (p.id === placeId ? { ...p, dur: Math.min(24 * 60, Math.max(0, p.dur + minutes)) } : p)) };
}

/** Flights leaving on a day, from the trip's bookings ("CZ302 · 22:05" → name "flight CZ302"). */
export function flightsLeaving(trip: Trip, date: ISODate, me?: string): { name: string; time: string }[] {
  return trip.bookings
    .filter((b) => b.kind === 'flight' && (!me || !b.who || b.who.includes(me)))
    .flatMap((b) => b.events.filter((e) => e.type === 'depart' && e.date === date).map((e) => ({ name: /^[A-Z0-9]{2}\d{1,4} from /.test(e.where) ? `flight ${e.where}` : `your flight from ${e.where}`, time: e.time })));
}

/** "I'm here": a stop counts as where you are within 400 m, or the phone's accuracy when that is worse (up to 1.5 km). */
export const HERE_M = 400;

/** The nearest of today's stops to where the phone is, and whether it is close enough to say you are there. */
export function nearestStop(rows: Row[], at: LatLng, accuracyM = 0): { index: number; metres: number; there: boolean } | null {
  let best = -1, bestM = Infinity;
  rows.forEach((r, i) => { const m = crowKm(r.place, at) * 1000; if (m < bestM) { best = i; bestM = m; } });
  if (best < 0) return null;
  return { index: best, metres: Math.round(bestM), there: bestM <= Math.min(1500, Math.max(HERE_M, accuracyM)) };
}

/** At stop `index` now: ahead of the plan (you got there before its time), on time (minutes left before you should
 *  leave), or late (minutes past when you should have left for the next stop, or past its end for the last one). */
export function hereStatus(rows: Row[], index: number, nowMin: number): { kind: 'ahead' | 'on-time' | 'late'; by: number; leaveAt: number } {
  const r = rows[index], next = rows[index + 1];
  const leaveAt = next ? next.arrive - (next.leg.none ? 0 : next.leg.min) : r.end;
  if (nowMin < r.start) return { kind: 'ahead', by: r.start - nowMin, leaveAt };
  if (nowMin <= leaveAt) return { kind: 'on-time', by: leaveAt - nowMin, leaveAt };
  return { kind: 'late', by: nowMin - leaveAt, leaveAt };
}

/** What "I'm here" says back, in one line. */
export function hereText(rows: Row[], found: { index: number; metres: number; there: boolean }, nowMin: number): string {
  const r = rows[found.index];
  if (!found.there) {
    const d = found.metres >= 1000 ? `${(found.metres / 1000).toFixed(1)} km` : `${found.metres} m`;
    return `You are not at any of today's stops: the nearest, ${r.place.name}, is ${d} away.`;
  }
  const st = hereStatus(rows, found.index, nowMin);
  const last = found.index === rows.length - 1;
  if (st.kind === 'ahead') return `At ${r.place.name}, ${st.by} min ahead of the plan.`;
  if (st.kind === 'on-time') return `At ${r.place.name}, on time: ${last ? 'planned until' : 'leave at'} ${toHM(st.leaveAt)}${st.by ? `, ${st.by} min from now` : ', now'}.`;
  return `At ${r.place.name}, ${st.by} min behind: you were due to ${last ? 'finish' : 'leave'} at ${toHM(st.leaveAt)}.`;
}
