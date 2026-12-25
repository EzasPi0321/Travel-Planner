// On the day: "leave by" countdowns for the things that will not wait (a ticketed entry time, a flight), and the
// running-late check. The app does not know where you are: it knows the plan and the phone's clock. When the clock
// says you should already have left a stop, it asks; your answer pushes the rest of the day back.
import type { Booking, ISODate, LatLng, Trip } from '../types';
import { clockHM as toHM, dur, toMin } from '../dates';
import { AIRPORT_ABROAD, AIRPORT_DOMESTIC, BEFORE_FLIGHT, DOMESTIC_CHECKIN, LEAVE_BUFFER, leaveTime, type DaySim, type Row } from './schedule';
import { holdsTicket } from './reservations';
import { movePlace, simulateTrip } from './trip';
import { crowKm, leg, modeLabel, streetKm, walkMin } from './geo';

export { LEAVE_BUFFER };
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
  /** it still has to be booked: never call it a ticket */
  unbooked?: boolean;
  /** a flight: when to be at the airport, which airport (with its terminal), and when bag drop closes */
  beBy?: number;
  airport?: string;
  closes?: number;
  /** the stop it belongs to */
  id?: string;
}

/** A flight leaving today, as the card and the countdown need it. */
export interface FlightOut { name: string; time: string; no?: string; to?: string; airport?: string; terminal?: string; pos?: LatLng; domestic?: boolean }

/** Today's fixed times in order: ticketed stops (leave the stop before in time for the ride plus a buffer) and
 *  departing flights (head for the airport when the plan's flight cut-off starts). */
export function deadlines(sim: DaySim, flights: FlightOut[] = [], from?: LatLng | null): Deadline[] {
  const out: Deadline[] = [];
  sim.rows.forEach((r, i) => {
    const f = r.place.fixed;
    if (!f || f.date !== sim.date) return;
    const at = toMin(f.time);
    const ride = r.leg.none || r.leg.soft ? 0 : r.leg.min;
    const leaveBy = leaveTime(sim.rows, i, sim.date, sim.window.start);
    out.push({ kind: 'ticket', id: r.place.id, name: r.place.name, at, leaveBy, ride, how: ride ? `${modeLabel(r.leg.mode)} ${ride} min` : 'from where you are', ...(holdsTicket(r.place) ? { booked: true } : {}), ...(r.place.reservation?.status === 'todo' ? { unbooked: true } : {}) });
  });
  for (const fl of flights) {
    const at = toMin(fl.time);
    // an airport we cannot place: three hours covers the ride out and the check-in
    if (!fl.pos) { out.push({ kind: 'flight', name: fl.name, at, leaveBy: at - BEFORE_FLIGHT, ride: 0, how: 'to the airport' }); continue; }
    const beBy = at - (fl.domestic ? AIRPORT_DOMESTIC : AIRPORT_ABROAD);
    // from the last stop before the flight, or from the hotel you woke up in
    const before = sim.rows.filter((r) => r.end <= at).pop()?.place ?? from ?? null;
    const l = before ? leg(before, fl.pos, 1) : null;
    out.push({ kind: 'flight', name: fl.name, at, leaveBy: beBy - (l?.min ?? 0), ride: l?.min ?? 0, how: l ? `${modeLabel(l.mode)} ${dur(l.min)}` : 'to the airport',
      beBy, airport: airportText(fl), closes: at - (fl.domestic ? DOMESTIC_CHECKIN : 60) });
  }
  return out.sort((a, b) => a.leaveBy - b.leaveBy);
}

/** "Tokyo Haneda, Terminal 1" */
export const airportText = (f: Pick<FlightOut, 'airport' | 'terminal'>): string =>
  `${f.airport ?? 'the airport'}${f.terminal ? `, ${/^t?\d/i.test(f.terminal) ? `Terminal ${f.terminal.replace(/^t(?=\d)/i, '')}` : f.terminal}` : ''}`;

export type Tone = 'calm' | 'soon' | 'now' | 'late';

/** The next deadline still worth showing (its time has not passed, and its leave time is under 3 hours away), with how
 *  long is left and how urgent it is. */
export function nextDeadline(list: Deadline[], nowMin: number): (Deadline & { left: number; tone: Tone; now: number }) | null {
  const d = list.find((x) => x.at > nowMin);
  if (!d) return null;
  const left = d.leaveBy - nowMin;
  if (left > SHOW_FROM) return null;
  // the app does not know you are not at the airport yet, so a flight's countdown never turns red on the clock alone
  const tone: Tone = d.beBy !== undefined ? (left <= SOON_AMBER ? 'soon' : 'calm') : left < 0 ? 'late' : left <= SOON_RED ? 'now' : left <= SOON_AMBER ? 'soon' : 'calm';
  return { ...d, left, tone, now: nowMin };
}

