// Group trips: every edit travels as a small change, applied in order on the server.
// Pure functions only, shared by the browser and the sync server, so both agree on what a change does.
import type { Booking, ISODate, LatLng, Place, Trip } from '../types';
import { checkChange } from './schema';
import { addBookings, removeBooking, setDates, setDayLabel, setDayLock, setDayNote, setDayStart } from '../plan/trip';

export interface Member { id: string; name: string; color: string; joinedAt: string }
export interface Comment { id: string; placeId: string; author: string; text: string; at: string }
export interface Todo { id: string; text: string; done: boolean; addedBy: string; doneBy?: string }
export interface SharedExpense { id: string; what: string; amount: number; currency: 'JPY' | 'AUD' | 'USD'; paidBy: string; split: string[]; date: string; fx?: { aud: number; rate: number; on: string; live: boolean }; paid?: true }

/** Where a place sits: a day, the wishlist, or the did-not-fit list. */
export type Bucket = ISODate | 'wish' | 'unplaced';

export type Change =
  | { kind: 'join'; member: Member }
  | { kind: 'profile'; member: Member }
  | { kind: 'addPlace'; place: Place }
  | { kind: 'updatePlace'; place: Place }
  /** set some fields of a place and clear others: two friends editing different fields both keep their edit */
  | { kind: 'patchPlace'; id: string; patch: Partial<Omit<Place, 'id'>>; unset?: string[] }
  /** put one place in a bucket at a position: a move never touches the other places in that bucket */
  | { kind: 'move'; id: string; to: Bucket; index: number }
  | { kind: 'removePlace'; id: string }
  /** put these places, in this order, in a bucket; places already there but not listed keep their place after them */
  | { kind: 'arrange'; bucket: Bucket; ids: string[] }
  | { kind: 'setDates'; start: ISODate; end: ISODate }
  /** trip settings; null clears an optional one */
  | { kind: 'meta'; patch: { [K in 'name' | 'travellers' | 'weight' | 'planned' | 'unplacedWhy' | 'before' | 'base' | 'dayBases' | 'cities' | 'notInterested' | 'pinned' | 'dayStart']?: Trip[K] | null } }
  /** name a day ("Kyoto"), or null to clear it: one day at a time, so two friends naming different days both keep theirs */
  | { kind: 'dayLabel'; date: ISODate; label: string | null }
  /** when one day starts ("07:30"), or null for the trip's usual time */
  | { kind: 'dayStart'; date: ISODate; at: string | null }
  /** a note for one day, or null to clear it */
  | { kind: 'dayNote'; date: ISODate; note: string | null }
  /** lock a day so Auto-Plan leaves it as it is */
  | { kind: 'dayLock'; date: ISODate; on: boolean }
  | { kind: 'addBookings'; bookings: Booking[] }
  | { kind: 'removeBooking'; id: string }
  /** an edited flight or stay (same id). Who is on it is not part of this: see bookingWho */
  | { kind: 'updateBooking'; booking: Omit<Booking, 'who'> }
  | { kind: 'vote'; placeId: string; on: boolean }
  | { kind: 'comment'; comment: Comment }
  | { kind: 'removeComment'; id: string }
  | { kind: 'addExpense'; expense: SharedExpense }
  /** an edited cost (same id) */
  | { kind: 'updateExpense'; expense: SharedExpense }
  | { kind: 'removeExpense'; id: string }
  /** the published rate for a cost that was logged offline: replaces the fallback rate, never a published one */
  | { kind: 'expenseFx'; id: string; fx: NonNullable<SharedExpense['fx']> }
  | { kind: 'rates'; rates: Partial<Record<'AUD' | 'USD', number>> }
  | { kind: 'addTodo'; todo: Pick<Todo, 'id' | 'text'> & { /** put back with Undo: where it was, and as it was */ back?: { index: number } & Pick<Todo, 'done' | 'addedBy' | 'doneBy'> } }
  | { kind: 'setTodo'; id: string; done: boolean }
  | { kind: 'removeTodo'; id: string }
  | { kind: 'datePoll'; dates: ISODate[] }
  /** who is on a booking (a flight); null means everyone */
  | { kind: 'bookingWho'; id: string; who: string[] | null }
  /** admins only: give or take admin rights (a trip always keeps at least one admin) */
  | { kind: 'setAdmin'; id: string; on: boolean }
  /** admins only: take a member out of the trip; their changes and a rejoin under that profile are refused from then on */
  | { kind: 'removeMember'; id: string }
  /** a traveller not in the app (guest-1, guest-2…): any member may name them; null goes back to "Guest 1" */
  | { kind: 'guestName'; id: string; name: string | null }
  /** the author says a guest was them: the guest's costs become the author's, once */
  | { kind: 'claimGuest'; id: string };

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
  /** memberId -> ISO dates they are available */
  datePoll?: Record<string, ISODate[]>;
  /** one per applied change */
  version: number;
  /** ids of every applied change, so a change sent twice is applied once */
  applied: string[];
  /** the latest changes, newest last, for the activity list */
  recent: Envelope[];
  /** member ids with admin rights; when unset, the person who started the trip (see adminsOf) */
  admins?: string[];
  /** members an admin took out of the trip: kept in members so their costs still settle, but they can no longer edit */
  removed?: string[];
  /** travellers not in the app, by guest id: the name the group gave them, and who took over their costs */
  guests?: Record<string, { name?: string; claimedBy?: string }>;
}

