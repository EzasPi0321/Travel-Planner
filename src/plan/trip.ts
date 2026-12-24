// Every change to a trip is a pure function here, so the rules can be tested without a screen.
import type { Booking, ISODate, Place, Trip } from '../types';
import { DAY_LABEL_MAX } from '../collab/schema';
import { tripDays, isISO } from '../dates';
import { dayEndpoints, simulateDay, tripDayWindow, troubled, type DaySim } from './schedule';
import { bookingRange } from '../import/toBookings';

/** Where a place is: 'wish', 'unplaced' or a date. */
export function whereIs(t: Trip, id: string): string | null {
  if (t.wishlist.includes(id)) return 'wish';
  if (t.unplaced.includes(id)) return 'unplaced';
  for (const [d, ids] of Object.entries(t.days)) if (ids.includes(id)) return d;
  return null;
}

const stripBucket = (b: NonNullable<Trip['before']>, id: string): NonNullable<Trip['before']> => ({
  wishlist: b.wishlist.filter((x) => x !== id),
  unplaced: b.unplaced.filter((x) => x !== id),
  days: Object.fromEntries(Object.entries(b.days).map(([d, ids]) => [d, ids.filter((x) => x !== id)])),
});

const unpin = (p: Trip['pinned'], id: string) => {
  if (!p || !(id in p)) return p;
  const { [id]: _gone, ...rest } = p; void _gone;
  return Object.keys(rest).length ? rest : undefined;
};

const strip = (t: Trip, id: string): Trip => ({
  ...t,
  pinned: unpin(t.pinned, id),
  wishlist: t.wishlist.filter((x) => x !== id),
  unplaced: t.unplaced.filter((x) => x !== id),
  days: Object.fromEntries(Object.entries(t.days).map(([d, ids]) => [d, ids.filter((x) => x !== id)])),
  before: t.before ? stripBucket(t.before, id) : undefined,
});

export function addPlace(t: Trip, p: Place): Trip {
  if (t.places.some((x) => x.id === p.id)) return whereIs(t, p.id) ? t : { ...t, wishlist: [...t.wishlist, p.id] };
  // a new place waits in the wishlist; the plan for the days is still true, so it stays planned
  return { ...t, places: [...t.places, p], wishlist: [...t.wishlist, p.id] };
}

export function removePlace(t: Trip, id: string): Trip {
  const s = strip(t, id);
  return { ...s, places: s.places.filter((p) => p.id !== id) };
}

export function updatePlace(t: Trip, p: Place): Trip {
  return { ...t, places: t.places.map((x) => (x.id === p.id ? p : x)), planned: false };
}

/** Move a place to a day (at an index) or to the wishlist. A move to a date outside the trip is refused. */
export function movePlace(t: Trip, id: string, to: ISODate | 'wish', index?: number): Trip {
  if (!t.places.some((p) => p.id === id)) return t;
  if (to !== 'wish' && !tripDays(t.start, t.end).includes(to)) return t;
  const s = strip(t, id);
  if (to === 'wish') return { ...s, wishlist: [...s.wishlist, id], planned: false };
  const list = [...(s.days[to] ?? [])];
  list.splice(index === undefined ? list.length : Math.max(0, Math.min(index, list.length)), 0, id);
  // put on a day by hand: the next Auto-Plan keeps it on this day
  return { ...s, days: { ...s.days, [to]: list }, planned: false, pinned: { ...(s.pinned ?? {}), [id]: to } };
}

/** Add a place straight to a day, or to the wishlist. One already on a day is left there. The day's other stops keep
 *  their order; the new one takes the best gap between them, from the `from`th on (today, the stops before it are over). */