/** The countdown under a card that already names the stop or flight: only what the card does not say. */
export function countdownRest(d: Deadline & { left: number; now: number }): string {
  const s = countdownText(d).replace(d.kind === 'flight' ? /^Flight [\d:]+ · / : /^$/, '');
  return s[0].toUpperCase() + s.slice(1);
}

/** The countdown's words: "leave by 11:33, in 18 min", and once that has passed, when you would get there leaving
 *  now: still in time, or how far after the ticket time. */
export function countdownText(d: Deadline & { left: number; now: number }): string {
  const at = `${d.kind === 'flight' ? 'Flight' : d.unbooked ? 'Not booked yet ·' : d.booked ? 'Ticket' : 'Set time'} ${toHM(d.at)}`;
  if (d.beBy !== undefined) {
    const be = `be at ${d.airport} by ${toHM(d.beBy)}`;
    if (d.now >= d.beBy) return `${at} · you should be at ${d.airport} by now${d.now < d.closes! ? `, bag drop closes about ${toHM(d.closes!)}` : ''}`;
    return d.left <= 0 ? `${at} · ${be}: go now if you have not left` : `${at} · ${be}${d.ride ? ` · leave by ${toHM(d.leaveBy)}` : ''}, in ${dur(d.left)}${d.ride ? ` (${d.how})` : ''}`;
  }
  // off a ferry or a train, at the pier or the platform already: there is no ride to leave for
  if (d.kind === 'ticket' && !d.ride) return d.left > 0 ? `${at} · be there by ${toHM(d.leaveBy)}, in ${dur(d.left)}` : `${at} · be there now, it starts in ${dur(d.at - d.now)}`;
  if (d.left < 0) {
    if (d.kind === 'flight') return `${at} · head to the airport now, ${-d.left} min later than planned`;
    const there = d.now + d.ride, after = there - d.at;
    return `${at} · leave now, there ${toHM(there)} (${after > 0 ? `${after} min late` : 'just in time'}) · ${d.how}`;
  }
  if (d.left === 0) return `${at} · leave now (${d.how})`;
  const left = dur(d.left);
  return `${at} · leave by ${toHM(d.leaveBy)}, in ${left} (${d.how})`;
}

/** Should you already have left a stop? Between two stops on the plan (the clock says you are travelling), once the
 *  time to set off has passed by LATE_ASK minutes: the stop you may still be at, and by how much. Never for the first
 *  stop of the day (there is no stop before it), and never once you said you had left it. */
