// Turning an ordered list of places into a timed day, and the rules a day must keep.
import type { Booking, BookingEvent, ISODate, LatLng, Place, Trip } from '../types';
import { addDays, toHM, toMin, weekday } from '../dates';
import { crowKm, leg, NO_LEG, onOkinawa, type Leg } from './geo';
import { localEvents, resolveHotelPos } from '../import/toBookings';

export const DAY_START = 9 * 60;
/** Auto-Plan fills days to about here. It is not a limit: a day you plan by hand runs as late as its stops do. */
export const DAY_END = 21 * 60;
/** Trains in Japan stop about midnight and start again about 5:00: a ride in between is flagged. */
export const LAST_TRAIN = 24 * 60, FIRST_TRAIN = 5 * 60;
/** A ride by train (not on foot) that leaves after the last train and before the first one. */
export const pastLastTrain = (l: Leg, leaveAt: number) => !l.walk && !l.none && l.min > 0 && ((leaveAt >= LAST_TRAIN && leaveAt < 24 * 60 + FIRST_TRAIN) || (leaveAt >= 0 && leaveAt < FIRST_TRAIN));
/** A day's real limit at night is a flight out, never the clock. */
export const flightCut = (w: Window) => w.end < DAY_END;
/** Problems that are a heads-up, not a broken plan. */
export const ALERTS: ReadonlySet<string> = new Set(['last-train']);
/** after landing: immigration, bags and the ride in */
export const AFTER_LANDING = 105;
/** before a flight: the ride out plus two hours at the airport */
export const BEFORE_FLIGHT = 180;
/** at the airport this long before a flight inside Japan: bag drop and security close about 20 min before */
export const DOMESTIC_CHECKIN = 30;
/** be at the airport this long before a flight: inside Japan, and abroad */
export const AIRPORT_DOMESTIC = 90, AIRPORT_ABROAD = 120;
/** Time to find the platform or the entrance on top of the ride itself. */
export const LEAVE_BUFFER = 10;

/** Someone in the group who is not part of a day's shared plan, and why. */
export interface Away { id: string; why: 'not-yet' | 'gone' | 'lands-late' | 'leaves-early'; date?: ISODate; at?: string }
/** notHere: a day before your flight into Japan lands, or after your flight home leaves: nothing to plan */
export interface Window { start: number; end: number; why?: string; away?: Away[]; notHere?: 'before' | 'after'; hops?: Hop[] }
/** A booked flight inside Japan on a day (Haneda → Naha): when it leaves and lands, minutes from midnight, and where. */
export interface Hop { leaves: number; lands: number; from: LatLng; to: LatLng }

/** Less shared time than this on a day and a person is not waited for: the day is planned without them. */
export const MIN_SHARED = 120;

/** The events that bound a trip's days: a flight leg with both ends in Japan (Haneda → Naha) is a hop the day's own
 *  stops plan around, so it neither starts nor ends a day and is never the landing in or the flight home. */
export function windowEvents(b: Booking): BookingEvent[] {
  const evs = localEvents(b);
  if (b.kind !== 'flight') return evs;
  const hop = new Set<BookingEvent>();
  b.events.forEach((e, i) => {
    const a = b.events[i + 1];
    if (e.type === 'depart' && a?.type === 'arrive' && e.pos && a.pos) { hop.add(e); hop.add(a); }
  });
  return evs.filter((e) => !hop.has(e));
}

/** The day's booked flights inside Japan, in the order they fly. */
export function hopsOn(date: ISODate, bookings: Booking[]): Hop[] {
  const hops: Hop[] = [];
  for (const b of bookings) {
    if (b.kind !== 'flight') continue;
    b.events.forEach((e, i) => {
      const a = b.events[i + 1];
      if (e.type === 'depart' && a?.type === 'arrive' && e.pos && a.pos && e.date === date && a.date === date)
        hops.push({ leaves: toMin(e.time), lands: toMin(a.time), from: e.pos, to: a.pos });
    });
  }
  return hops.sort((x, y) => x.leaves - y.leaves);
}

