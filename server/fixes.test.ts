// The functional audit of 22 Dec 2026: changes that were lost, doubled or resent for ever.
import { describe, expect, it } from 'vitest';
import { createServer } from 'node:http';
import { request } from 'node:http';
import { createHandler } from './app';
import { createMemoryStore, type TripStore } from './store';
import { keepSnapshot, SNAPSHOTS_KEPT } from './snapshots';
import { emptyTrip, seedTrip } from '../src/data/seed';
import { CATALOGUE } from '../src/data/places';
import { APPLIED_SENT, applyAll, diffTrips, envelope, startShared, type Change, type Member } from '../src/collab/changes';
import { reconcile } from '../src/collab/rollback';
import { syncOnce, withLaterEdits, type SyncBase, type SyncConfig } from '../src/sync';
import { setDayNote } from '../src/plan/trip';
import { FLIGHT_SOUTHERN_CROSS } from '../src/import/fixtures/emails';
import type { Booking, Trip } from '../src/types';

const aki: Member = { id: 'member-aki-1', name: 'Aki', color: '#DB2777', joinedAt: '' };
const ben: Member = { id: 'member-ben-2', name: 'Ben', color: '#0D9488', joinedAt: '' };
const hotel = (id: string, ref?: string): Booking => ({ id, kind: 'hotel', title: `Hotel ${id}`, ...(ref ? { ref } : {}), events: [
  { type: 'checkin', date: '2026-12-05', time: '15:00', where: id }, { type: 'checkout', date: '2026-12-06', time: '11:00', where: id }] });

