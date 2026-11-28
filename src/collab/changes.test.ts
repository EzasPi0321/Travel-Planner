// Properties of the group-trip change log (sampled, seeded). Rows in verify/ledger.tsv point at these tests by name.
import { describe, expect, it } from 'vitest';
import type { Trip } from '../types';
import { applyAll, applyChange, applyTripChanges, bestDateWindow, diffTrips, envelope, normalize, startShared, type Bucket, type Envelope, type Member } from './changes';
import { addBookings, addPlace, movePlace, removeBooking, removePlace, setDates } from '../plan/trip';
import { autoPlan, applyPlan, poolOf } from '../plan/autoplan';
import { seedTrip, emptyTrip } from '../data/seed';
import { CATALOGUE } from '../data/places';

const rng = (seed: number) => () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const member = (id: string): Member => ({ id, name: id, color: '#000000', joinedAt: '2026-11-28T00:00:00Z' });
const joined = (t: Trip, ids: string[]) => applyAll(startShared(t), ids.map((id) => envelope(id, { kind: 'join', member: member(id) })));
const everyPlaceOnce = (t: Trip) => {
  const all = [...Object.values(t.days).flat(), ...t.wishlist, ...t.unplaced];
  return all.length === new Set(all).size && all.length === t.places.length && t.places.every((p) => all.includes(p.id));
};

/** One random edit a member might make on their own copy, expressed the way the app does: as a new trip, then diffed. */
function randomEdit(t: Trip, r: () => number, who: string): Envelope[] { return edit(t, r, who).es; }
function edit(t: Trip, r: () => number, who: string): { es: Envelope[]; next: Trip | null } {
  const ids = t.places.map((p) => p.id);
  const days = Object.keys(t.days).length ? Object.keys(t.days) : [t.start];
  const pick = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)];
  const k = r();
  let next = t;
  if (k < 0.3) { const c = pick(CATALOGUE); next = addPlace(t, { ...c, id: `${c.id}-${who}-${Math.floor(r() * 1e6)}` }); }
  else if (k < 0.5 && ids.length) next = movePlace(t, pick(ids), r() < 0.2 ? 'wish' : pick(days), Math.floor(r() * 4));
  else if (k < 0.6 && ids.length) next = removePlace(t, pick(ids));
  else if (k < 0.7) next = applyPlan(t, autoPlan(t, 1), 1);
  else if (k < 0.75) next = setDates(t, t.start, pick([t.end, '2026-12-10', '2026-12-08']));
  else if (k < 0.8) next = t.bookings.length && r() < 0.5 ? removeBooking(t, pick(t.bookings).id)
    : addBookings(t, [{ id: `bk-${who}-${Math.floor(r() * 1e9)}`, kind: 'hotel', title: 'Hotel', events: [{ type: 'checkin', date: t.start, time: '15:00', where: 'Shinjuku' }] }]).trip;
  else if (k < 0.9 && ids.length) return { es: [envelope(who, { kind: 'vote', placeId: pick(ids), on: r() < 0.7 })], next: null };
  else if (ids.length) return { es: [envelope(who, { kind: 'comment', comment: { id: `cm-${who}-${Math.floor(r() * 1e9)}`, placeId: pick(ids), author: who, text: 'looks good', at: '' } })], next: null };
  return { es: diffTrips(t, next).map((c) => envelope(who, c)), next };
}