/** The free time on a day for one traveller: 9:00 to 21:00, cut by a landing or a departure flight. */
function oneWindow(date: ISODate, events: BookingEvent[], you = true, from = DAY_START): Window {
  let start = from, end = DAY_END; const why: string[] = [];
  for (const e of events) {
    if (e.date !== date) continue;
    if (e.type === 'arrive') { const s = toMin(e.time) + AFTER_LANDING; if (s > start) { start = s; why.push((you ? 'you land at ' : 'lands at ') + e.time); } }
    if (e.type === 'depart') { const s = toMin(e.time) - BEFORE_FLIGHT; if (s < end) { end = s; why.push((you ? 'your flight leaves at ' : 'flies at ') + e.time); } }
  }
  return { start, end: Math.max(start, end), why: why.join(', ') || undefined };
}

/** The time a day's plan can use.
 *  With no "who's on it" on any flight, every flight is everyone's: the day is cut by every landing and departure.
 *  When flights name who is on them, each person's own day is worked out from their flights, and the shared plan fits
 *  the people who are there: it starts once the last of them is in and ends before the first of them has to fly.
 *  Someone who has not landed yet, has flown home, lands too late or leaves too early to share two hours of the day
 *  is left out of that day, and listed in `away` so the day can say so. */
export function dayWindow(date: ISODate, bookings: Booking[], from = DAY_START): Window {
  const w = boundWindow(date, bookings, from);
  const hops = w.notHere ? [] : hopsOn(date, bookings);
  return hops.length ? { ...w, hops } : w;
}

function boundWindow(date: ISODate, bookings: Booking[], from: number): Window {
  const people = [...new Set(bookings.flatMap((b) => b.who ?? []))];
  if (!people.length) {
    // Before the flight into Japan lands (you are at home or in the air) and after the flight home leaves, there is no
    // day to plan. Only when that flight is the first (or last) thing in Japan: a domestic hop mid-trip cuts nothing.
    const evs = bookings.flatMap(windowEvents);
    const at = (e: BookingEvent) => `${e.date} ${e.time}`;
    const inJapan = [...evs].filter((e) => e.type === 'arrive' || e.type === 'depart').sort((x, y) => at(x).localeCompare(at(y)));
    const first = inJapan[0], last = inJapan[inJapan.length - 1];
    if (first?.type === 'arrive' && date < first.date) return { start: DAY_START, end: DAY_START, why: `before you land (${first.date.slice(8)}/${first.date.slice(5, 7)} ${first.time})`, notHere: 'before' };
    if (last?.type === 'depart' && last !== first && date > last.date) return { start: DAY_START, end: DAY_START, why: 'after your flight home', notHere: 'after' };
    return oneWindow(date, evs, true, from);
  }
  const away: Away[] = [];
  const here: Window[] = [];
  for (const id of people) {
    const evs = bookings.filter((b) => !b.who || b.who.includes(id)).flatMap(windowEvents);
    const at = (e: BookingEvent) => `${e.date} ${e.time}`;
    const lands = evs.filter((e) => e.type === 'arrive').sort((x, y) => at(x).localeCompare(at(y)));
    const firstIn = lands[0];
    const leaves = evs.filter((e) => e.type === 'depart' && (!firstIn || at(e) > at(firstIn))).sort((x, y) => at(x).localeCompare(at(y)));
    const lastOut = leaves[leaves.length - 1];
    if (firstIn && date < firstIn.date) { away.push({ id, why: 'not-yet', date: firstIn.date, at: firstIn.time }); continue; }
    if (lastOut && date > lastOut.date) { away.push({ id, why: 'gone', date: lastOut.date }); continue; }
    const w = oneWindow(date, evs, false, from);
    if (w.start > DAY_END - MIN_SHARED) { away.push({ id, why: 'lands-late', date, at: evs.find((e) => e.type === 'arrive' && e.date === date)?.time }); continue; }
    if (w.end < from + MIN_SHARED) { away.push({ id, why: 'leaves-early', date, at: evs.find((e) => e.type === 'depart' && e.date === date)?.time }); continue; }
    here.push(w);
  }
  if (!here.length) return { start: DAY_START, end: DAY_START, why: 'nobody in the group is here', away };
  const start = Math.max(from, ...here.map((w) => w.start));
  const end = Math.min(DAY_END, ...here.map((w) => w.end));
  const why = [start > from ? `everyone is in by ${toHM(start)}` : '', end < DAY_END ? `the first flight out means wrapping up by ${toHM(end)}` : ''].filter(Boolean).join(', ');
  return { start, end: Math.max(start, end), why: why || undefined, away: away.length ? away : undefined };
}