/** What a guest is called: the name the group gave them, or "Guest 1". */
export const guestName = (s: Pick<SharedState, 'guests'>, id: string) => s.guests?.[id]?.name ?? `Guest ${id.slice(6)}`;
/** The guests the trip has room for: travellers beyond the members, numbered guest-1, guest-2…, skipping any guest
 *  someone already said was them, so the names and costs of the others never shift when a friend joins. */
export function guestIds(s: Pick<SharedState, 'guests' | 'members' | 'removed'>, travellers: number): string[] {
  const n = Math.max(0, travellers - activeMembers(s).length);
  const out: string[] = [];
  for (let i = 1; out.length < n && i <= 60; i++) if (!s.guests?.[`guest-${i}`]?.claimedBy) out.push(`guest-${i}`);
  return out;
}

/** The trip's admins: the stored list, or for a trip from before admins existed, the person who started it
 *  (the first member after the forwarded-email member). */
export function adminsOf(s: Pick<SharedState, 'admins' | 'members' | 'removed'>): string[] {
  if (s.admins?.length) return s.admins;
  const first = s.members.find((m) => m.id !== 'email' && !s.removed?.includes(m.id));
  return first ? [first.id] : [];
}
/** Members who can still take part: everyone but the forwarded-email member and anyone removed. */
export const activeMembers = (s: Pick<SharedState, 'members' | 'removed'>) => s.members.filter((m) => m.id !== 'email' && !s.removed?.includes(m.id));

export const RECENT_MAX = 60;