export function addPlaceTo(t: Trip, p: Place, to: ISODate | 'wish', from = 0): Trip {
  const added = addPlace(t, p);
  if (to === 'wish' || whereIs(added, p.id) !== 'wish' || !tripDays(t.start, t.end).includes(to)) return added;
  const n = (added.days[to] ?? []).length;
  let best = movePlace(added, p.id, to), low = gapCost(best, to, p.id);
  for (let i = n - 1; i >= Math.min(from, n); i--) {
    const next = movePlace(added, p.id, to, i), cost = gapCost(next, to, p.id);
    const k = cost.findIndex((c, j) => c !== low[j]);
    if (k >= 0 && cost[k] < low[k]) { best = next; low = cost; }
  }
  return best;
}

/** How bad a day is with a new stop where it is, worst first: stops already there that no longer work or wait an hour
 *  (a new idea must not cost a booked evening), the new stop itself, it falling late at night, then time travelling. */
function gapCost(t: Trip, date: ISODate, id: string): number[] {
  const sim = simulateOne(t, date), row = sim.rows.find((r) => r.place.id === id), bad = sim.rows.filter(troubled(date));
  return [bad.filter((r) => r !== row).length, row && bad.includes(row) ? 1 : 0, row && row.end > 23 * 60 ? 1 : 0, sim.moveMin];
}
export { troubled };

/** Whether a day works as well after a change as it did before it: no more stops in trouble. */
export function stillFits(before: Trip, after: Trip, date: ISODate): boolean {
  return simulateOne(after, date).rows.filter(troubled(date)).length <= simulateOne(before, date).rows.filter(troubled(date)).length;
}

/** Name a day ("Kyoto"); a blank name clears it. Names are trimmed to the longest a day may have. */
export function setDayLabel(t: Trip, date: ISODate, label: string | null): Trip {
  const name = (label ?? '').replace(/\s+/g, ' ').trim().slice(0, DAY_LABEL_MAX);
  const labels = { ...(t.dayLabels ?? {}) };
  if (name) labels[date] = name; else delete labels[date];
  const { dayLabels: _old, ...rest } = t; void _old;
  return Object.keys(labels).length ? { ...rest, dayLabels: labels } : rest;
}

/** A note for a whole day; blank clears it. Line breaks are kept, ends trimmed, at most 1000 characters. */
export const DAY_NOTE_MAX = 1000;
export function setDayNote(t: Trip, date: ISODate, note: string | null): Trip {
  const text = (note ?? '').replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, DAY_NOTE_MAX);
  const notes = { ...(t.dayNotes ?? {}) };
  if (text) notes[date] = text; else delete notes[date];
  const { dayNotes: _old, ...rest } = t; void _old;
  return Object.keys(notes).length ? { ...rest, dayNotes: notes } : rest;
}

/** Lock a day so Auto-Plan leaves it as it is, or unlock it. */
export function setDayLock(t: Trip, date: ISODate, on: boolean): Trip {
  const locks = { ...(t.lockedDays ?? {}) };
  if (on) locks[date] = true; else delete locks[date];
  const { lockedDays: _old, ...rest } = t; void _old;
  return Object.keys(locks).length ? { ...rest, lockedDays: locks } : rest;
}

/** When a day starts: one day ("07:30"), or every day with 'all', which also clears each day's own time.
 *  null, or the time days already start, goes back to the usual. */
export function setDayStart(t: Trip, date: ISODate | 'all', at: string | null): Trip {
  const ok = at && /^(0[5-9]|1[0-8]):[0-5]\d$/.test(at) ? at : null;
  if (date === 'all') {
    const { dayStart: _a, dayStarts: _b, ...rest } = t; void _a; void _b;
    return ok && ok !== '09:00' ? { ...rest, dayStart: ok } : rest;
  }
  const starts = { ...(t.dayStarts ?? {}) };
  if (ok && ok !== (t.dayStart ?? '09:00')) starts[date] = ok; else delete starts[date];
  const { dayStarts: _c, ...rest } = t; void _c;
  return Object.keys(starts).length ? { ...rest, dayStarts: starts } : rest;
}

