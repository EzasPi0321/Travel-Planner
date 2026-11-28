import { describe, expect, it } from 'vitest';
import { createServer } from 'node:http';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createHandler } from './app';
import { createMemoryStore } from './store';
import { seedTrip } from '../src/data/seed';
import { CATALOGUE } from '../src/data/places';
import { envelope, type Member } from '../src/collab/changes';
import { FLIGHT_SOUTHERN_CROSS } from '../src/import/fixtures/emails';

const aki: Member = { id: 'member-aki-1', name: 'Aki', color: '#DB2777', joinedAt: '' };
const ben: Member = { id: 'member-ben-2', name: 'Ben', color: '#0D9488', joinedAt: '' };

async function withServer(fn: (url: string) => Promise<void>, staticDir?: string) {
  const srv = createServer(createHandler({ store: createMemoryStore(), emailDomain: 'trips.app', staticDir }));
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', () => r()));
  try { await fn(`http://127.0.0.1:${(srv.address() as { port: number }).port}`); } finally { await new Promise<void>((r) => srv.close(() => r())); }
}
const post = (url: string, body: unknown) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, body: await r.json() }));

describe('shared trips on the server', () => {
  it('S1 a friend joins by code and both changes sent at the same moment are kept', async () => {
    await withServer(async (url) => {
      const made = await post(`${url}/api/shared`, { trip: seedTrip(), member: aki });
      expect(made.status).toBe(201);
      const code = made.body.code as string;
      await post(`${url}/api/shared/${code}/changes`, { changes: [envelope(ben.id, { kind: 'join', member: ben })] });
      const p1 = { ...CATALOGUE.find((p) => p.id === 'ghibli')!, id: 'ghibli-aki' };
      const p2 = { ...CATALOGUE.find((p) => p.id === 'rikugien')!, id: 'rikugien-ben' };
      const [a, b] = await Promise.all([
        post(`${url}/api/shared/${code}/changes`, { changes: [envelope(aki.id, { kind: 'addPlace', place: p1 })] }),
        post(`${url}/api/shared/${code}/changes`, { changes: [envelope(ben.id, { kind: 'addPlace', place: p2 })] }),
      ]);
      expect([a.status, b.status]).toEqual([200, 200]);
      const now = await fetch(`${url}/api/shared/${code}`).then((r) => r.json());
      const ids = now.state.trip.places.map((p: { id: string }) => p.id);
      expect(ids).toContain('ghibli-aki');
      expect(ids).toContain('rikugien-ben');
      expect(now.state.addedBy).toMatchObject({ 'ghibli-aki': aki.id, 'rikugien-ben': ben.id });
      expect(now.state.members.map((m: Member) => m.name)).toEqual(['Forwarded email', 'Aki', 'Ben']);
      const same = await fetch(`${url}/api/shared/${code}?since=${now.state.version}`).then((r) => r.json());
      expect(same.unchanged).toBe(true);
    });
  });
  it('S2 a change from someone who has not joined, or pretending to be the email member, is ignored', async () => {
    await withServer(async (url) => {
      const { body } = await post(`${url}/api/shared`, { trip: seedTrip(), member: aki });
      const id0 = body.state.trip.places[0].id;
      const r1 = await post(`${url}/api/shared/${body.code}/changes`, { changes: [envelope('member-stranger', { kind: 'removePlace', id: id0 }), envelope('email', { kind: 'removePlace', id: id0 })] });
      expect(r1.body.state.trip.places.some((p: { id: string }) => p.id === id0)).toBe(true);
      expect((await post(`${url}/api/shared`, { trip: seedTrip(), member: { ...aki, name: '' } })).status).toBe(400);
    });
  });
  it('S3 a forwarded email lands in a shared trip as a change from "Forwarded email"', async () => {
    await withServer(async (url) => {
      const { body } = await post(`${url}/api/shared`, { trip: seedTrip(), member: aki });
      const r = await post(`${url}/api/inbound`, { to: body.inboundEmail, subject: 'flight', text: FLIGHT_SOUTHERN_CROSS });
      expect(r.body.added).toBe(1);
      const now = await fetch(`${url}/api/shared/${body.code}`).then((x) => x.json());
      expect(now.state.trip.bookings).toHaveLength(1);
      expect(now.state.recent.at(-1).author).toBe('email');
    });
  });
  it('S4 serves the built app for share links and refuses to read outside it', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tp-web-'));
    mkdirSync(join(dir, 'assets'));
    writeFileSync(join(dir, 'index.html'), '<!doctype html><title>app</title>');
    writeFileSync(join(dir, 'assets', 'a.js'), 'console.log(1)');
    await withServer(async (url) => {
      expect(await fetch(`${url}/?join=abc`).then((r) => r.text())).toContain('<title>app</title>');
      expect(await fetch(`${url}/assets/a.js`).then((r) => r.text())).toBe('console.log(1)');
      const escape = await fetch(`${url}/..%2f..%2fpackage.json`).then((r) => r.text());
      expect(escape).toContain('<title>app</title>');
    }, dir);
  });
});