export function startShared(trip: Trip): SharedState {
  return { trip: normalize(trip), members: [], votes: {}, comments: [], addedBy: {}, expenses: [], rates: { JPY: 1, AUD: 98, USD: 150 }, todos: [], datePoll: {}, version: 0, applied: [], recent: [] };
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
  const c = checkChange(e.change) as Change | null;
  if (!c) return s; // breaks a rule in schema.ts: refused, never stored
  // a removed member can no longer change anything, nor join again under the same profile
  if (s.removed?.includes(e.author)) return s;
  const isMember = s.members.some((m) => m.id === e.author);
  if (c.kind !== 'join' && !isMember) return s;
  let next: SharedState = { ...s };
  const t = s.trip;
  switch (c.kind) {
    case 'join':
      if (c.member.id !== e.author || s.members.some((m) => m.id === c.member.id)) return s;
      next.members = [...s.members, c.member];
      break;
    case 'setAdmin': {
      const admins = adminsOf(s);
      if (!admins.includes(e.author) || !activeMembers(s).some((m) => m.id === c.id)) return s;
      const nextAdmins = c.on ? [...new Set([...admins, c.id])] : admins.filter((x) => x !== c.id);
      if (!nextAdmins.length) return s; // never leave a trip with no admin
      next.admins = nextAdmins;
      break;
    }
    case 'removeMember': {
      const admins = adminsOf(s);
      if (!admins.includes(e.author) || c.id === e.author || !activeMembers(s).some((m) => m.id === c.id)) return s;
      next.admins = admins.filter((x) => x !== c.id);
      next.removed = [...(s.removed ?? []), c.id];
      break;
    }
    case 'guestName': {
      const cur = s.guests?.[c.id];
      if (cur?.claimedBy) return s;
      const { name: _n, ...rest } = cur ?? {}; void _n;
      next.guests = { ...(s.guests ?? {}), [c.id]: c.name ? { ...rest, name: c.name } : rest };
      break;
    }
    case 'claimGuest': {
      if (s.guests?.[c.id]?.claimedBy) return s;
      const me = e.author;
      next.expenses = s.expenses.map((x) => {
        if (x.paidBy !== c.id && !x.split.includes(c.id)) return x;
        return { ...x, paidBy: x.paidBy === c.id ? me : x.paidBy, split: [...new Set(x.split.map((id) => (id === c.id ? me : id)))] };
      });
      next.guests = { ...(s.guests ?? {}), [c.id]: { ...(s.guests?.[c.id] ?? {}), claimedBy: me } };
      break;
    }
    case 'profile':
      if (c.member.id !== e.author) return s;
      next.members = s.members.map((m) => (m.id === c.member.id ? { ...m, name: c.member.name, color: c.member.color } : m));
      break;
    case 'addPlace':
      if (t.places.some((p) => p.id === c.place.id)) return s;
      next.trip = { ...t, places: [...t.places, c.place], wishlist: [...t.wishlist, c.place.id] };
      if (!(c.place.id in s.addedBy)) next.addedBy = { ...s.addedBy, [c.place.id]: e.author };
      break;
    case 'updatePlace':
      if (!t.places.some((p) => p.id === c.place.id)) return s;
      next.trip = { ...t, places: t.places.map((p) => (p.id === c.place.id ? c.place : p)) };
      break;
    case 'patchPlace': {
      if (!t.places.some((p) => p.id === c.id)) return s;
      next.trip = { ...t, places: t.places.map((p) => {
        if (p.id !== c.id) return p;
        const q: Record<string, unknown> = { ...p, ...c.patch };
        for (const k of c.unset ?? []) delete q[k];
        return q as unknown as Place;
      }) };
      break;
    }
    case 'move': {
      if (!t.places.some((p) => p.id === c.id)) return s;
      if (c.to !== 'wish' && c.to !== 'unplaced' && (c.to < t.start || c.to > t.end)) return s;
      next.trip = moveTo(t, c.id, c.to, c.index);
      break;
    }
    case 'removePlace': {
      if (!t.places.some((p) => p.id === c.id)) return s;
      // votes and comments stay with the id, hidden while the place is gone, so Undo brings them back
      next.trip = { ...t, places: t.places.filter((p) => p.id !== c.id) };
      next.addedBy = { ...s.addedBy, [c.id]: s.addedBy[c.id] ?? '' }; // '' = nobody: a starter place stays uncredited if it comes back
      break;
    }
    case 'arrange': next.trip = arrange(t, c.bucket, c.ids); break;
    case 'setDates': next.trip = setDates(t, c.start, c.end); break;
    case 'meta': {
      const q: Record<string, unknown> = { ...t };
      for (const [k, v] of Object.entries(c.patch)) { if (v === null) delete q[k]; else q[k] = v; }
      next.trip = q as unknown as Trip;
      break;
    }
    case 'dayLabel': next.trip = setDayLabel(t, c.date, c.label); break;
    case 'dayStart': next.trip = setDayStart(t, c.date, c.at); break;
    case 'dayNote': next.trip = setDayNote(t, c.date, c.note); break;
    case 'dayLock': next.trip = setDayLock(t, c.date, c.on); break;
    case 'addBookings': next.trip = addBookings(t, c.bookings).trip; break;
    case 'removeBooking': next.trip = removeBooking(t, c.id); break;
    case 'updateBooking': {
      const old = t.bookings.find((b) => b.id === c.booking.id);
      if (!old || old.kind !== c.booking.kind) return s;
      next.trip = { ...t, bookings: t.bookings.map((b) => (b === old ? { ...c.booking, ...(old.who ? { who: old.who } : {}) } : b)) };
      break;
    }
    case 'bookingWho': {
      if (!t.bookings.some((b) => b.id === c.id)) return s;
      next.trip = { ...t, bookings: t.bookings.map((b) => { if (b.id !== c.id) return b; const { who: _w, ...rest } = b; void _w; return c.who ? { ...rest, who: c.who } : rest; }) };
      break;
    }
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
    case 'updateExpense':
      if (!s.expenses.some((x) => x.id === c.expense.id)) return s;
      next.expenses = s.expenses.map((x) => (x.id === c.expense.id ? c.expense : x));
      break;
    case 'removeExpense': next.expenses = s.expenses.filter((x) => x.id !== c.id); break;
    case 'expenseFx': {
      const x = s.expenses.find((e) => e.id === c.id);
      if (!x || !x.fx || x.fx.live) return s;
      next.expenses = s.expenses.map((e) => (e.id === c.id ? { ...e, fx: c.fx } : e));
      break;
    }
    case 'rates': next.rates = { ...s.rates, ...c.rates }; break;
    case 'addTodo': {
      const todos = s.todos ?? [];
      const text = c.todo.text.trim().slice(0, 120);
      if (!text || todos.some((x) => x.id === c.todo.id)) return s;
      const { back } = c.todo;
      const todo: Todo = back
        ? { id: c.todo.id, text, done: back.done, addedBy: back.addedBy, ...(back.done && back.doneBy ? { doneBy: back.doneBy } : {}) }
        : { id: c.todo.id, text, done: false, addedBy: e.author };
      const at = back ? back.index : todos.length;
      next.todos = [...todos.slice(0, at), todo, ...todos.slice(at)];
      break;
    }
    case 'setTodo': {
      const todos = s.todos ?? [];
      if (!todos.some((x) => x.id === c.id)) return s;
      next.todos = todos.map((x) => (x.id === c.id ? { ...x, done: c.done, doneBy: c.done ? e.author : undefined } : x));
      break;
    }
    case 'removeTodo': next.todos = (s.todos ?? []).filter((x) => x.id !== c.id); break;
    case 'datePoll': {
      const unique = [...new Set(c.dates)].sort();
      next.datePoll = { ...(s.datePoll ?? {}), [e.author]: unique };
      break;
    }
  }
  next.trip = normalize(next.trip);
  next.version = s.version + 1;
  next.applied = [...s.applied, e.id];
  next.recent = [...s.recent, e].slice(-RECENT_MAX);
  return next;
}