/** Swap two days' plans: their stops (in order), names, notes and start times. A stop with a ticket for its date stays on
 *  that date. Each moved stop is kept on its new day by the next Auto-Plan, as a move by hand is. */
export function swapDays(t: Trip, a: ISODate, b: ISODate): Trip {
  const all = tripDays(t.start, t.end);
  if (a === b || !all.includes(a) || !all.includes(b)) return t;
  const byId = new Map(t.places.map((p) => [p.id, p]));
  const stays = (id: string, d: ISODate) => byId.get(id)?.fixed?.date === d;
  const A = t.days[a] ?? [], B = t.days[b] ?? [];
  const toA = [...A.filter((id) => stays(id, a)), ...B.filter((id) => !stays(id, b))];
  const toB = [...B.filter((id) => stays(id, b)), ...A.filter((id) => !stays(id, a))];
  const pinned = { ...(t.pinned ?? {}) };
  for (const id of toA) if (!stays(id, a)) pinned[id] = a;
  for (const id of toB) if (!stays(id, b)) pinned[id] = b;
  const swapIn = <V,>(rec: Record<ISODate, V> | undefined): Record<ISODate, V> | undefined => {
    if (!rec) return rec;
    const out = { ...rec }; delete out[a]; delete out[b];
    if (rec[b] !== undefined) out[a] = rec[b];
    if (rec[a] !== undefined) out[b] = rec[a];
    return Object.keys(out).length ? out : undefined;
  };
  const days = { ...t.days, [a]: toA, [b]: toB };
  if (!toA.length) delete days[a];
  if (!toB.length) delete days[b];
  const { dayLabels: _l, dayStarts: _s, dayNotes: _n, pinned: _p, lockedDays: _k, ...rest } = t; void _l; void _s; void _n; void _p; void _k;
  // a lock moves with the plan it protects
  const labels = swapIn(t.dayLabels), starts = swapIn(t.dayStarts), notes = swapIn(t.dayNotes), locks = swapIn(t.lockedDays);
  return { ...rest, days, planned: false, ...(Object.keys(pinned).length ? { pinned } : {}), ...(labels ? { dayLabels: labels } : {}), ...(starts ? { dayStarts: starts } : {}), ...(notes ? { dayNotes: notes } : {}), ...(locks ? { lockedDays: locks } : {}) };
}

/** Change dates. Places on days that no longer exist go back to the wishlist, never lost. */
export function setDates(t: Trip, start: ISODate, end: ISODate): Trip {
  if (!isISO(start) || !isISO(end)) return t;
  if (end < start) end = start;
  const keep = new Set(tripDays(start, end));
  const moved: string[] = []; const days: Record<ISODate, string[]> = {};
  for (const [d, ids] of Object.entries(t.days)) { if (keep.has(d)) days[d] = ids; else moved.push(...ids); }
  return {
    ...t,
    start,
    end,
    days,
    wishlist: [...t.wishlist, ...moved.filter((id) => !t.wishlist.includes(id))],
    planned: moved.length ? false : t.planned,
  };
}

/** How many stops leave their day if the trip had these dates (they would go to the wishlist). */
export function stopsLosingTheirDay(t: Trip, start: ISODate, end: ISODate): number {
  const after = setDates(t, start, end);
  return Object.values(t.days).flat().length - Object.values(after.days).flat().length;
}

/** Shift trip dates by moving non-ticketed planned stops along with the new start date.
 *  Timed tickets keep their real calendar date (moving to the wishlist if outside the new range). */