/** Earliest and latest start a traveller can choose for a day. */
export const START_MIN = 5 * 60, START_MAX = 18 * 60;
/** When a day's plan starts: that day's own time, else the trip's, else 9:00. */
export function dayStartOf(t: Pick<Trip, 'dayStart' | 'dayStarts'>, date: ISODate): number {
  const hm = t.dayStarts?.[date] ?? t.dayStart;
  const m = hm && /^\d{2}:\d{2}$/.test(hm) ? toMin(hm) : DAY_START;
  return Math.min(START_MAX, Math.max(START_MIN, m));
}
/** The time a day's plan can use, with the traveller's chosen start. */
export const tripDayWindow = (t: Pick<Trip, 'bookings' | 'dayStart' | 'dayStarts'>, date: ISODate): Window => dayWindow(date, t.bookings, dayStartOf(t, date));

export const openMin = (p: Place) => (p.open ? toMin(p.open) : 0);
/** When a place closes. Hours that run past midnight (22:00 to 04:30) close the next morning; no hours, no limit. */
export const closeMin = (p: Place) => {
  if (!p.close) return 48 * 60;
  const c = toMin(p.close);
  return p.open && c <= toMin(p.open) ? c + 24 * 60 : c;
};
/** A place for the evening: it opens at 17:00 or later, or stays open past midnight. */
export const nightPlace = (p: Place) => !!p.open && (toMin(p.open) >= 17 * 60 || (!!p.close && toMin(p.close) <= toMin(p.open)));
export const closedOn = (p: Place, date: ISODate) => !!p.closedDays?.includes(weekday(date));

export type Problem = 'closed' | 'too-late' | 'before-open' | 'wrong-day' | 'over-time' | 'last-train';
/** lunch: a 45-minute break planned just before or just after this stop */
export interface Row { place: Place; leg: Leg; arrive: number; start: number; end: number; wait: number; problems: Problem[]; lunch?: 'before' | 'after' }
/** pre: on a move day, the ride to the new hotel first thing (drop the bags, then the day's stops) */
export interface DaySim { date: ISODate; rows: Row[]; back: Leg | null; backAt: number; moveMin: number; yen: number; window: Window; ok: boolean; pre?: { leg: Leg; to: BasePoint; at: number } }

/** A wait this long (for an evening place to open, say) is dead time nobody would stand around for. */
export const LONG_WAIT = 60;
/** A stop that does not work where it is: closed, late, or an hour's wait outside. A note such as "after the last train"
 *  is advice, not trouble. The "This day no longer works" line goes by this too. */
export const troubled = (date: ISODate) => (r: DaySim['rows'][number]): boolean =>
  r.problems.some((x) => !ALERTS.has(x)) || (r.wait >= LONG_WAIT && !nightPlace(r.place) && r.place.fixed?.date !== date);

/** A stop the traveller made for lunch: named "Lunch" ("Lunch", "Lunch · Kichijoji", "Nishiki Market food crawl
 *  (lunch)", "Ramen · lunch"). "After lunch" does not count. A place merely tagged as a food
 *  stop (a morning market) is not one: it only counts as lunch when the day is at it around lunchtime. */
export const isLunchStop = (p: Pick<Place, 'name'>) => /^lunch\b|\(lunch\)|[·:–—-]\s*lunch\b/i.test(p.name.trim());

/** Lunch gets real time in the plan: 45 minutes between 11:30 and 14:00. */
export const LUNCH_FROM = 11 * 60 + 30, LUNCH_TO = 14 * 60, LUNCH_MIN = 45;

/** Where lunch goes around a stop, the first time the day reaches lunchtime: after a stop that ends between 11:30 and
 *  14:00; before one that starts in that window and runs past it; none at a food stop or across a long midday visit
 *  (you eat there), and none for a day that only starts after 14:00. A ticketed time is never moved for lunch. */