export const applyAll = (s: SharedState, es: Envelope[]) => es.reduce(applyChange, s);

/** Apply changes in order, and say which ones did nothing: `done` were applied before (sent twice), `stale` no longer
 *  fit the trip (an edit to a stop a friend has removed). Neither will ever apply, so the sender must stop resending. */
export function applyNoting(s: SharedState, es: Envelope[]): { state: SharedState; done: string[]; stale: string[] } {
  const done: string[] = [], stale: string[] = [];
  const state = es.reduce((cur, e) => {
    const next = applyChange(cur, e);
    if (next === cur) (cur.applied.includes(e.id) ? done : stale).push(e.id);
    return next;
  }, s);
  return { state, done, stale };
}

/** How many applied ids a phone is sent. The server keeps them all, so a change sent twice is still caught there. */
export const APPLIED_SENT = 400;
/** The state as it travels: the list of every change ever made grows for ever, so only its newest part is sent. */
export const forPhone = (s: SharedState): SharedState => (s.applied.length > APPLIED_SENT ? { ...s, applied: s.applied.slice(-APPLIED_SENT) } : s);

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** The same fields with the same values, in any order (a form may write them in another order than the server). */
const sameFields = (a: object, b: object) => {
  const sorted = (x: unknown): unknown => (Array.isArray(x) ? x.map(sorted) : x && typeof x === 'object'
    ? Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined).sort(([m], [n]) => (m < n ? -1 : 1)).map(([k, v]) => [k, sorted(v)])) : x);
  return same(sorted(a), sorted(b));
};

