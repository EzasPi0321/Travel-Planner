// Group trips: every edit travels as a small change, applied in order on the server.
// Pure functions only, shared by the browser and the sync server, so both agree on what a change does.
import type { Booking, ISODate, LatLng, Place, Trip } from '../types';
import { addBookings, removeBooking, setDates } from '../plan/trip';

export interface Member { id: string; name: string; color: string; joinedAt: string }
export interface Comment { id: string; placeId: string; author: string; text: string; at: string }
export interface Todo { id: string; text: string; done: boolean; addedBy: string; doneBy?: string }
export interface SharedExpense { id: string; what: string; amount: number; currency: 'JPY' | 'AUD' | 'USD'; paidBy: string; split: string[]; date: string }

/** Where a place sits: a day, the wishlist, or the did-not-fit list. */
export type Bucket = ISODate | 'wish' | 'unplaced';

export type Change =
  | { kind: 'join'; member: Member }
  | { kind: 'profile'; member: Member }
  | { kind: 'addPlace'; place: Place }
  | { kind: 'updatePlace'; place: Place }
  | { kind: 'removePlace'; id: string }
  /** put these places, in this order, in a bucket; places already there but not listed keep their place after them */
  | { kind: 'arrange'; bucket: Bucket; ids: string[] }
  | { kind: 'setDates'; start: ISODate; end: ISODate }
  | { kind: 'meta'; patch: Partial<Pick<Trip, 'name' | 'travellers' | 'weight' | 'planned' | 'unplacedWhy' | 'before' | 'base' | 'dayBases'>> }
  | { kind: 'addBookings'; bookings: Booking[] }
  | { kind: 'removeBooking'; id: string }
  | { kind: 'vote'; placeId: string; on: boolean }
  | { kind: 'comment'; comment: Comment }
  | { kind: 'removeComment'; id: string }
  | { kind: 'addExpense'; expense: SharedExpense }
  | { kind: 'removeExpense'; id: string }
  | { kind: 'rates'; rates: Partial<Record<'AUD' | 'USD', number>> }
  | { kind: 'addTodo'; todo: Pick<Todo, 'id' | 'text'> }
  | { kind: 'setTodo'; id: string; done: boolean }
  | { kind: 'removeTodo'; id: string };

export interface Envelope { id: string; author: string; at: string; change: Change }

export interface SharedState {
  trip: Trip;
  members: Member[];
  /** member ids who voted for each place */
  votes: Record<string, string[]>;
  comments: Comment[];
  /** which member added each place */
  addedBy: Record<string, string>;
  expenses: SharedExpense[];
  rates: Record<'JPY' | 'AUD' | 'USD', number>;
  /** the shared "Before you go" checklist */
  todos: Todo[];
  /** one per applied change */
  version: number;
  /** ids of every applied change, so a change sent twice is applied once */
  applied: string[];
  /** the latest changes, newest last, for the activity list */
  recent: Envelope[];
}

export const RECENT_MAX = 60;

export function startShared(trip: Trip): SharedState {
  return { trip: normalize(trip), members: [], votes: {}, comments: [], addedBy: {}, expenses: [], rates: { JPY: 1, AUD: 98, USD: 150 }, todos: [], version: 0, applied: [], recent: [] };
}

/** Every place in exactly one bucket, no unknown ids, every day inside the trip. Never loses a place. */
export function normalize(t: Trip): Trip {
  const known = new Set(t.places.map((p) => p.id));
  const seen = new Set<string>();
  const keep = (ids: string[]) => ids.filter((id) => known.has(id) && !seen.has(id) && (seen.add(id), true));
  const days: Record<ISODate, string[]> = {};
  for (const d of Object.keys(t.days).sort()) {
    if (d < t.start || d > t.end) continue; // setDates moves these to the wishlist before normalize is called
    days[d] = keep(t.days[d]);
  }
  const wishlist = keep(t.wishlist);
  const unplaced = keep(t.unplaced);
  for (const p of t.places) if (!seen.has(p.id)) { wishlist.push(p.id); seen.add(p.id); }
  return { ...t, days, wishlist, unplaced };
}