export function placeLunch(arrive: number, start: number, p: Place, fixedToday: boolean, lunched: boolean): { start: number; end: number; lunch?: 'before' | 'after'; lunched: boolean } {
  const end = start + p.dur;
  if (lunched) return { start, end, lunched };
  if (p.meal === 'lunch' && end >= LUNCH_FROM && start <= LUNCH_TO) return { start, end, lunched: true };
  if (start <= LUNCH_FROM && end >= LUNCH_TO) return { start, end, lunched: true };
  if (end >= LUNCH_FROM && end <= LUNCH_TO) return { start, end, lunch: 'after', lunched: true };
  if (!fixedToday && start > LUNCH_FROM && start < LUNCH_TO) { const s2 = Math.max(arrive + LUNCH_MIN, start); return { start: s2, end: s2 + p.dur, lunch: 'before', lunched: true }; }
  return { start, end, lunched: start >= LUNCH_TO };
}

/** How long a "TO BOOK" journey takes, from the note's own words in brackets: "(~10:00, 2h30, reserve seats)" is 150
 *  minutes, "(9:00, 50 min)" is 50. A note with no length there keeps the stop's own. */
export function bookedRideMin(name: string, ride = false): number | null {
  if (!ride && !/^\s*to book\b/i.test(name)) return null;
  const inside = /\(([^)]*)\)/.exec(name)?.[1] ?? '';
  const hm = /(?:^|[\s,~])(\d{1,2})\s*h(?:\s*(\d{1,2}))?(?![\d:])/i.exec(inside);
  if (hm) return +hm[1] * 60 + (hm[2] ? +hm[2] : 0);
  const m = /(?:^|[\s,~])(\d{1,3})\s*min\b/i.exec(inside);
  return m ? +m[1] : null;
}
const LOCAL_HOP_MAX = 30;
/** The leg after a booked ride: only the local hop from where the ride lands. The ride's own fare is the booking's, so
 *  the hop never carries a long-distance fare ("express 0 min · ¥5,730" under a booked train), and a hop the ride
 *  covers entirely shows no leg row (but stays a ride on the map). */
export function afterRide(raw: Leg, min: number): Leg {
  // the ride itself is the way there: keep its mode, so the map draws a train and not a walk, with no time or fare
  if (!min) return { ...raw, min: 0, yen: 0, none: true };
  const long = raw.mode === 'express' || raw.mode === 'shinkansen';
  return { ...raw, soft: true, min, mode: long ? 'train' : raw.mode, yen: long || raw.mode === 'road' ? 0 : Math.min(raw.yen, 400) };
}
/** "Ferry A → B (9:00, 50 min)": the arrow and the length say it is a ride even when it is not marked as one. */
const isRide = (p: Place) => p.reservation?.kind === 'ride' || /→|->/.test(p.name);
/** The stop as the day runs it: a booked journey lasts as long as its note says, never less than the stop's own time. */
const asRun = (p: Place): Place => {
  const ride = bookedRideMin(p.name, isRide(p));
  return ride && ride > p.dur ? { ...p, dur: ride } : p;
};

/** Walk the day in order from `base` to `endBase`. Wait for opening time; a fixed ticket waits for its time. Problems are reported, never hidden.
 *  With no `base` the day starts at its first stop; with no `endBase` it ends at its last. */
export function simulateDay(date: ISODate, places: Place[], base: LatLng | null, w: Window, weight: 0 | 1 | 2, allTrain = false, endBase: LatLng | null = base, via: BasePoint | null = null): DaySim {
  const sim = walkDay(date, places, base, w, weight, allTrain, endBase, via, 0);
  if (base || via) return sim;
  // no hotel to leave from: nothing makes the day start early, so start it later rather than wait at a stop that
  // opens later (an evening alley at 17:00), as long as the stops before it still fit their hours and no ticket moves
  const k = sim.rows.findIndex((r) => r.wait > 0);
  if (k <= 0 || sim.rows.slice(0, k).some((r) => r.place.fixed?.date === date)) return sim;
  const later = walkDay(date, places, base, w, weight, allTrain, endBase, via, sim.rows[k].wait);
  const issues = (d: DaySim) => d.rows.reduce((n, r) => n + r.problems.length, 0);
  const waited = (d: DaySim) => d.rows.reduce((n, r) => n + r.wait, 0);
  return issues(later) <= issues(sim) && waited(later) < waited(sim) ? later : sim;
}