/** Take a place out of wherever it is and put it in a bucket at a position. */
function moveTo(t: Trip, id: string, to: Bucket, index: number): Trip {
  const out = (xs: string[]) => xs.filter((x) => x !== id);
  const days = Object.fromEntries(Object.entries(t.days).map(([d, xs]) => [d, out(xs)]));
  let wishlist = out(t.wishlist), unplaced = out(t.unplaced);
  const put = (xs: string[]) => { const ys = [...xs]; ys.splice(Math.min(index, ys.length), 0, id); return ys; };
  if (to === 'wish') wishlist = put(wishlist); else if (to === 'unplaced') unplaced = put(unplaced); else days[to] = put(days[to] ?? []);
  return { ...t, days, wishlist, unplaced };
}

/** The places already in a bucket that can stay put: the longest run of them that is already in the wanted order. */
function stayers(have: string[], want: string[]): Set<string> {
  const pos = new Map(have.map((id, i) => [id, i]));
  const seq = want.filter((id) => pos.has(id));
  // longest increasing subsequence of their current positions (n is small: one day's stops)
  const len: number[] = [], prev: number[] = [];
  seq.forEach((id, i) => {
    len[i] = 1; prev[i] = -1;
    for (let j = 0; j < i; j++) if (pos.get(seq[j])! < pos.get(id)! && len[j] + 1 > len[i]) { len[i] = len[j] + 1; prev[i] = j; }
  });
  let best = -1;
  len.forEach((l, i) => { if (best < 0 || l > len[best]) best = i; });
  const keep = new Set<string>();
  for (let i = best; i >= 0; i = prev[i]) keep.add(seq[i]);
  return keep;
}

const META_KEYS = ['name', 'travellers', 'weight', 'planned', 'unplacedWhy', 'before', 'base', 'dayBases', 'cities', 'notInterested', 'pinned', 'dayStart'] as const;

/** The changes that turn trip `a` into trip `b`: how every existing edit in the app becomes shareable.
 *  Places move one at a time and edits send only the fields that changed, so a friend's edit made at the
 *  same moment on another part of the trip is never overwritten. */
