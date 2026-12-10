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
const post = (url: string, body: unknown, token?: string) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { 'x-member-token': token } : {}) }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, body: await r.json() }));

describe('shared trips on the server', () => {
  it('S1 a friend joins by code and both changes sent at the same moment are kept', async () => {
    await withServer(async (url) => {
      const made = await post(`${url}/api/shared`, { trip: seedTrip(), member: aki });
      expect(made.status).toBe(201);
      const code = made.body.code as string;
      const joinedBen = await post(`${url}/api/shared/${code}/changes`, { changes: [envelope(ben.id, { kind: 'join', member: ben })] });
      const [akiToken, benToken] = [made.body.token as string, joinedBen.body.token as string];
      expect(akiToken).toBeTruthy(); expect(benToken).toBeTruthy();
      const p1 = { ...CATALOGUE.find((p) => p.id === 'ghibli')!, id: 'ghibli-aki' };
      const p2 = { ...CATALOGUE.find((p) => p.id === 'rikugien')!, id: 'rikugien-ben' };
      const [a, b] = await Promise.all([
        post(`${url}/api/shared/${code}/changes`, { changes: [envelope(aki.id, { kind: 'addPlace', place: p1 })] }, akiToken),
        post(`${url}/api/shared/${code}/changes`, { changes: [envelope(ben.id, { kind: 'addPlace', place: p2 })] }, benToken),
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

describe('the server under friends who overlap, lie or send junk (review round 1, F1, F3, F7, F9)', () => {
  async function group(url: string) {
    const made = await post(`${url}/api/shared`, { trip: seedTrip(), member: aki });
    const code = made.body.code as string;
    const b = await post(`${url}/api/shared/${code}/changes`, { changes: [envelope(ben.id, { kind: 'join', member: ben })] });
    return { code, akiToken: made.body.token as string, benToken: b.body.token as string };
  }
  it('S5 a slow request and a quick one that arrives during it are both kept, with different versions', async () => {
    await withServer(async (url) => {
      const { code, akiToken, benToken } = await group(url);
      const pa = { ...CATALOGUE.find((p) => p.id === 'ghibli')!, id: 'pa' };
      const pb = { ...CATALOGUE.find((p) => p.id === 'rikugien')!, id: 'pb' };
      const body = JSON.stringify({ changes: [envelope(aki.id, { kind: 'addPlace', place: pa })] });
      const { request } = await import('node:http');
      const u = new URL(`${url}/api/shared/${code}/changes`);
      const slow = new Promise<{ state: { version: number } }>((resolve, reject) => {
        const req = request({ host: u.hostname, port: u.port, path: u.pathname, method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body), 'x-member-token': akiToken } }, (res) => {
          let t = ''; res.on('data', (d) => { t += d; }); res.on('end', () => resolve(JSON.parse(t)));
        });
        req.on('error', reject);
        req.write(body.slice(0, 20)); // the first packet, then a pause: a phone on slow Wi-Fi
        setTimeout(() => req.end(body.slice(20)), 150);
      });
      await new Promise((r) => setTimeout(r, 40));
      const quick = await post(`${url}/api/shared/${code}/changes`, { changes: [envelope(ben.id, { kind: 'addPlace', place: pb })] }, benToken);
      const late = await slow;
      expect(late.state.version).not.toBe(quick.body.state.version);
      const now = await fetch(`${url}/api/shared/${code}`).then((r) => r.json());
      const ids = now.state.trip.places.map((p: { id: string }) => p.id);
      expect(ids).toContain('pa');
      expect(ids).toContain('pb');
    });
  });
  it('S6 a member cannot send a change as someone else, and the server sets the time', async () => {
    await withServer(async (url) => {
      const { code, benToken } = await group(url);
      const forged = envelope(aki.id, { kind: 'addExpense', expense: { id: 'x9', what: 'Aki owes 90000', amount: 90000, currency: 'JPY', paidBy: aki.id, split: [ben.id], date: '2026-12-07' } });
      const r = await post(`${url}/api/shared/${code}/changes`, { changes: [{ ...forged, at: 'not a date' }] }, benToken);
      expect(r.body.rejected).toEqual([forged.id]);
      expect(r.body.state.expenses).toEqual([]);
      const noToken = await post(`${url}/api/shared/${code}/changes`, { changes: [envelope(ben.id, { kind: 'addTodo', todo: { id: 't', text: 'x' } })] });
      expect(noToken.body.state.todos).toEqual([]);
      const ok = await post(`${url}/api/shared/${code}/changes`, { changes: [{ ...envelope(ben.id, { kind: 'addTodo', todo: { id: 't', text: 'x' } }), at: 'not a date' }] }, benToken);
      expect(Number.isNaN(Date.parse(ok.body.state.recent.at(-1).at))).toBe(false);
      expect(ok.body.state.members.every((m: Member) => !Number.isNaN(Date.parse(m.joinedAt)))).toBe(true);
      expect(JSON.stringify(ok.body)).not.toContain('tokens');
    });
  });
  it('S7 junk is refused and the trip stays whole: a place with no position, a meta that replaces the places', async () => {
    await withServer(async (url) => {
      const { code, benToken } = await group(url);
      const before = (await fetch(`${url}/api/shared/${code}`).then((r) => r.json())).state;
      const junk = [envelope(ben.id, { kind: 'addPlace', place: { id: 'bad', name: 'Bad place' } as never }), envelope(ben.id, { kind: 'meta', patch: { places: [] } as never })];
      const r = await post(`${url}/api/shared/${code}/changes`, { changes: junk }, benToken);
      expect(r.status).toBe(200);
      expect(r.body.rejected).toEqual(junk.map((e) => e.id));
      expect(r.body.state.trip.places).toHaveLength(before.trip.places.length);
      expect(r.body.state.version).toBe(before.version);
    });
  });
  it('S8 the data file is replaced whole, and a file that cannot be read is kept aside, never written over', async () => {
    const { createFileStore } = await import('./store');
    const { readFileSync, readdirSync } = await import('node:fs');
    const dir = mkdtempSync(join(tmpdir(), 'tp-store-'));
    const f = join(dir, 'trips.json');
    const st = createFileStore(f);
    st.set({ id: 'abcd', inboundEmail: 'x', trip: seedTrip(), forwardedLog: [], updatedAt: '' });
    expect(JSON.parse(readFileSync(f, 'utf8'))).toHaveLength(1);
    expect(readdirSync(dir).filter((n) => n.endsWith('.tmp'))).toEqual([]);
    writeFileSync(f, '[{"id": "half-writ');
    const st2 = createFileStore(f);
    expect(st2.all()).toEqual([]);
    const aside = readdirSync(dir).find((n) => n.startsWith('trips.json.unreadable-'));
    expect(aside).toBeTruthy();
    expect(readFileSync(join(dir, aside!), 'utf8')).toBe('[{"id": "half-writ');
  });

  it('S8b each save is forced onto the disk before and after the swap, so a hard stop cannot bring back an older trip', async () => {
    const { writeDurably } = await import('./store');
    const fs = await import('node:fs');
    const calls: string[] = [];
    const spy = {
      openSync: (p: string, flag: string) => { calls.push(`open ${p.endsWith('.tmp') ? 'tmp' : p.endsWith('.json') ? 'file' : 'dir'} ${flag}`); return fs.openSync(p, flag); },
      writeSync: (fd: number, s: string) => { calls.push('write'); return fs.writeSync(fd, s); },
      fsyncSync: (fd: number) => { calls.push('fsync'); try { fs.fsyncSync(fd); } catch { /* a folder on Windows */ } },
      closeSync: (fd: number) => { calls.push('close'); fs.closeSync(fd); },
      renameSync: (a: string, b: string) => { calls.push('rename'); fs.renameSync(a, b); },
    };
    const dir = mkdtempSync(join(tmpdir(), 'tp-durable-'));
    const f = join(dir, 'trips.json');
    writeDurably(f, '[1]', spy as never);
    expect(calls).toEqual(['open tmp w', 'write', 'fsync', 'close', 'rename', 'open dir r', 'fsync', 'close']);
    expect(fs.readFileSync(f, 'utf8')).toBe('[1]');
    expect(fs.existsSync(`${f}.tmp`)).toBe(false);
  });

  it('S8c a group trip cannot be replaced whole, and its version never goes back', async () => {
    await withServer(async (url) => {
      const made = await post(`${url}/api/shared`, { trip: seedTrip(), member: aki });
      const code = made.body.code as string;
      const p1 = { ...CATALOGUE.find((p) => p.id === 'ghibli')!, id: 'ghibli-aki' };
      const after = await post(`${url}/api/shared/${code}/changes`, { changes: [envelope(aki.id, { kind: 'addPlace', place: p1 })] }, made.body.token);
      const v = after.body.state.version as number;
      const put = await fetch(`${url}/api/trips/${code}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trip: seedTrip() }) });
      expect(put.status).toBe(409);
      // sending the same change again, or nothing, never lowers the version
      const again = await post(`${url}/api/shared/${code}/changes`, { changes: [] }, made.body.token);
      expect(again.body.state.version).toBe(v);
      const now = await fetch(`${url}/api/shared/${code}`).then((r) => r.json());
      expect(now.state.version).toBe(v);
      expect(now.state.trip.places.some((p: { id: string }) => p.id === 'ghibli-aki')).toBe(true);
    });
  });

  it('S9 CORS preflight allows x-member-token for cross-origin dev setups', async () => {
    await withServer(async (url) => {
      const r = await fetch(`${url}/api/shared/abcd/changes`, { method: 'OPTIONS' });
      expect(r.status).toBe(204);
      // '*' or a list naming it: either lets the browser send the member secret (and the Anthropic library's own headers)
      expect(r.headers.get('access-control-allow-headers')).toMatch(/^\*$|x-member-token/);
    });
  });

  it('S10 spoofed X-Forwarded-For headers cannot bypass trip creation rate limits', async () => {
    await withServer(async (url) => {
      let got429 = false;
      for (let i = 0; i < 35; i++) {
        const r = await fetch(`${url}/api/shared`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `10.0.0.${i}` },
          body: '{}',
        });
        if (r.status === 429) { got429 = true; break; }
      }
      expect(got429).toBe(true);
    });
  });

  it('S11 spoofed fly-client-ip cannot bypass rate limits outside Fly', async () => {
    await withServer(async (url) => {
      let got429 = false;
      for (let i = 0; i < 35; i++) {
        const r = await fetch(`${url}/api/shared`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'fly-client-ip': `10.9.0.${i}` },
          body: '{}',
        });
        if (r.status === 429) { got429 = true; break; }
      }
      expect(got429).toBe(true);
    });
  });
});