export function shiftTripDates(t: Trip, start: ISODate, end: ISODate): Trip {
  if (!isISO(start) || !isISO(end)) return t;
  if (end < start) end = start;
  const delta = Math.round((Date.parse(`${start}T00:00:00Z`) - Date.parse(`${t.start}T00:00:00Z`)) / 86400000);
  if (delta === 0) return setDates(t, start, end);
  const shiftISO = (d: ISODate) => {
    const dt = new Date(Date.parse(`${d}T00:00:00Z`) + delta * 86400000);
    return dt.toISOString().slice(0, 10);
  };
  const byId = new Map(t.places.map((p) => [p.id, p]));
  const shiftDays = (from: Record<ISODate, string[]>) => {
    const to: Record<ISODate, string[]> = {}; const out: string[] = [];
    for (const [d, ids] of Object.entries(from)) {
      const nd = shiftISO(d);
      for (const id of ids) {
        const p = byId.get(id);
        if (!p?.fixed) (to[nd] ??= []).push(id);
        else if (p.fixed.date >= start && p.fixed.date <= end) (to[p.fixed.date] ??= []).push(id);
        else out.push(id);
      }
    }
    return { to, out };
  };
  const { to: shiftedDays, out: extraWish } = shiftDays(t.days);
  const out = setDates(
    { ...t, start, end, days: shiftedDays, wishlist: [...t.wishlist, ...extraWish.filter((id) => !t.wishlist.includes(id))] },
    start,
    end,
  );
  // a day's name moves with its stops: "Kyoto" stays on the Kyoto day
  const labels = Object.fromEntries(Object.entries(t.dayLabels ?? {}).map(([d, l]) => [shiftISO(d), l]));
  const starts = Object.fromEntries(Object.entries(t.dayStarts ?? {}).map(([d, s]) => [shiftISO(d), s]));
  const notes = Object.fromEntries(Object.entries(t.dayNotes ?? {}).map(([d, s]) => [shiftISO(d), s]));
  const locks = Object.fromEntries(Object.entries(t.lockedDays ?? {}).map(([d, v]) => [shiftISO(d), v])) as Record<ISODate, true>;
  // a stop put on a day by hand stays on that day of the trip, and so does the place a day starts from
  const pinned = Object.fromEntries(Object.entries(t.pinned ?? {}).map(([id, d]) => [id, shiftISO(d)]));
  const bases = Object.fromEntries(Object.entries(t.dayBases ?? {}).map(([d, b]) => [shiftISO(d), b]));
  const old = t.before && shiftDays(t.before.days);
  const { dayLabels: _l, dayStarts: _s, dayNotes: _n, lockedDays: _k, pinned: _p, dayBases: _b, before: _f, ...rest } = out; void _l; void _s; void _n; void _k; void _p; void _b; void _f;
  return { ...rest, planned: t.planned, ...(Object.keys(pinned).length ? { pinned } : {}), ...(Object.keys(bases).length ? { dayBases: bases } : {}),
    ...(old && t.before ? { before: { ...t.before, days: old.to, wishlist: [...t.before.wishlist, ...old.out] } } : {}), ...(Object.keys(labels).length ? { dayLabels: labels } : {}), ...(Object.keys(starts).length ? { dayStarts: starts } : {}), ...(Object.keys(notes).length ? { dayNotes: notes } : {}), ...(Object.keys(locks).length ? { lockedDays: locks } : {}) };
}

/** What a booking covers, one entry per flight or stay: "QF25 2027-03-10", or a hotel's nights. */
function covers(b: Booking): string[] {
  if (b.kind === 'hotel') return [b.events.map((e) => e.date).sort().join(' ')];
  return b.events.filter((e) => e.type === 'depart').map((e) => `${/^[A-Z0-9]{2}\s?\d{1,4}\b/i.exec(e.where)?.[0].replace(/\s/g, '').toUpperCase() ?? e.where} ${e.date}`);
}
/** Is this booking in the list already: the same one, or the same reference for the same flights or nights.
 *  One reference can cover several bookings (a flight out and a flight back), so the reference alone is not enough. */
function alreadyBooked(have: Booking[], b: Booking): boolean {
  if (have.some((x) => x.id === b.id)) return true;
  if (!b.ref) return false;
  const seen = new Set(have.filter((x) => x.kind === b.kind && x.ref === b.ref).flatMap(covers));
  return seen.size > 0 && covers(b).every((c) => seen.has(c));
}