/** One pass through the day, starting `delay` minutes after the window opens. */
function walkDay(date: ISODate, places: Place[], base: LatLng | null, w: Window, weight: 0 | 1 | 2, allTrain: boolean, endBase: LatLng | null, via: BasePoint | null, delay: number): DaySim {
  // a day with its own lunch stop eats there: no break of the planner's own on top
  const original = new Map(places.map((p) => [p.id, p.dur]));
  places = places.map(asRun);
  let t = w.start + delay, at: LatLng | null = base, moveMin = 0, yen = 0, lunched = places.some(isLunchStop);
  const rows: Row[] = [];
  // a move day: ride to the new hotel first, drop the bags, and plan the stops from there
  let pre: DaySim['pre'];
  if (via) {
    const l = at ? leg(at, via, weight, allTrain) : NO_LEG;
    t += l.min; moveMin += l.min; yen += l.yen; at = via;
    pre = { leg: l, to: via, at: t };
  }
  // a booked ride that runs longer than its stop already covers that much of the way to the next stop: the stop sits
  // where the ride leaves, so the leg from there would count the same journey twice
  let rideCredit = 0;
  // a stop marked as taking you to the next one (a river boat, a ferry): you are let off there
  let letOff = false;
  // the day's booked flights inside Japan: the first stop on the far side of one is reached by flying, not by a ride
  const hops = [...(w.hops ?? [])];
  for (const p of places) {
    const h = hops[0];
    const flies = !!h && crowKm(p, h.to) < crowKm(p, h.from) && (!at || crowKm(at, h.from) <= crowKm(at, h.to));
    let l: Leg, arrive: number;
    if (flies) {
      // to the airport, the flight, then the ride from where it lands
      hops.shift();
      const toAir = at ? leg(at, h.from, weight, allTrain) : NO_LEG;
      if (rows.length && t + toAir.min > h.leaves - DOMESTIC_CHECKIN) rows[rows.length - 1].problems.push('over-time');
      moveMin += toAir.min; yen += toAir.yen;
      l = leg(h.to, p, weight, allTrain);
      arrive = Math.max(t + toAir.min, h.lands) + l.min;
      rideCredit = 0; letOff = false;
    } else {
      const raw = at ? leg(at, p, weight, allTrain) : NO_LEG;
      // what is left after the ride is the hop from where it lands (a bus, a walk from the pier): never more than half an hour
      l = letOff ? afterRide(raw, 0) : rideCredit ? afterRide(raw, Math.min(LOCAL_HOP_MAX, Math.max(0, raw.min - rideCredit))) : raw;
      const own = original.get(p.id);
      // the length may already be typed as the stop's own time: it is a ride all the same
      rideCredit = own && p.dur > own ? p.dur - own : isRide(p) ? bookedRideMin(p.name, true) ?? 0 : 0;
      arrive = t + l.min;
    }
    letOff = !!p.carries;
    const isFixedToday = !!(p.fixed && p.fixed.date === date);
    let start = isFixedToday ? Math.max(arrive, toMin(p.fixed!.time)) : Math.max(arrive, openMin(p));
    const problems: Problem[] = [];
    if (closedOn(p, date)) problems.push('closed');
    if (p.fixed && (p.fixed.date !== date || arrive > toMin(p.fixed.time))) problems.push('wrong-day');
    if (isFixedToday && start < openMin(p)) problems.push('before-open');
    // For the very first stop of the day, leave base later instead of waiting outside before opening/ticket time.
    if (rows.length === 0 && start > arrive && !via) arrive = start;
    const meal = placeLunch(arrive, start, p, isFixedToday, lunched);
    lunched = meal.lunched; start = meal.start;
    const end = meal.end;
    if (end > closeMin(p)) problems.push('too-late');
    if (pastLastTrain(l, arrive - l.min)) problems.push('last-train');
    const wait = Math.max(0, start - arrive - (meal.lunch === 'before' ? LUNCH_MIN : 0));
    rows.push({ place: p, leg: l, arrive, start, end, wait, problems, ...(meal.lunch ? { lunch: meal.lunch } : {}) });
    moveMin += l.min; yen += l.yen; t = end + (meal.lunch === 'after' ? LUNCH_MIN : 0); at = p;
  }
  const back = places.length && at && endBase ? leg(at, endBase, weight, allTrain) : null;
  if (back) { moveMin += back.min; yen += back.yen; }
  const backAt = t + (back?.min ?? 0);
  // no end of day: only a flight out sets one; a ride back after the last train is a heads-up
  if (rows.length && flightCut(w) && backAt > w.end) rows[rows.length - 1].problems.push('over-time');
  if (rows.length && back && pastLastTrain(back, t)) { const last = rows[rows.length - 1]; if (!last.problems.includes('last-train')) last.problems.push('last-train'); }
  return { date, rows, back, backAt, moveMin, yen, window: w, ok: rows.every((r) => r.problems.every((x) => ALERTS.has(x))), ...(pre ? { pre } : {}) };
}