export function diffTrips(a: Trip, b: Trip): Change[] {
  const out: Change[] = [];
  // what the receiver will have after each change, so the moves below are computed against that
  let cur = a;
  if (a.start !== b.start || a.end !== b.end) { out.push({ kind: 'setDates', start: b.start, end: b.end }); cur = setDates(cur, b.start, b.end); }
  const aIds = new Map(a.places.map((p) => [p.id, p]));
  const bIds = new Set(b.places.map((p) => p.id));
  for (const p of b.places) {
    const old = aIds.get(p.id);
    if (!old) { out.push({ kind: 'addPlace', place: p }); cur = { ...cur, places: [...cur.places, p], wishlist: [...cur.wishlist, p.id] }; continue; }
    if (same(old, p)) continue;
    const patch: Record<string, unknown> = {}; const unset: string[] = [];
    for (const k of new Set([...Object.keys(old), ...Object.keys(p)]) as Set<keyof Place>) {
      if (k === 'id' || same(old[k], p[k])) continue;
      if (p[k] === undefined) unset.push(k); else patch[k] = p[k];
    }
    out.push({ kind: 'patchPlace', id: p.id, patch: patch as Partial<Omit<Place, 'id'>>, ...(unset.length ? { unset } : {}) });
  }
  for (const p of a.places) if (!bIds.has(p.id)) { out.push({ kind: 'removePlace', id: p.id }); cur = { ...cur, places: cur.places.filter((x) => x.id !== p.id) }; }
  cur = normalize(cur);
  // Send a move only for the places this person actually moved: a place that came from another bucket, or that
  // changed order within its bucket. Every other place is left alone, so a friend's move made at the same moment
  // (which this person's view has not seen yet) is never undone by a stale order.
  const want = [...Object.keys(b.days).sort().map((d) => [d, b.days[d]] as const), ['wish', b.wishlist] as const, ['unplaced', b.unplaced] as const];
  const bucket = (t: Trip, k: Bucket) => (k === 'wish' ? t.wishlist : k === 'unplaced' ? t.unplaced : t.days[k] ?? []);
  for (const [k, ids] of want) {
    const keep = stayers(bucket(cur, k), ids);
    ids.forEach((id, i) => {
      if (keep.has(id)) return;
      const have = bucket(cur, k).filter((x) => x !== id);
      const index = i === 0 ? 0 : have.indexOf(ids[i - 1]) + 1;
      out.push({ kind: 'move', id, to: k, index });
      cur = moveTo(cur, id, k, index);
    });
  }
  const patch: Record<string, unknown> = {};
  for (const k of META_KEYS) if (!same(cur[k], b[k])) patch[k] = b[k] === undefined ? null : b[k];
  if (Object.keys(patch).length) out.push({ kind: 'meta', patch: patch as Extract<Change, { kind: 'meta' }>['patch'] });
  const la = cur.dayLabels ?? {}, lb = b.dayLabels ?? {};
  for (const d of new Set([...Object.keys(la), ...Object.keys(lb)])) if ((la[d] ?? null) !== (lb[d] ?? null)) out.push({ kind: 'dayLabel', date: d, label: lb[d] ?? null });
  const sa = cur.dayStarts ?? {}, sb = b.dayStarts ?? {};
  for (const d of new Set([...Object.keys(sa), ...Object.keys(sb)])) if ((sa[d] ?? null) !== (sb[d] ?? null)) out.push({ kind: 'dayStart', date: d, at: sb[d] ?? null });
  const ka = cur.lockedDays ?? {}, kb = b.lockedDays ?? {};
  for (const d of new Set([...Object.keys(ka), ...Object.keys(kb)])) if (!!ka[d] !== !!kb[d]) out.push({ kind: 'dayLock', date: d, on: !!kb[d] });
  const na = cur.dayNotes ?? {}, nb = b.dayNotes ?? {};
  for (const d of new Set([...Object.keys(na), ...Object.keys(nb)])) if ((na[d] ?? null) !== (nb[d] ?? null)) out.push({ kind: 'dayNote', date: d, note: nb[d] ?? null });
  const aB = new Set(a.bookings.map((x) => x.id)), bB = new Set(b.bookings.map((x) => x.id));
  // removals first: a booking put back under its old id must not look like a copy of the one it replaces
  for (const x of a.bookings) if (!bB.has(x.id)) out.push({ kind: 'removeBooking', id: x.id });
  const added = b.bookings.filter((x) => !aB.has(x.id));
  // twenty at a time, the most one change may carry
  for (let i = 0; i < added.length; i += 20) out.push({ kind: 'addBookings', bookings: added.slice(i, i + 20) });
  // a booking that both have: what it says, and who is on it
  for (const y of b.bookings) {
    const x = a.bookings.find((z) => z.id === y.id);
    if (!x) continue;
    const { who: _x, ...was } = x, { who: _y, ...now } = y; void _x; void _y;
    if (!sameFields(was, now)) out.push({ kind: 'updateBooking', booking: now });
    if (!same(x.who ?? null, y.who ?? null)) out.push({ kind: 'bookingWho', id: y.id, who: y.who?.length ? y.who : null });
  }
  return out;
}