export function dueToLeave(rows: Row[], nextIndex: number, nowMin: number, left: ReadonlySet<string> = new Set()): { from: Row; to: Row; leaveAt: number; lateBy: number } | null {
  if (nextIndex < 1 || nextIndex >= rows.length) return null;
  const from = rows[nextIndex - 1], to = rows[nextIndex];
  // off a ferry or a train the way on is a guess: nothing to be late for
  if (left.has(from.place.id) || to.leg.soft || to.leg.none) return null;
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
export function flightsLeaving(trip: Trip, date: ISODate, me?: string): FlightOut[] {
  return mine(trip, me).flatMap((b) => b.events.flatMap((e, i) => (e.type === 'depart' && e.date === date ? [flightOut(b, i)] : [])));
}
const mine = (trip: Trip, me?: string) => trip.bookings.filter((b) => b.kind === 'flight' && (!me || !b.who || b.who.includes(me)));
const NO = /^([A-Z0-9]{2}\d{1,4}) (?:from|lands at) /;
const spot = (where: string) => where.replace(NO, '').replace(/\s*\([A-Z]{3}\)$/, '');
function flightOut(b: Booking, i: number): FlightOut {
  const e = b.events[i], land = b.events[i + 1]?.type === 'arrive' ? b.events[i + 1] : undefined;
  const no = NO.exec(e.where)?.[1];
  return { name: no ? `flight ${e.where}` : `your flight from ${e.where}`, time: e.time, ...(no ? { no } : {}), airport: spot(e.where),
    ...(land ? { to: spot(land.where) } : {}), ...(e.terminal ? { terminal: e.terminal } : {}), ...(e.pos ? { pos: e.pos } : {}), ...(e.pos && land?.pos ? { domestic: true } : {}) };
}
/** The next flight out of an airport in Japan after a day: on a free day, what is still to come. */
export function flightAhead(trip: Trip, after: ISODate, me?: string): (FlightOut & { date: ISODate }) | null {
  return mine(trip, me).flatMap((b) => b.events.flatMap((e, i) => (e.type === 'depart' && e.pos && e.date > after ? [{ ...flightOut(b, i), date: e.date }] : [])))
    .sort((x, y) => `${x.date} ${x.time}`.localeCompare(`${y.date} ${y.time}`))[0] ?? null;
}

/** What pushing a stop back would cost: the set times today that would then be missed, and by how long. */
export interface Missed { name: string; time: string; by: number }
export function missedBy(trip: Trip, date: ISODate, placeId: string, minutes: number): Missed[] {
  const day = (t: Trip) => simulateTrip(t).find((s) => s.date === date)?.rows ?? [];
  const was = new Map(day(trip).map((r) => [r.place.id, r]));
  return day(pushBack(trip, placeId, minutes)).flatMap((r) => {
    const f = r.place.fixed;
    if (!f || f.date !== date || !r.problems.includes('wrong-day') || was.get(r.place.id)?.problems.includes('wrong-day')) return [];
    return [{ name: r.place.name, time: f.time, by: r.arrive - toMin(f.time) }];
  });
}
/** The stops that, left out, would save every set time a push would miss: only ones still ahead of you, with no ticket
 *  or set time of their own. */
export function skipToSave(trip: Trip, date: ISODate, placeId: string, minutes: number): { id: string; name: string }[] {
  const ids = trip.days[date] ?? [], pushed = pushBack(trip, placeId, minutes);
  const misses = (t: Trip) => (simulateTrip(t).find((s) => s.date === date)?.rows ?? []).filter((r) => r.problems.includes('wrong-day')).length;
  const was = misses(trip);
  return ids.slice(ids.indexOf(placeId) + 1).flatMap((id) => {
    const p = trip.places.find((x) => x.id === id);
    return p && !p.fixed && p.reservation?.status !== 'booked' && misses(movePlace(pushed, id, 'wish')) <= was ? [{ id, name: p.name }] : [];
  }).slice(0, 2);
}
/** "Ghibli Museum 14:00 by 14 min" */
export const missedText = (ms: Missed[]): string => ms.map((m) => `${shortName(m.name)} ${m.time} by ${dur(m.by)}`).join(', ');

/** A stop's name without the notes typed after it: "teamLab Borderless (Azabudai Hills; Kamiyacho Stn…)" → "teamLab
 *  Borderless". Only for the short lines on the card; the list keeps the whole name. */
export function shortName(name: string): string {
  const s = name.replace(/\s*\([^)]*\)?\s*/g, ' ').replace(/\s+([,;:.])/g, '$1').replace(/^to book\b\s*[·:-]?\s*/i, '').trim();
  // a very long one stops at its first pause: "Umeda shopping: watches at ..., clothes at ..." is "Umeda shopping"
  const head = s.length > 48 ? /^(.{10,48}?)[,:;] /.exec(s)?.[1] : undefined;
  return head || s || name;
}

/** "I'm here": a stop counts as where you are within 400 m, or the phone's accuracy when that is worse (up to 1.5 km). */
export const HERE_M = 400;

/** The nearest of today's stops to where the phone is, and whether it is close enough to say you are there. When you are
 *  close to several, one that is not over yet comes before one that is: `nowMin` is the clock. */
export function nearestStop(rows: Row[], at: LatLng, accuracyM = 0, nowMin?: number): { index: number; metres: number; there: boolean } | null {
  const reach = Math.min(1500, Math.max(HERE_M, accuracyM));
  const all = rows.map((r, index) => ({ index, metres: crowKm(r.place, at) * 1000, over: nowMin !== undefined && r.end <= nowMin })).sort((a, b) => a.metres - b.metres);
  const best = all.find((x) => x.metres <= reach && !x.over) ?? all[0];
  if (!best) return null;
  return { index: best.index, metres: Math.round(best.metres), there: best.metres <= reach };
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

/** How far the next stop is from where the phone is, and roughly how long: "1.2 km from Inokashira Park, about 15 min on foot". */
export function toNextText(at: LatLng, next: { name: string } & LatLng): string {
  const km = streetKm(at, next), l = leg(at, next, 1);
  const far = km >= 1 ? `${km.toFixed(1)} km` : `${Math.round(km * 1000 / 50) * 50} m`;
  return `${far} from ${shortName(next.name)}, about ${l.walk ? `${dur(walkMin(at, next))} on foot` : `${dur(l.min)} by ${modeLabel(l.mode)}`}.`;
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