describe('group trip change log (sampled)', () => {
  it('C1 diffing an edit and applying the changes gives the edited trip', () => {
    const r = rng(11);
    for (let n = 0; n < 300; n++) {
      let s = joined(seedTrip(), ['aki']);
      for (let step = 0; step < 6; step++) {
        const { es, next } = edit(s.trip, r, 'aki');
        s = applyAll(s, es);
        if (!next) continue;
        // the app's own edit functions give the reference: the changes must rebuild exactly that trip
        const ref = normalize(next);
        const full = (d: Record<string, string[]>) => Object.fromEntries(Object.entries(d).filter(([, v]) => v.length)); // an empty day and a missing day mean the same
        expect(full(s.trip.days), `trip ${n} step ${step}`).toEqual(full(ref.days));
        expect(s.trip.wishlist).toEqual(ref.wishlist);
        expect(s.trip.unplaced).toEqual(ref.unplaced);
        expect(s.trip.places).toEqual(ref.places);
        expect([s.trip.start, s.trip.end, s.trip.planned]).toEqual([ref.start, ref.end, ref.planned]);
        expect(s.trip.bookings.map((b) => b.id), `trip ${n} step ${step} bookings`).toEqual(ref.bookings.map((b) => b.id));
        expect(everyPlaceOnce(s.trip)).toBe(true);
      }
    }
  });

  it('C2 edits from several members arriving in any order: no place lost or doubled, votes at most one per member', () => {
    const r = rng(22);
    for (let n = 0; n < 200; n++) {
      const who = ['aki', 'ben', 'chloe', 'dev'].slice(0, 2 + Math.floor(r() * 3));
      let server = joined(r() < 0.5 ? seedTrip() : emptyTrip(new Date(2026, 11, 7)), who);
      const added = new Set<string>(), removed = new Set<string>();
      for (let round = 0; round < 5; round++) {
        // each member edits their own (possibly stale) copy, then all changes arrive interleaved
        const batches = who.map((w) => randomEdit(server.trip, r, w));
        for (const b of batches) for (const e of b) {
          if (e.change.kind === 'addPlace') added.add(e.change.place.id);
          if (e.change.kind === 'removePlace') removed.add(e.change.id);
        }
        const arriving = batches.flat().sort(() => r() - 0.5);
        server = applyAll(server, arriving);
      }
      const have = new Set(server.trip.places.map((p) => p.id));
      for (const id of added) if (!removed.has(id)) expect(have.has(id), `trip ${n}: ${id} lost`).toBe(true);
      expect(everyPlaceOnce(server.trip), `trip ${n}`).toBe(true);
      for (const vs of Object.values(server.votes)) expect(vs.length).toBe(new Set(vs).size);
    }
  });

  it('C3 a change sent twice is applied once, and the version counts applied changes', () => {
    const s0 = joined(seedTrip(), ['aki']);
    const e = envelope('aki', { kind: 'addPlace', place: { ...CATALOGUE[5], id: 'twice' } });
    const s1 = applyChange(applyChange(s0, e), e);
    expect(s1.trip.places.filter((p) => p.id === 'twice')).toHaveLength(1);
    expect(s1.version).toBe(s0.version + 1);
    // any change, resent at any later point (a retry after a dropped reply), changes nothing
    const r = rng(33);
    for (let n = 0; n < 150; n++) {
      const log: Envelope[] = ['aki', 'ben'].map((id) => envelope(id, { kind: 'join', member: member(id) }));
      let s = applyAll(startShared(seedTrip()), log);
      for (let i = 0; i < 10; i++) { const es = randomEdit(s.trip, r, r() < 0.5 ? 'aki' : 'ben'); log.push(...es); s = applyAll(s, es); }
      const withRetries = log.flatMap((e, i) => (r() < 0.4 ? [e, log[Math.floor(r() * (i + 1))]] : [e]));
      const t = applyAll(startShared(seedTrip()), withRetries);
      expect([t.trip, t.votes, t.comments, t.version], `log ${n}`).toEqual([s.trip, s.votes, s.comments, s.version]);
    }
  });

  it('C4 replaying the log from the start gives the same trip on every device', () => {
    const r = rng(44);
    for (let n = 0; n < 100; n++) {
      const start = seedTrip();
      const log: Envelope[] = ['aki', 'ben'].map((id) => envelope(id, { kind: 'join', member: member(id) }));
      let s = applyAll(startShared(start), log);
      for (let i = 0; i < 8; i++) { const es = randomEdit(s.trip, r, r() < 0.5 ? 'aki' : 'ben'); log.push(...es); s = applyAll(s, es); }
      const replay = applyAll(startShared(start), log);
      expect(replay.trip).toEqual(s.trip);
      expect(replay.votes).toEqual(s.votes);
      expect(replay.version).toBe(s.version);
    }
  });

  it('C5 a change from someone who never joined changes nothing', () => {
    const s0 = joined(seedTrip(), ['aki']);
    const s1 = applyChange(s0, envelope('stranger', { kind: 'removePlace', id: s0.trip.places[0].id }));
    expect(s1).toBe(s0);
  });

  it('C6 the plan from Auto-Plan survives a friend adding a place at the same time', () => {
    const t = seedTrip();
    let s = joined(t, ['aki', 'ben']);
    const plan = diffTrips(t, applyPlan(t, autoPlan(t, 1), 1)).map((c) => envelope('aki', c));
    const add = diffTrips(t, addPlace(t, { ...CATALOGUE.find((p) => p.id === 'ghibli')!, id: 'ghibli-ben' })).map((c) => envelope('ben', c));
    s = applyAll(s, [...add, ...plan]);
    expect(s.trip.places.some((p) => p.id === 'ghibli-ben')).toBe(true);
    expect(poolOf(s.trip)).toHaveLength(t.places.length + 1);
    expect(Object.values(s.trip.days).flat().length).toBeGreaterThan(5);
  });
});

