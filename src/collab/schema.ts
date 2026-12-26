// What a change may contain. The server checks every change against this before it applies it, and applyChange
// refuses anything that fails it, so one bad change (a client bug, an old app version, a hostile member) can never
// put a place with no position, an unknown field or a whole new trip into the group.
import { z } from 'zod';
import { fmtDay } from '../dates';

const id = z.string().min(1).max(80);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
/** a start time a traveller may pick: 05:00 to 18:00 */
const hhmm = z.string().regex(/^(0[5-9]|1[0-8]):[0-5]\d$/);
const hm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const lat = z.number().min(-90).max(90);
const lng = z.number().min(-180).max(180);
const text = (n: number) => z.string().max(n);
const bucket = z.union([isoDate, z.literal('wish'), z.literal('unplaced')]);
/** a traveller not in the app: guest-1 … guest-60 */
const guest = z.string().regex(/^guest-([1-9]|[1-5]\d|60)$/);
const named = z.object({ lat, lng, name: z.string().min(1).max(120) });

/** The longest name a stop can have: the edit sheet refuses a longer one so it is never dropped without a word. */
export const NAME_MAX = 120;
/** The longest name a day can have. The name box, a change and a whole trip all use this one limit: when a longer name
 *  got in, the trip could not be shared, and moving that day in a group lost its name. */
export const DAY_LABEL_MAX = 80;

const placeFields = {
  name: z.string().trim().min(1).max(NAME_MAX),
  city: text(80).optional(),
  area: text(80).optional(),
  dur: z.number().min(5).max(24 * 60), // a stop shorter than 5 minutes is a typo, and 0 broke the day's timing
  open: hm.optional(),
  close: hm.optional(),
  closedDays: z.array(z.number().int().min(0).max(6)).max(7).optional(),
  closedNote: text(200).optional(),
  meal: z.enum(['lunch', 'dinner']).optional(),
  morning: z.boolean().optional(),
  fee: z.number().min(0).max(1_000_000).optional(),
  custom: z.boolean().optional(),
  fixed: z.object({ date: isoDate, time: hm }).optional(),
  booked: z.boolean().optional(),
  reservation: z.object({
    kind: z.enum(['ticket', 'meal', 'ride']),
    status: z.enum(['todo', 'booked']),
    ref: text(80).optional(),
    pin: text(20).optional(),
    opens: text(80).optional(),
    note: text(200).optional(),
    url: text(400).regex(/^https?:\/\/\S+$/i).optional(),
  }).strict().optional(),
  carries: z.boolean().optional(),
  lat,
  lng,
};
export const placeSchema = z.object({ id, ...placeFields });
/** the optional fields a patch may clear */
export const CLEARABLE = ['city', 'area', 'open', 'close', 'closedDays', 'closedNote', 'meal', 'morning', 'fee', 'custom', 'fixed', 'booked', 'reservation', 'carries'] as const;

const bookingSchema = z.object({
  id,
  kind: z.enum(['flight', 'hotel']),
  title: z.string().min(1).max(200),
  ref: text(80).optional(),
  price: text(80).optional(),
  detail: text(500).optional(),
  address: text(160).optional(),
  addressJa: text(160).optional(),
  pin: text(20).optional(),
  events: z.array(z.object({ type: z.enum(['arrive', 'depart', 'checkin', 'checkout']), date: isoDate, time: hm, where: text(120), pos: z.object({ lat, lng }).optional(), terminal: text(20).optional() })).max(20),
  who: z.array(id).min(1).max(30).optional(),
});

export const memberSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]{2,40}$/i),
  name: z.string().trim().min(1).max(40),
  color: z.string().regex(/^#[0-9a-f]{6}$/i),
  joinedAt: text(40),
});

const expenseSchema = z.object({ id, what: z.string().trim().min(1).max(120), amount: z.number().positive().max(100_000_000), currency: z.enum(['JPY', 'AUD', 'USD']), paidBy: text(40), split: z.array(text(40)).min(1).max(30), date: isoDate,
  fx: z.object({ aud: z.number().nonnegative().max(10_000_000), rate: z.number().positive().max(100_000), on: text(10), live: z.boolean() }).strict().optional(), paid: z.literal(true).optional() });