type Opts = Partial<Parameters<typeof createHandler>[0]>;
async function withServer(fn: (url: string, store: TripStore, writes: () => number) => Promise<void>, opts: Opts = {}) {
  const store = createMemoryStore();
  let n = 0;
  const counted: TripStore = { ...store, set: (r) => { n++; store.set(r); } };
  const srv = createServer(createHandler({ store: counted, emailDomain: 'trips.app', ...opts }));
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', () => r()));
  try { await fn(`http://127.0.0.1:${(srv.address() as { port: number }).port}`, counted, () => n); } finally { await new Promise<void>((r) => srv.close(() => r())); }
}
const send = (method: string, url: string, body?: unknown, token?: string) => fetch(url, { method, headers: { 'Content-Type': 'application/json', ...(token ? { 'x-member-token': token } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) })
  .then(async (r) => ({ status: r.status, body: await r.json() }));
async function group(url: string, trip: Trip = seedTrip()) {
  const made = await send('POST', `${url}/api/shared`, { trip, member: aki });
  const joined = await send('POST', `${url}/api/shared/${made.body.code}/changes`, { changes: [envelope(ben.id, { kind: 'join', member: ben })] });
  const at = `${url}/api/shared/${made.body.code}`;
  const act = (who: Member, cs: Change[]) => send('POST', `${at}/changes`, { changes: cs.map((c) => envelope(who.id, c)) }, who === aki ? made.body.token : joined.body.token);
  return { at, code: made.body.code as string, akiToken: made.body.token as string, benToken: joined.body.token as string, act };
}

describe('group changes a friend has overtaken', () => {
  it('FX1 an edit to a stop a friend removed is refused once, by name of kind, and writes nothing', async () => {
    await withServer(async (url, _s, writes) => {
      const g = await group(url);
      const place = seedTrip().places[0];
      await g.act(ben, [{ kind: 'removePlace', id: place.id }]);
      const late = envelope(aki.id, { kind: 'updatePlace', place: { ...place, name: 'Mine' } });
      const n = writes();
      const r = await send('POST', `${g.at}/changes`, { changes: [late] }, g.akiToken);
      expect(r.body.rejected).toEqual([late.id]);
      expect(r.body.stale).toEqual([late.id]);
      expect(writes()).toBe(n);
    });
  });
  it('FX2 a change sent twice is reported as done, not refused', async () => {
    await withServer(async (url) => {
      const g = await group(url);
      const e = envelope(aki.id, { kind: 'dayNote', date: seedTrip().start, note: 'hello' });
      await send('POST', `${g.at}/changes`, { changes: [e] }, g.akiToken);
      const again = await send('POST', `${g.at}/changes`, { changes: [e] }, g.akiToken);
      expect(again.body.rejected).toEqual([]);
      expect(again.body.done).toEqual([e.id]);
    });
  });
});

describe('what a phone is sent', () => {
  it('FX3 only the newest applied ids travel, and the server still knows a very old change', async () => {
    await withServer(async (url, store) => {
      const g = await group(url);
      const first = envelope(aki.id, { kind: 'dayNote', date: seedTrip().start, note: 'first' });
      await send('POST', `${g.at}/changes`, { changes: [first] }, g.akiToken);
      const many = Array.from({ length: APPLIED_SENT + 50 }, (_, i) => envelope(aki.id, { kind: 'dayNote', date: seedTrip().start, note: `n${i}` } as Change));
      for (let i = 0; i < many.length; i += 150) await send('POST', `${g.at}/changes`, { changes: many.slice(i, i + 150) }, g.akiToken);
      const got = (await send('GET', g.at)).body.state;
      expect(got.applied).toHaveLength(APPLIED_SENT);
      expect(got.applied.at(-1)).toBe(many.at(-1)!.id);
      expect(store.get(g.code)!.shared!.applied.length).toBeGreaterThan(APPLIED_SENT + 50);
      const again = await send('POST', `${g.at}/changes`, { changes: [first] }, g.akiToken);
      expect(again.body.done).toEqual([first.id]);
      expect(again.body.state.trip.dayNotes[seedTrip().start]).toBe(`n${many.length - 1}`);
    });
  });
  it('FX4 a phone with the full list and a phone with the short one both see the same history', () => {
    const base = applyAll(startShared(seedTrip()), [envelope(aki.id, { kind: 'join', member: aki })]);
    const note = (n: string) => envelope(aki.id, { kind: 'dayNote', date: base.trip.start, note: n });
    const full = applyAll(base, Array.from({ length: 30 }, (_, i) => note(`a${i}`)));
    const later = applyAll(full, [note('b')]);
    const short = { ...later, applied: later.applied.slice(-10) };
    expect(reconcile(full, short, aki.id)).toMatchObject({ resend: [], wentBack: false });
    expect(reconcile(full, short, aki.id).state).toBe(short);
    // and a server that really lost changes is still noticed with the short list
    const lost = applyAll(applyAll(base, [note('x')]), Array.from({ length: 40 }, (_, i) => note(`c${i}`)));
    const r = reconcile({ ...later, applied: later.applied.slice(-10) }, { ...lost, applied: lost.applied.slice(-20) }, aki.id);
    expect(r.wentBack).toBe(true);
    expect(r.resend.length).toBeGreaterThan(0);
  });
  it('FX5 a phone that accepts gzip gets it, and it is far smaller', async () => {
    await withServer(async (url) => {
      const g = await group(url);
      const size = (enc?: string) => new Promise<{ n: number; enc?: string }>((ok, no) => request(g.at, { headers: enc ? { 'accept-encoding': enc } : {} }, (res) => {
        let n = 0; res.on('data', (c: Buffer) => { n += c.length; }); res.on('end', () => ok({ n, enc: res.headers['content-encoding'] }));
      }).on('error', no).end());
      const plain = await size(), zipped = await size('gzip');
      expect(plain.enc).toBeUndefined();
      expect(zipped.enc).toBe('gzip');
      expect(zipped.n).toBeLessThan(plain.n / 2);
    });
  });
});

describe('restore points', () => {
  it('FX6 an admin lists and opens earlier versions, others may not, and bringing one back is an ordinary edit', async () => {
    await withServer(async (url) => {
      const start = seedTrip();
      const g = await group(url, start);
      const gone = start.places.slice(0, 3).map((p) => p.id);
      await g.act(ben, gone.map((id) => ({ kind: 'removePlace', id })));
      expect((await send('GET', `${g.at}/history`)).status).toBe(403);
      expect((await send('GET', `${g.at}/history`, undefined, g.benToken)).status).toBe(403);
      const list = await send('GET', `${g.at}/history`, undefined, g.akiToken);
      expect(list.status).toBe(200);
      expect(list.body.points[0].places).toBe(start.places.length);
      const one = await send('GET', `${g.at}/history/${list.body.points[0].version}`, undefined, g.akiToken);
      expect(one.body.trip.places).toHaveLength(start.places.length);
      expect((await send('GET', `${g.at}/history/999999`, undefined, g.akiToken)).status).toBe(404);
      const now = (await send('GET', g.at)).body.state.trip as Trip;
      const r = await g.act(aki, diffTrips(now, one.body.trip));
      expect(r.body.rejected).toEqual([]);
      const ids = r.body.state.trip.places.map((p: { id: string }) => p.id);
      for (const id of gone) expect(ids).toContain(id);
      expect(r.body.state.trip.wishlist.slice().sort()).toEqual(one.body.trip.wishlist.slice().sort());
    });
  });
  it('FX7 a busy evening does not push out last week, and a big batch always gets a point first', () => {
    const trip = emptyTrip();
    let snaps: ReturnType<typeof keepSnapshot> = [];
    let v = 0;
    for (let d = 1; d <= 7; d++) snaps = keepSnapshot(snaps, { at: `2026-12-0${d}T10:00:00Z`, version: v++, trip });
    for (let i = 0; i < 60; i++) snaps = keepSnapshot(snaps, { at: new Date(Date.parse('2026-12-08T08:00:00Z') + i * 11 * 60_000).toISOString(), version: v++, trip });
    expect(snaps).toHaveLength(SNAPSHOTS_KEPT);
    expect(new Set(snaps.map((x) => x.at.slice(0, 10))).size).toBe(8);
    const last = Date.parse(snaps.at(-1)!.at);
    const soon = new Date(last + 2 * 60_000).toISOString();
    expect(keepSnapshot(snaps, { at: soon, version: v, trip }, 1)).toBe(snaps);
    expect(keepSnapshot(snaps, { at: soon, version: v, trip }, 40).at(-1)!.at).toBe(soon);
  });
});

describe('a trip of your own on the server', () => {
  const solo = async (url: string, trip: Trip) => (await send('POST', `${url}/api/trips`, { trip })).body as { id: string; rev: number; inboundEmail: string };
  it('FX8 bookings without a reference are not doubled by saving, and a removed booking stays removed', async () => {
    await withServer(async (url) => {
      const trip = { ...seedTrip(), bookings: [hotel('a'), hotel('b', 'REF1')] };
      const { id } = await solo(url, trip);
      for (let i = 0; i < 3; i++) expect((await send('PUT', `${url}/api/trips/${id}`, { trip })).body.trip.bookings).toHaveLength(2);
      const less = { ...trip, bookings: [hotel('a')] };
      expect((await send('PUT', `${url}/api/trips/${id}`, { trip: less })).body.trip.bookings.map((b: Booking) => b.id)).toEqual(['a']);
    });
  });
  it('FX9 a booking that came by email while the app was closed is kept, and once seen it can be removed', async () => {
    await withServer(async (url) => {
      const trip = seedTrip();
      const s = await solo(url, trip);
      expect((await send('POST', `${url}/api/inbound`, { to: s.inboundEmail, text: FLIGHT_SOUTHERN_CROSS })).body.added).toBe(1);
      const cfg: SyncConfig = { serverUrl: url, tripId: s.id, inboundEmail: '' };
      const edited = setDayNote(trip, trip.start, 'mine');
      const r = await syncOnce(cfg, edited, { tripId: s.id, rev: s.rev, trip });
      expect(r.trip?.bookings).toHaveLength(1);
      expect(r.trip?.dayNotes?.[trip.start]).toBe('mine');
      expect(r.news).toBe('email');
      const gone = await syncOnce(cfg, { ...r.trip!, bookings: [] }, r.base);
      expect(gone.trip).toBeUndefined();
      expect((await send('GET', `${url}/api/trips/${s.id}`)).body.trip.bookings).toHaveLength(0);
    });
  });
  it('FX10 two devices that edit the same trip both keep their changes', async () => {
    await withServer(async (url) => {
      const trip = seedTrip();
      const s = await solo(url, trip);
      const cfg: SyncConfig = { serverUrl: url, tripId: s.id, inboundEmail: '' };
      const base: SyncBase = { tripId: s.id, rev: s.rev, trip };
      const phone = setDayNote(trip, trip.start, 'from the phone');
      const laptop = { ...trip, name: 'From the laptop' };
      // each test "device" needs its own name on the server
      const g = globalThis as { localStorage?: Storage };
      const had = g.localStorage;
      const as = (name: string) => { g.localStorage = { getItem: () => name, setItem: () => {}, removeItem: () => {} } as unknown as Storage; };
      try {
        as('phone'); await syncOnce(cfg, phone, base);
        as('laptop');
        const r = await syncOnce(cfg, laptop, base);
        expect(r.news).toBe('both');
        expect(r.trip).toMatchObject({ name: 'From the laptop', dayNotes: { [trip.start]: 'from the phone' } });
        // the phone, untouched since, simply takes the newer copy
        as('phone');
        const p = await syncOnce(cfg, phone, { ...base, rev: s.rev + 1, trip: phone });
        expect(p.news).toBe('device');
        expect(p.trip?.name).toBe('From the laptop');
      } finally { g.localStorage = had; }
    });
  });
  it('FX10b a trip saved before this update is protected from its first save on', async () => {
    await withServer(async (url, store) => {
      const trip = seedTrip();
      const s = await solo(url, trip);
      const { rev: _r, savedRev: _s, savedBy: _b, ...old } = store.get(s.id)!; void _r; void _s; void _b;
      store.set(old);
      const got = (await send('GET', `${url}/api/trips/${s.id}`)).body;
      expect(got.rev).toBe(1);
      const base: SyncBase = { tripId: s.id, rev: got.rev, trip: got.trip };
      await send('PUT', `${url}/api/trips/${s.id}`, { trip: { ...trip, name: 'Laptop' }, base: got.rev, device: 'laptop' });
      const r = await syncOnce({ serverUrl: url, tripId: s.id, inboundEmail: '' }, setDayNote(trip, trip.start, 'phone'), base);
      expect(r.trip).toMatchObject({ name: 'Laptop', dayNotes: { [trip.start]: 'phone' } });
    });
  });
  it('FX11 edits made while a sync is on its way are kept', () => {
    const sent = seedTrip(), now = setDayNote(sent, sent.start, 'typed meanwhile');
    expect(withLaterEdits(sent, now, { ...sent, name: 'Server' })).toMatchObject({ name: 'Server', dayNotes: { [sent.start]: 'typed meanwhile' } });
  });
  it('FX12 a friend\'s edit made while Claude reads a forwarded email is not written over', async () => {
    let during = async () => {};
    await withServer(async (url) => {
      const g = await group(url);
      during = async () => { await g.act(ben, [{ kind: 'dayNote', date: seedTrip().start, note: 'while reading' }]); };
      await send('POST', `${url}/api/inbound`, { tripId: g.code, text: 'x' });
      expect((await send('GET', g.at)).body.state.trip.dayNotes[seedTrip().start]).toBe('while reading');
    }, { aiRead: async () => { await during(); return { bookings: [], notes: [] }; } });
  });
});