describe('group costs and checklist', () => {
  it('C7 costs and checklist items are credited to whoever made them, and a stranger cannot add one', () => {
    let s = joined(seedTrip(), ['aki', 'ben']);
    s = applyAll(s, [
      envelope('aki', { kind: 'addExpense', expense: { id: 'x1', what: 'Ramen', amount: 2400, currency: 'JPY', paidBy: 'aki', split: ['aki', 'ben'], date: '2026-12-07' } }),
      envelope('ben', { kind: 'addTodo', todo: { id: 't1', text: 'Suica on phone' } }),
      envelope('aki', { kind: 'setTodo', id: 't1', done: true }),
      envelope('stranger', { kind: 'addTodo', todo: { id: 't2', text: 'spam' } }),
      envelope('ben', { kind: 'addExpense', expense: { id: 'x1', what: 'duplicate id', amount: 1, currency: 'JPY', paidBy: 'ben', split: ['ben'], date: '2026-12-07' } }),
    ]);
    expect(s.expenses.map((x) => x.what)).toEqual(['Ramen']);
    expect(s.todos).toEqual([{ id: 't1', text: 'Suica on phone', done: true, addedBy: 'ben', doneBy: 'aki' }]);
  });
});

const whereIs = (t: Trip, id: string): Bucket | null => (t.wishlist.includes(id) ? 'wish' : t.unplaced.includes(id) ? 'unplaced' : Object.keys(t.days).find((d) => t.days[d].includes(id)) ?? null);