const idList = z.array(id).max(500);
/** the trip fields a `meta` change may set: never places, days, bookings or dates (those have their own changes) */
const metaPatch = z.object({
  name: z.string().trim().min(1).max(80),
  travellers: z.number().int().min(1).max(30),
  weight: z.union([z.literal(0), z.literal(1), z.literal(2)]),
  planned: z.boolean(),
  unplacedWhy: z.record(id, text(300)).nullable(),
  before: z.object({ days: z.record(isoDate, idList), wishlist: idList, unplaced: idList }).nullable(),
  // null clears an optional field (applyChange deletes it): no start location, no per-day bases
  base: named.nullable(),
  dayBases: z.record(isoDate, named).nullable(),
  cities: z.array(z.string().trim().min(1).max(60)).max(20).nullable(),
  pinned: z.record(id, isoDate).nullable(),
  dayStart: hhmm.nullable(),
  notInterested: z.array(z.object({ name: z.string().trim().min(1).max(120), city: text(80).optional(), kind: text(40).optional(), reason: text(60).optional() }).strict()).max(300).nullable(),
}).partial().strict();

export const changeSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('join'), member: memberSchema }),
  z.object({ kind: z.literal('profile'), member: memberSchema }),
  z.object({ kind: z.literal('addPlace'), place: placeSchema }),
  z.object({ kind: z.literal('updatePlace'), place: placeSchema }),
  z.object({ kind: z.literal('patchPlace'), id, patch: z.object(placeFields).partial().strict(), unset: z.array(z.enum(CLEARABLE)).max(CLEARABLE.length).optional() }),
  z.object({ kind: z.literal('removePlace'), id }),
  z.object({ kind: z.literal('move'), id, to: bucket, index: z.number().int().min(0).max(500) }),
  z.object({ kind: z.literal('arrange'), bucket, ids: idList }),
  z.object({ kind: z.literal('setDates'), start: isoDate, end: isoDate }).refine((c) => c.start <= c.end),
  z.object({ kind: z.literal('meta'), patch: metaPatch }),
  z.object({ kind: z.literal('addBookings'), bookings: z.array(bookingSchema).min(1).max(20) }),
  z.object({ kind: z.literal('removeBooking'), id }),
  // an edited flight or stay; who is on it has its own change below, so the two edits never undo each other
  z.object({ kind: z.literal('updateBooking'), booking: bookingSchema.omit({ who: true }) }),
  // who is on a flight; null means everyone
  z.object({ kind: z.literal('bookingWho'), id, who: z.array(id).min(1).max(30).nullable() }),
  z.object({ kind: z.literal('vote'), placeId: id, on: z.boolean() }),
  z.object({ kind: z.literal('comment'), comment: z.object({ id, placeId: id, author: text(40), text: z.string().trim().min(1).max(500), at: text(40) }) }),
  z.object({ kind: z.literal('removeComment'), id }),
  z.object({ kind: z.literal('addExpense'), expense: expenseSchema }),
  z.object({ kind: z.literal('updateExpense'), expense: expenseSchema }),
  z.object({ kind: z.literal('removeExpense'), id }),
  /** a cost logged offline at the fallback rate gets that day's published rate once the device is back online */
  z.object({ kind: z.literal('dayStart'), date: isoDate, at: hhmm.nullable() }).strict(),
  z.object({ kind: z.literal('dayNote'), date: isoDate, note: z.string().max(1000).nullable() }).strict(),
  z.object({ kind: z.literal('dayLock'), date: isoDate, on: z.boolean() }).strict(),
  z.object({ kind: z.literal('dayLabel'), date: isoDate, label: z.string().trim().min(1).max(DAY_LABEL_MAX).nullable() }).strict(),
  z.object({ kind: z.literal('expenseFx'), id, fx: z.object({ aud: z.number().nonnegative().max(10_000_000), rate: z.number().positive().max(100_000), on: text(10), live: z.literal(true) }).strict() }),
  z.object({ kind: z.literal('rates'), rates: z.object({ AUD: z.number().positive().max(100_000), USD: z.number().positive().max(100_000) }).partial().strict() }),
  z.object({ kind: z.literal('addTodo'), todo: z.object({ id, text: z.string().trim().min(1).max(120), back: z.object({ index: z.number().int().min(0).max(10_000), done: z.boolean(), addedBy: id, doneBy: id.optional() }).optional() }) }),
  z.object({ kind: z.literal('setTodo'), id, done: z.boolean() }),
  z.object({ kind: z.literal('removeTodo'), id }),
  z.object({ kind: z.literal('datePoll'), dates: z.array(isoDate).max(60) }),
  z.object({ kind: z.literal('setAdmin'), id, on: z.boolean() }),
  z.object({ kind: z.literal('removeMember'), id }),
  z.object({ kind: z.literal('guestName'), id: guest, name: z.string().trim().min(1).max(20).nullable() }).strict(),
  z.object({ kind: z.literal('claimGuest'), id: guest }).strict(),
]);