/** The longest trip the day list shows (see tripDays). */
export const MAX_TRIP_DAYS = 30;
export const tripLength = (start: ISODate, end: ISODate) => Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000) + 1;

/** Stretch the dates to fit the bookings. Never past the longest trip the app shows: a booking with a wrong year must
 *  not push every stop off its day, so it stays outside the dates and the plan lists it there. */
function stretchToBookings(t: Trip): { trip: Trip; stretched: string[] } {
  const r = bookingRange(t.bookings); const stretched: string[] = [];
  if (!r) return { trip: t, stretched };
  let { start, end } = t;
  // nothing planned yet and the booking is for other dates: the trip is when the booking says
  if ((r[0] < start || r[1] > end) && !Object.values(t.days).some((ids) => ids.length)
    && tripLength(r[0] < start ? r[0] : start, r[1] > end ? r[1] : end) > MAX_TRIP_DAYS && tripLength(r[0], r[1]) <= MAX_TRIP_DAYS) {
    return { trip: setDates(t, r[0], r[1]), stretched: ['start', 'end'] };
  }
  if (r[0] < start && tripLength(r[0], end) <= MAX_TRIP_DAYS) { start = r[0]; stretched.push('start'); }
  if (r[1] > end && tripLength(start, r[1]) <= MAX_TRIP_DAYS) { end = r[1]; stretched.push('end'); }
  return { trip: stretched.length ? setDates(t, start, end) : t, stretched };
}

/** Add bookings, skip ones already here, stretch the dates to fit. */
export function addBookings(t: Trip, bs: Booking[]): { trip: Trip; skipped: number; stretched: string[] } {
  const bookings = [...t.bookings];
  for (const b of bs) if (!alreadyBooked(bookings, b)) bookings.push(b);
  const added = bookings.length - t.bookings.length;
  return { ...stretchToBookings({ ...t, bookings }), skipped: bs.length - added };
}

/** Replace a booking with its edited version (same id), and stretch the dates to fit it. */
export function updateBooking(t: Trip, b: Booking): { trip: Trip; stretched: string[] } {
  if (!t.bookings.some((x) => x.id === b.id)) return { trip: t, stretched: [] };
  return stretchToBookings({ ...t, bookings: t.bookings.map((x) => (x.id === b.id ? b : x)) });
}

export function removeBooking(t: Trip, id: string): Trip { return { ...t, bookings: t.bookings.filter((b) => b.id !== id) }; }

/** Every day of the trip, simulated in its current order. */
export function simulateTrip(t: Trip, weight: 0 | 1 | 2 = t.weight, allTrain = false): DaySim[] {
  const byId = new Map(t.places.map((p) => [p.id, p]));
  return tripDays(t.start, t.end).map((d) => simulateOne(t, d, weight, allTrain, byId));
}

function simulateOne(t: Trip, d: ISODate, weight: 0 | 1 | 2 = t.weight, allTrain = false, byId = new Map(t.places.map((p) => [p.id, p]))): DaySim {
  const ep = dayEndpoints(t, d);
  return simulateDay(d, (t.days[d] ?? []).map((id) => byId.get(id)!).filter(Boolean), ep.start, tripDayWindow(t, d), weight, allTrain, ep.end, ep.via ?? null);
}

/** The baseline the savings are measured against: the places in their current order
 * (scheduled days in order, then the wishlist split evenly over the days), every leg by train. */
export function baselineTrip(trip: Trip): Trip {
  const t = trip.before ? { ...trip, ...trip.before } : trip;
  const ds = tripDays(t.start, t.end);
  const known = new Set(t.places.map((p) => p.id));
  const days: Record<ISODate, string[]> = Object.fromEntries(ds.map((d) => [d, (t.days[d] ?? []).filter((id) => known.has(id))]));
  const extra = [...t.wishlist, ...t.unplaced].filter((id) => known.has(id));
  if (ds.length) {
    const per = Math.ceil(extra.length / ds.length);
    ds.forEach((d, i) => days[d].push(...extra.slice(i * per, (i + 1) * per)));
  }
  return { ...t, days, wishlist: [], unplaced: [] };
}