function arrange(t: Trip, bucket: Bucket, ids: string[]): Trip {
  const known = new Set(t.places.map((p) => p.id));
  const listed = ids.filter((id, i) => known.has(id) && ids.indexOf(id) === i);
  if (bucket !== 'wish' && bucket !== 'unplaced' && (bucket < t.start || bucket > t.end)) return t;
  const strip = (xs: string[]) => xs.filter((id) => !listed.includes(id));
  const days = Object.fromEntries(Object.entries(t.days).map(([d, xs]) => [d, strip(xs)]));
  let wishlist = strip(t.wishlist), unplaced = strip(t.unplaced);
  const current = bucket === 'wish' ? wishlist : bucket === 'unplaced' ? unplaced : days[bucket] ?? [];
  const next = [...listed, ...current];
  if (bucket === 'wish') wishlist = next; else if (bucket === 'unplaced') unplaced = next; else days[bucket] = next;
  return { ...t, days, wishlist, unplaced };
}

/** Apply one change. A change whose id was already applied, or whose author never joined, changes nothing. */
export function applyChange(s: SharedState, e: Envelope): SharedState {
  if (s.applied.includes(e.id)) return s;
  const c = e.change;
  const isMember = s.members.some((m) => m.id === e.author);
  if (c.kind !== 'join' && !isMember) return s;
  let next: SharedState = { ...s };
  const t = s.trip;
  switch (c.kind) {
    case 'join':
      if (c.member.id !== e.author) return s;
      next.members = s.members.some((m) => m.id === c.member.id) ? s.members : [...s.members, c.member];
      break;
    case 'profile':
      if (c.member.id !== e.author) return s;
      next.members = s.members.map((m) => (m.id === c.member.id ? { ...m, name: c.member.name, color: c.member.color } : m));
      break;
    case 'addPlace':
      if (t.places.some((p) => p.id === c.place.id)) return s;
      next.trip = { ...t, places: [...t.places, c.place], wishlist: [...t.wishlist, c.place.id] };
      next.addedBy = { ...s.addedBy, [c.place.id]: e.author };
      break;
    case 'updatePlace':
      if (!t.places.some((p) => p.id === c.place.id)) return s;
      next.trip = { ...t, places: t.places.map((p) => (p.id === c.place.id ? c.place : p)) };
      break;
    case 'removePlace': {
      if (!t.places.some((p) => p.id === c.id)) return s;
      next.trip = { ...t, places: t.places.filter((p) => p.id !== c.id) };
      const { [c.id]: _gone, ...votes } = s.votes; void _gone;
      next.votes = votes;
      next.comments = s.comments.filter((x) => x.placeId !== c.id);
      break;
    }
    case 'arrange': next.trip = arrange(t, c.bucket, c.ids); break;
    case 'setDates': next.trip = setDates(t, c.start, c.end); break;
    case 'meta': next.trip = { ...t, ...c.patch }; break;
    case 'addBookings': next.trip = addBookings(t, c.bookings).trip; break;
    case 'removeBooking': next.trip = removeBooking(t, c.id); break;
    case 'vote': {
      if (!t.places.some((p) => p.id === c.placeId)) return s;
      const cur = (s.votes[c.placeId] ?? []).filter((id) => id !== e.author);
      next.votes = { ...s.votes, [c.placeId]: c.on ? [...cur, e.author] : cur };
      break;
    }
    case 'comment':
      if (!t.places.some((p) => p.id === c.comment.placeId) || s.comments.some((x) => x.id === c.comment.id)) return s;
      next.comments = [...s.comments, { ...c.comment, author: e.author, text: c.comment.text.slice(0, 500) }];
      break;
    case 'removeComment':
      next.comments = s.comments.filter((x) => !(x.id === c.id && x.author === e.author));
      break;
    case 'addExpense':
      if (s.expenses.some((x) => x.id === c.expense.id)) return s;
      next.expenses = [...s.expenses, c.expense];
      break;
    case 'removeExpense': next.expenses = s.expenses.filter((x) => x.id !== c.id); break;
    case 'rates': next.rates = { ...s.rates, ...c.rates }; break;
    case 'addTodo': {
      const todos = s.todos ?? [];
      const text = c.todo.text.trim().slice(0, 120);
      if (!text || todos.some((x) => x.id === c.todo.id)) return s;
      next.todos = [...todos, { id: c.todo.id, text, done: false, addedBy: e.author }];
      break;
    }
    case 'setTodo': {
      const todos = s.todos ?? [];
      if (!todos.some((x) => x.id === c.id)) return s;
      next.todos = todos.map((x) => (x.id === c.id ? { ...x, done: c.done, doneBy: c.done ? e.author : undefined } : x));
      break;
    }
    case 'removeTodo': next.todos = (s.todos ?? []).filter((x) => x.id !== c.id); break;
  }
  next.trip = normalize(next.trip);
  next.version = s.version + 1;
  next.applied = [...s.applied, e.id];
  next.recent = [...s.recent, e].slice(-RECENT_MAX);
  return next;
}