/** When to set off for stop `i`: the one answer the card, its countdown and the day's list all give. A set time is met
 *  LEAVE_BUFFER minutes early, but never by leaving before the stop in front of it is over. The hop after a booked ride
 *  is a guess and counts for nothing: you are already where you change. */
export function leaveTime(rows: Row[], i: number, date: ISODate, dayStart: number): number {
  const r = rows[i], f = r.place.fixed;
  if (!f || f.date !== date) return r.arrive - (r.leg.none ? 0 : r.leg.min);
  const by = toMin(f.time) - (r.leg.none || r.leg.soft ? 0 : r.leg.min);
  const free = i ? rows[i - 1].end : dayStart;
  return free <= by ? Math.max(by - LEAVE_BUFFER, free) : by - LEAVE_BUFFER;
}

/** A day's travel time split by how you move: walking, and everything else (train, subway, express, shinkansen).
 *  The parts always add up to the day's moving time. */
export function travelSplit(sim: Pick<DaySim, 'rows' | 'back' | 'pre'>): { total: number; transport: number; walk: number } {
  const legs = [...(sim.pre ? [sim.pre.leg] : []), ...sim.rows.map((r) => r.leg), ...(sim.back ? [sim.back] : [])];
  const walk = legs.filter((l) => l.walk).reduce((s, l) => s + l.min, 0);
  const total = legs.reduce((s, l) => s + l.min, 0);
  return { total, transport: total - walk, walk };
}

export const byId = (t: Trip) => new Map(t.places.map((p) => [p.id, p]));
export const baseForDay = (t: Pick<Trip, 'base' | 'dayBases'>, date: ISODate): BasePoint | null => t.dayBases?.[date] ?? t.base ?? null;

export type BasePoint = LatLng & { name: string };

interface HotelStay { name: string; pos: LatLng; checkin: ISODate; checkout: ISODate }
function hotelStays(bookings: Booking[]): HotelStay[] {
  const stays: HotelStay[] = [];
  for (const b of bookings) {
    if (b.kind !== 'hotel') continue;
    const ci = b.events.find((e) => e.type === 'checkin');
    const co = b.events.find((e) => e.type === 'checkout');
    if (!ci || !co) continue;
    const pos = ci.pos ?? co.pos ?? resolveHotelPos(b.title);
    if (!pos) continue;
    stays.push({ name: b.title, pos, checkin: ci.date, checkout: co.date });
  }
  return stays.sort((a, b) => a.checkin.localeCompare(b.checkin));
}

/**
 * Start and end hotel for `date`:
 * - Hotel A (Dec 7–9): Dec 7 & 8 start and end at Hotel A.
 * - Hotel B (Dec 9–11): Dec 9 starts at Hotel A (checkout) and ends at Hotel B (checkin).
 * Falls back to `dayBases` / `trip.base` when no hotel booking covers that day.
 */
/** A day whose stops are mostly this far from its start point is in another city: with no hotel booked there it is
 *  never routed back (a Kyoto day is not a six-hour return trip from Tokyo); it starts at its first stop instead. */
export const FAR_KM = 100;

/** A day nobody is known to be in Japan for: everyone whose flights are booked has not landed yet or has flown home, and
 *  no hotel covers it. Someone with no flight in or out entered does not make it a day to plan on. */
export function outsideStay(t: Pick<Trip, 'bookings'>, date: ISODate): boolean {
  const away = new Set((dayWindow(date, t.bookings).away ?? []).filter((a) => a.why === 'not-yet' || a.why === 'gone').map((a) => a.id));
  if (!away.size || hotelStays(t.bookings).some((s) => s.checkin <= date && date <= s.checkout)) return false;
  const people = [...new Set(t.bookings.flatMap((b) => b.who ?? []))];
  return people.every((id) => away.has(id) || !t.bookings.some((b) => (!b.who || b.who.includes(id)) && b.kind === 'flight' && windowEvents(b).length));
}