const LOCAL: Member = { id: 'this-device', name: 'This device', color: '#000000', joinedAt: '' };
/** Apply changes to a trip on this device, the same way the group server does. Undo uses it to reverse one action
 *  on top of whatever friends did since. */
export function applyTripChanges(t: Trip, cs: Change[]): Trip {
  return applyAll({ ...startShared(t), members: [LOCAL] }, cs.map((c) => envelope(LOCAL.id, c))).trip;
}

let seq = 0;
export const changeId = () => `c-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}-${(seq++).toString(36)}`;
export const envelope = (author: string, change: Change): Envelope => ({ id: changeId(), author, at: new Date().toISOString(), change });

/** Member colours, chosen to read on white and to differ from the day colours. */
export const MEMBER_COLORS = ['#C71E6B', '#C2410C', '#0F766E', '#7C3AED', '#A16207', '#0369A1', '#4D7C0F', '#475569'];
/** The first set was too light for white letters. People who picked from it keep their colour, a shade darker. */
const DARKER: Record<string, string> = { '#DB2777': '#C71E6B', '#EA580C': '#C2410C', '#0D9488': '#0F766E', '#CA8A04': '#A16207', '#0284C7': '#0369A1', '#65A30D': '#4D7C0F' };
export const memberColor = (c: string) => DARKER[c.toUpperCase()] ?? c;
/** what a screen reader says for each colour */
export const COLOR_NAMES: Record<string, string> = { '#C71E6B': 'Pink', '#C2410C': 'Orange', '#0F766E': 'Teal', '#7C3AED': 'Purple', '#A16207': 'Gold', '#0369A1': 'Blue', '#4D7C0F': 'Green', '#475569': 'Slate' };
export type { LatLng };

/** Find the best contiguous date window of exact length `targetDays` from a group's availability poll.
 *  Scores by total member-days (`sumCount`), then minimum member availability on any day (`minCount`), then earliest start.
 *  When `allowedDates` is provided, only dates inside that set are considered. */
export function bestDateWindow(
  poll: Record<string, ISODate[]>,
  targetDays = 3,
  allowedDates?: Set<ISODate>,
): { start: ISODate; end: ISODate; dates: ISODate[]; minCount: number; sumCount: number } | null {
  const counts = new Map<ISODate, number>();
  for (const dates of Object.values(poll)) {
    for (const d of new Set(dates)) {
      if (allowedDates && !allowedDates.has(d)) continue;
      counts.set(d, (counts.get(d) ?? 0) + 1);
    }
  }
  const all = [...counts.keys()].sort();
  if (!all.length) return null;

  const runs: ISODate[][] = [];
  for (const d of all) {
    const prev = runs[runs.length - 1];
    if (prev) {
      const lastMs = Date.parse(`${prev[prev.length - 1]}T00:00:00Z`);
      const curMs = Date.parse(`${d}T00:00:00Z`);
      if (Math.round((curMs - lastMs) / 86400000) === 1) {
        prev.push(d);
        continue;
      }
    }
    runs.push([d]);
  }

  const len = Math.max(1, targetDays);
  let best: { start: ISODate; end: ISODate; dates: ISODate[]; minCount: number; sumCount: number } | null = null;
  const pickBetter = (cand: { start: ISODate; end: ISODate; dates: ISODate[]; minCount: number; sumCount: number }) => {
    if (!best) { best = cand; return; }
    if (cand.sumCount !== best.sumCount) { if (cand.sumCount > best.sumCount) best = cand; return; }
    if (cand.minCount !== best.minCount) { if (cand.minCount > best.minCount) best = cand; return; }
    if (cand.start < best.start) best = cand;
  };

  for (const run of runs) {
    if (run.length < len) continue;
    for (let i = 0; i <= run.length - len; i++) {
      const slice = run.slice(i, i + len);
      const cs = slice.map((d) => counts.get(d) ?? 0);
      pickBetter({ start: slice[0], end: slice[slice.length - 1], dates: slice, minCount: Math.min(...cs), sumCount: cs.reduce((a, b) => a + b, 0) });
    }
  }
  return best;
}