/** A whole trip, as a phone sends it to start a group trip or to save a solo one. Every field has its type checked, so
 *  a hand-made trip cannot put markup where the app expects a number (travellers, a fee) and reach a page that way.
 *  A little looser than a change (a stop of 0 minutes from an old version is kept); unknown fields are dropped. */
const wholePlace = placeSchema.extend({ dur: z.number().min(0).max(24 * 60) });
const dayIds = z.record(isoDate, idList);
/** a start location; older trips also kept its city */
const namedBase = named.extend({ city: text(80).optional() });
export const tripSchema = z.object({
  version: z.literal(1),
  name: z.string().max(120),
  start: isoDate,
  end: isoDate,
  travellers: z.number().int().min(1).max(60),
  places: z.array(wholePlace).max(2000),
  days: dayIds,
  wishlist: idList.max(2000),
  unplaced: idList.max(2000),
  unplacedWhy: z.record(id, text(300)).optional(),
  bookings: z.array(bookingSchema).max(500),
  base: namedBase.optional(),
  dayBases: z.record(isoDate, namedBase).optional(),
  weight: z.union([z.literal(0), z.literal(1), z.literal(2)]),
  planned: z.boolean(),
  cities: z.array(z.string().trim().min(1).max(60)).max(20).optional(),
  notInterested: z.array(z.object({ name: z.string().trim().min(1).max(120), city: text(80).optional(), kind: text(40).optional(), reason: text(60).optional() })).max(300).optional(),
  pinned: z.record(id, isoDate).optional(),
  dayLabels: z.record(isoDate, text(DAY_LABEL_MAX)).optional(),
  dayNotes: z.record(isoDate, text(1000)).optional(),
  dayStart: hm.optional(),
  dayStarts: z.record(isoDate, hm).optional(),
  lockedDays: z.record(isoDate, z.literal(true)).optional(),
  before: z.object({ days: dayIds, wishlist: idList.max(2000), unplaced: idList.max(2000) }).optional(),
}).refine((t) => t.start <= t.end);

/** The trip with unknown fields dropped, or null when a field has the wrong type or size. */
export function checkTrip(t: unknown) {
  const r = tripSchema.safeParse(t);
  return r.success ? (r.data as import('../types').Trip) : null;
}

/** Why checkTrip refused a trip, in words the person sharing it can act on: which day, place or booking to look at. */
export function tripProblem(t: unknown): string {
  const r = tripSchema.safeParse(t);
  if (r.success) return '';
  if (!t || typeof t !== 'object') return 'Missing valid trip';
  const issue = r.error.issues[0], [part, key] = issue.path;
  const long = issue.code === 'too_big';
  const trip = t as { places?: { name?: unknown }[]; bookings?: { title?: unknown }[] };
  const called = (x: unknown) => (typeof x === 'string' && x.trim() ? `“${x.trim().slice(0, 60)}”` : '');
  if (part === 'dayLabels' && long) return `The name of ${fmtDay(String(key))} is too long. Shorten it to ${DAY_LABEL_MAX} characters or fewer, then try again.`;
  if (part === 'dayNotes' && long) return `The note on ${fmtDay(String(key))} is too long. Shorten it, then try again.`;
  if (part === 'places' && typeof key === 'number') return `Something is wrong with the place ${called(trip.places?.[key]?.name) || `number ${key + 1}`}. Edit or remove it, then try again.`;
  if (part === 'bookings' && typeof key === 'number') return `Something is wrong with the booking ${called(trip.bookings?.[key]?.title) || `number ${key + 1}`}. Edit or remove it, then try again.`;
  return 'Missing valid trip';
}

export const envelopeSchema = z.object({ id, author: z.string().min(1).max(40), at: text(40), change: changeSchema });

/** The change as it may be applied, with unknown fields dropped, or null when it breaks a rule. */
export function checkChange(c: unknown) {
  const r = changeSchema.safeParse(c);
  return r.success ? r.data : null;
}
export function checkEnvelope(e: unknown) {
  const r = envelopeSchema.safeParse(e);
  return r.success ? r.data : null;
}