export const applyAll = (s: SharedState, es: Envelope[]) => es.reduce(applyChange, s);

/** Where each place sits. */
function buckets(t: Trip): Map<Bucket, string[]> {
  const m = new Map<Bucket, string[]>();
  for (const [d, ids] of Object.entries(t.days)) m.set(d, ids);
  m.set('wish', t.wishlist); m.set('unplaced', t.unplaced);
  return m;
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The changes that turn trip `a` into trip `b`: how every existing edit in the app becomes shareable. */
export function diffTrips(a: Trip, b: Trip): Change[] {
  const out: Change[] = [];
  if (a.start !== b.start || a.end !== b.end) out.push({ kind: 'setDates', start: b.start, end: b.end });
  const aIds = new Map(a.places.map((p) => [p.id, p]));
  const bIds = new Map(b.places.map((p) => [p.id, p]));
  for (const p of b.places) { const old = aIds.get(p.id); if (!old) out.push({ kind: 'addPlace', place: p }); else if (!same(old, p)) out.push({ kind: 'updatePlace', place: p }); }
  for (const p of a.places) if (!bIds.has(p.id)) out.push({ kind: 'removePlace', id: p.id });
  const ab = buckets(a), bb = buckets(b);
  for (const [k, ids] of bb) if (!same(ab.get(k) ?? [], ids) && ids.length) out.push({ kind: 'arrange', bucket: k, ids });
  const keys = ['name', 'travellers', 'weight', 'planned', 'unplacedWhy', 'before', 'base', 'dayBases'] as const;
  const patch: Record<string, unknown> = {};
  for (const k of keys) if (!same(a[k], b[k])) patch[k] = b[k];
  if (Object.keys(patch).length) out.push({ kind: 'meta', patch: patch as Extract<Change, { kind: 'meta' }>['patch'] });
  const aB = new Set(a.bookings.map((x) => x.id)), bB = new Set(b.bookings.map((x) => x.id));
  const added = b.bookings.filter((x) => !aB.has(x.id));
  if (added.length) out.push({ kind: 'addBookings', bookings: added });
  for (const x of a.bookings) if (!bB.has(x.id)) out.push({ kind: 'removeBooking', id: x.id });
  return out;
}

let seq = 0;
export const changeId = () => `c-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}-${(seq++).toString(36)}`;
export const envelope = (author: string, change: Change): Envelope => ({ id: changeId(), author, at: new Date().toISOString(), change });

/** Member colours, chosen to read on white and to differ from the day colours. */
export const MEMBER_COLORS = ['#DB2777', '#EA580C', '#0D9488', '#7C3AED', '#CA8A04', '#0284C7', '#65A30D', '#475569'];
export type { LatLng };