type EndpointTrip = Pick<Trip, 'base' | 'dayBases' | 'bookings'> & Partial<Pick<Trip, 'days' | 'places'>>;
export interface Endpoints {
  start: BasePoint | null; end: BasePoint | null;
  /** set when the day is far from its start point and has no hotel there */ far?: true;
  /** the first day in another city: it starts with the train there from the start point */ move?: true;
  /** a move day with the new hotel booked: ride there first, drop the bags, then the day's stops */ via?: BasePoint;
}

const placesOn = (t: EndpointTrip, date: ISODate) => (t.days?.[date] ?? []).map((id) => t.places?.find((p) => p.id === id)).filter((p): p is Place => !!p);
const mostlyFar = (ps: LatLng[], from: LatLng) => ps.length > 0 && ps.filter((p) => crowKm(p, from) > FAR_KM).length * 2 > ps.length;

/** `prevPlaces`: the stops of the day before (Auto-Plan passes the plan it is building; otherwise the trip's own). */
export function dayEndpoints(t: EndpointTrip, date: ISODate, places?: LatLng[], prevPlaces?: LatLng[]): Endpoints {
  const here = places ?? placesOn(t, date);
  const base = baseForDay(t, date);
  const far = !!base && mostlyFar(here, base);
  // the first far day after days at home is the travel day: it starts with the Shinkansen from the start point
  const prev = prevPlaces ?? placesOn(t, addDays(date, -1));
  const move = far && !mostlyFar(prev, base!);
  // no hotel booked for a morning or a night: no ride is worked out to the first stop or back from the last one.
  // The day starts at its first stop and ends at its last (the trip's start area is only a guess at where you sleep).
  const fallback = null;
  const stays = hotelStays(t.bookings);
  if (!stays.length) return { start: null, end: null, ...(far ? { far: true as const } : {}) };
  const overnightPrev = stays.find((s) => s.checkin < date && date <= s.checkout);
  const checkingIn = stays.find((s) => s.checkin === date);
  const stayingTonight = stays.find((s) => s.checkin <= date && date < s.checkout);

  const startStay = overnightPrev ?? checkingIn;
  // checking in to the first hotel in another city: the night before was at the start point, so the day starts there
  const arriving = !overnightPrev && !!checkingIn && !!base && crowKm(checkingIn.pos, base) > FAR_KM;
  // flying between hotels (to or from Okinawa): the planner cannot time a flight, so the day starts at its first stop
  // (the airport, or the landing) with no ride from last night's hotel, and ends at the new one
  const flying = !!checkingIn && !!overnightPrev && overnightPrev !== checkingIn && onOkinawa(overnightPrev.pos) !== onOkinawa(checkingIn.pos);
  const start: BasePoint | null = arriving || flying ? fallback : startStay ? { name: startStay.name, ...startStay.pos } : fallback;
  // moving from one city's hotel to another's (or arriving from the start point): the day goes to the new hotel first
  const fromFar = !flying && checkingIn && overnightPrev && overnightPrev !== checkingIn && crowKm(overnightPrev.pos, checkingIn.pos) > FAR_KM;
  // a day with its own booked ride there (a Shinkansen, a bus, a ferry) gets to the new hotel by that ride, not by one
  // worked out before the day's first stop
  const ownRide = placesOn(t, date).some((p) => p.reservation?.kind === 'ride');
  const via: BasePoint | undefined = checkingIn && fromFar && !ownRide ? { name: checkingIn.name, ...checkingIn.pos } : undefined;
  // after the last check-out there is no hotel to go back to: the day ends at its last stop
  const lastCheckout = !!overnightPrev && overnightPrev.checkout === date && !stayingTonight;
  const endStay = stayingTonight ?? (lastCheckout ? undefined : overnightPrev);
  const end: BasePoint | null = endStay ? { name: endStay.name, ...endStay.pos } : lastCheckout ? null : startStay ? start : fallback;
  void move;
  return { start, end, ...(far && !startStay ? { far: true as const } : {}), ...(via ? { via } : {}) };
}