describe('edits made at the same time (review round 1, F2, F8, F3, F4)', () => {
  it('C8 when friends move places on their own copies at once, each place ends where its last-arriving move put it, and an unmoved place stays put', () => {
    const r = rng(88);
    for (let n = 0; n < 200; n++) {
      const t0 = applyPlan(seedTrip(), autoPlan(seedTrip(), 1), 1);
      let server = joined(t0, ['aki', 'ben', 'chloe']);
      const ids = server.trip.places.map((p) => p.id);
      const days = Object.keys(server.trip.days);
      const pick = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)];
      for (let round = 0; round < 4; round++) {
        const base = server.trip;
        // each friend makes one or two moves on the same (now stale) copy
        const batches = ['aki', 'ben', 'chloe'].map((w) => {
          let mine = base;
          for (let k = 0; k < 1 + Math.floor(r() * 2); k++) mine = movePlace(mine, pick(ids), r() < 0.25 ? 'wish' : pick(days), Math.floor(r() * 5));
          return diffTrips(base, mine).map((c) => envelope(w, c));
        });
        const arriving = batches.flat().sort(() => r() - 0.5);
        const before = server.trip;
        server = applyAll(server, arriving);
        const last = new Map<string, Bucket>();
        for (const e of arriving) if (e.change.kind === 'move') last.set(e.change.id, e.change.to);
        for (const id of ids) expect(whereIs(server.trip, id), `trip ${n} round ${round}: ${id}`).toBe(last.get(id) ?? whereIs(before, id));
      }
      expect(everyPlaceOnce(server.trip)).toBe(true);
    }
  });

  it('C9 two friends editing different fields of one place both keep their edit', () => {
    const r = rng(99);
    const fields: [keyof Trip['places'][number], () => unknown][] = [['dur', () => 30 + Math.floor(r() * 200)], ['name', () => `Name ${Math.floor(r() * 1e6)}`], ['fee', () => Math.floor(r() * 3000)], ['closedNote', () => 'Closed for works'], ['open', () => '08:30']];
    for (let n = 0; n < 200; n++) {
      let s = joined(seedTrip(), ['aki', 'ben']);
      const p = s.trip.places[Math.floor(r() * s.trip.places.length)];
      const i = Math.floor(r() * fields.length); const j = (i + 1 + Math.floor(r() * (fields.length - 1))) % fields.length;
      const [fa, va] = fields[i], [fb, vb] = fields[j];
      const a = { ...p, [fa]: va() }, b = { ...p, [fb]: vb() };
      const ea = diffTrips(s.trip, { ...s.trip, places: s.trip.places.map((x) => (x.id === p.id ? a : x)) }).map((c) => envelope('aki', c));
      const eb = diffTrips(s.trip, { ...s.trip, places: s.trip.places.map((x) => (x.id === p.id ? b : x)) }).map((c) => envelope('ben', c));
      s = applyAll(s, r() < 0.5 ? [...ea, ...eb] : [...eb, ...ea]);
      const got = s.trip.places.find((x) => x.id === p.id)!;
      expect([got[fa], got[fb]], `trip ${n}: ${String(fa)} and ${String(fb)}`).toEqual([a[fa], b[fb]]);
    }
  });

  it('C10 a change that breaks the rules changes nothing: a place with no position, a meta that replaces places or dates, an unknown kind', () => {
    const s0 = joined(seedTrip(), ['aki']);
    const bad = [
      { kind: 'addPlace', place: { id: 'bad', name: 'Bad place' } },
      { kind: 'addPlace', place: { ...CATALOGUE[0], id: 'nan', lat: Number.NaN } },
      { kind: 'meta', patch: { places: [], days: {} } },
      { kind: 'meta', patch: { start: '2030-01-01' } },
      { kind: 'patchPlace', id: s0.trip.places[0].id, patch: { lat: 999 } },
      { kind: 'move', id: s0.trip.places[0].id, to: '2099-01-01', index: 0 },
      { kind: 'wipe' },
    ];
    for (const c of bad) expect(applyChange(s0, envelope('aki', c as never)), JSON.stringify(c)).toBe(s0);
  });

  it('C11 Undo after removing a place brings it back with its votes, comments and who added it, and keeps what friends did since', () => {
    let s = joined(seedTrip(), ['aki', 'ben']);
    const victim = s.trip.wishlist[0];
    s = applyAll(s, [envelope('ben', { kind: 'vote', placeId: victim, on: true }), envelope('ben', { kind: 'comment', comment: { id: 'c1', placeId: victim, author: 'ben', text: 'yes', at: '' } })]);
    const addedBy = s.addedBy[victim];
    const before = s.trip, after = removePlace(before, victim);
    s = applyAll(s, diffTrips(before, after).map((c) => envelope('aki', c)));
    // Ben adds a place and moves another while the Undo banner is up
    const benTrip = movePlace(addPlace(s.trip, { ...CATALOGUE[3], id: 'ben-pick' }), s.trip.wishlist[1], Object.keys(s.trip.days)[0] ?? s.trip.start, 0);
    s = applyAll(s, diffTrips(s.trip, benTrip).map((c) => envelope('ben', c)));
    const undone = applyTripChanges(s.trip, diffTrips(after, before));
    s = applyAll(s, diffTrips(s.trip, undone).map((c) => envelope('aki', c)));
    expect(whereIs(s.trip, victim)).toBe(whereIs(before, victim));
    expect(s.trip.places.some((p) => p.id === 'ben-pick')).toBe(true);
    expect(whereIs(s.trip, before.wishlist[1])).toBe(whereIs(benTrip, before.wishlist[1]));
    expect(s.votes[victim]).toEqual(['ben']);
    expect(s.comments.filter((c) => c.placeId === victim)).toHaveLength(1);
    expect(s.addedBy[victim] || undefined).toBe(addedBy || undefined); // still credited to whoever added it, or to nobody
  });

  it('C12 datePoll keeps every member availability and finds the best overlapping window', () => {
    let s = joined(seedTrip(), ['aki', 'ben', 'chloe']);
    s = applyAll(s, [
      envelope('aki', { kind: 'datePoll', dates: ['2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09'] }),
      envelope('ben', { kind: 'datePoll', dates: ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10'] }),
      envelope('chloe', { kind: 'datePoll', dates: ['2026-12-07', '2026-12-08', '2026-12-09'] }),
    ]);
    expect(Object.keys(s.datePoll ?? {})).toEqual(['aki', 'ben', 'chloe']);
    const best = bestDateWindow(s.datePoll ?? {}, 3);
    expect(best).toEqual({
      start: '2026-12-07',
      end: '2026-12-09',
      dates: ['2026-12-07', '2026-12-08', '2026-12-09'],
      minCount: 3,
      sumCount: 9,
    });
    // returns null rather than shrinking when no contiguous window of targetDays exists
    expect(bestDateWindow(s.datePoll ?? {}, 7)).toBeNull();
    // invalid date is rejected by schema
    expect(applyChange(s, envelope('aki', { kind: 'datePoll', dates: ['not-a-date'] }))).toBe(s);
  });
});