/** Subway passes, adult prices in yen (Tokyo Subway Ticket; check current prices before buying). */
export const PASSES = [{ hours: 24, yen: 800 }, { hours: 48, yen: 1200 }, { hours: 72, yen: 1500 }];

export interface PassAdvice { payg: number; best: { label: string; yen: number }; save: number }
/** Pay-as-you-go against one pass on the most expensive run of consecutive days. Per person. */
export function passAdvice(dailyFares: number[]): PassAdvice {
  const payg = dailyFares.reduce((s, x) => s + x, 0);
  let best = { label: 'Pay as you go with an IC card (Suica or PASMO)', yen: payg };
  for (const p of PASSES) {
    const n = p.hours / 24;
    for (let i = 0; i + n <= Math.max(n, dailyFares.length); i++) {
      const covered = dailyFares.slice(i, i + n).reduce((s, x) => s + x, 0);
      const total = payg - covered + p.yen;
      if (total < best.yen) best = { label: `Tokyo Subway ${p.hours}-hour Ticket (¥${p.yen.toLocaleString()})`, yen: total };
    }
  }
  return { payg, best, save: payg - best.yen };
}

export interface Summary { moveMin: number; walkMin: number; transportMin: number; yen: number; baseMove: number; baseYen: number; savedMin: number; savedYen: number; walks: number; legs: number; pass: PassAdvice; tokyoOnly: boolean; travellers: number }
const isTokyoArea = (lat: number, lng: number) => lat >= 35.5 && lat <= 35.85 && lng >= 139.5 && lng <= 139.95;

/** Minutes and yen for the whole group against the baseline. The pass only covers Tokyo subway rides, so it is advice only for Tokyo trips. */
export function summarize(t: Trip, weight: 0 | 1 | 2 = t.weight): Summary {
  const sims = simulateTrip(t, weight);
  const base = simulateTrip(baselineTrip(t), weight, true);
  const moveMin = sims.reduce((s, d) => s + d.moveMin, 0), yen = sims.reduce((s, d) => s + d.yen, 0);
  const baseMove = base.reduce((s, d) => s + d.moveMin, 0), baseYen = base.reduce((s, d) => s + d.yen, 0);
  const legsAll = sims.flatMap((d) => [...(d.pre ? [d.pre.leg] : []), ...d.rows.map((r) => r.leg), ...(d.back ? [d.back] : [])]);
  const scheduled = sims.flatMap((d) => d.rows.map((r) => r.place));
  const tokyoOnly = tripDays(t.start, t.end).every((d) => {
    const ep = dayEndpoints(t, d);
    return [ep.start, ep.end].every((x) => !x || isTokyoArea(x.lat, x.lng));
  }) && scheduled.every((p) => isTokyoArea(p.lat, p.lng));
  return {
    moveMin, walkMin: legsAll.filter((l) => l.walk).reduce((m, l) => m + l.min, 0),
    transportMin: legsAll.filter((l) => !l.walk).reduce((m, l) => m + l.min, 0),
    yen: yen * t.travellers, baseMove, baseYen: baseYen * t.travellers,
    savedMin: baseMove - moveMin, savedYen: (baseYen - yen) * t.travellers,
    walks: legsAll.filter((l) => l.walk).length, legs: legsAll.length,
    // IC card and subway passes cover city rides only: Shinkansen and limited express tickets are bought separately
    pass: passAdvice(sims.map((d) => [...(d.pre ? [d.pre.leg] : []), ...d.rows.map((r) => r.leg), ...(d.back ? [d.back] : [])].filter((l) => l.mode === 'train').reduce((s, l) => s + l.yen, 0))), tokyoOnly, travellers: t.travellers,
  };
}
