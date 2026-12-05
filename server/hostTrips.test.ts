// The trip server's own computer can list its trips and reopen one; nobody else can (no trip stuck in one browser).
import { createServer, type IncomingMessage } from 'node:http';
import { describe, expect, it } from 'vitest';
import { createHandler, fromHostComputer } from './app';
import { createMemoryStore } from './store';
import { seedTrip } from '../src/data/seed';
import { backupName, backupOf, readBackup } from '../src/collab/hostTrips';

const req = (ip: string, headers: Record<string, string>) => ({ socket: { remoteAddress: ip }, headers } as unknown as IncomingMessage);

async function withServer(fn: (url: string) => Promise<void>) {
  const srv = createServer(createHandler({ store: createMemoryStore() }));
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', () => r()));
  const port = (srv.address() as { port: number }).port;
  try { await fn(`http://localhost:${port}`); } finally { srv.close(); }
}

describe('trips on the host computer', () => {
  it('HT1 only a browser on the host computer itself counts: not the tunnel, a proxy or Wi-Fi', () => {
    expect(fromHostComputer(req('127.0.0.1', { host: 'localhost:8787' }))).toBe(true);
    expect(fromHostComputer(req('::1', { host: '[::1]:8787' }))).toBe(true);
    // cloudflared connects from this computer, but keeps the public name and adds its headers
    expect(fromHostComputer(req('127.0.0.1', { host: 'abc.trycloudflare.com', 'cf-connecting-ip': '1.2.3.4' }))).toBe(false);
    expect(fromHostComputer(req('127.0.0.1', { host: 'localhost:8787', 'cf-connecting-ip': '1.2.3.4' }))).toBe(false);
    expect(fromHostComputer(req('127.0.0.1', { host: 'localhost:8787', 'x-forwarded-for': '1.2.3.4' }))).toBe(false);
    expect(fromHostComputer(req('192.168.0.20', { host: 'localhost:8787' }))).toBe(false);
    // another site's page open in the host's browser
    expect(fromHostComputer(req('127.0.0.1', { host: 'localhost:8787', origin: 'https://evil.example' }))).toBe(false);
    expect(fromHostComputer(req('127.0.0.1', { host: 'localhost:8787', origin: 'http://localhost:8787' }))).toBe(true);
    expect(fromHostComputer(req('127.0.0.1', { host: 'localhost:8787', origin: 'null' }))).toBe(false);
  });

  it('HT2 the list has solo and group trips; reopening a group trip gives a new secret that works, and the old one still does', async () => {
    await withServer(async (url) => {
      const solo = await fetch(`${url}/api/trips`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trip: { ...seedTrip(), name: 'Solo trip' } }) }).then((r) => r.json());
      const member = { id: 'member-abc123', name: 'Dan', color: '#123456' };
      const g = await fetch(`${url}/api/shared`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trip: { ...seedTrip(), name: 'Group trip' }, member }) }).then((r) => r.json());
      const list = await fetch(`${url}/api/host/trips`).then((r) => r.json());
      expect(list.trips.map((t: { name: string; kind: string }) => `${t.name}:${t.kind}`).sort()).toEqual(['Group trip:group', 'Solo trip:solo']);
      expect(list.trips.find((t: { kind: string }) => t.kind === 'group').members).toEqual([{ id: 'member-abc123', name: 'Dan' }]);
      expect(solo.id).toBeTruthy();
      // through the tunnel: refused
      expect((await fetch(`${url}/api/host/trips`, { headers: { 'cf-connecting-ip': '1.2.3.4' } })).status).toBe(403);
      const open = await fetch(`${url}/api/host/trips/${g.code}/open`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ memberId: member.id }) }).then((r) => r.json());
      expect(open.token).toBeTruthy();
      const send = (token: string, n: string) => fetch(`${url}/api/shared/${g.code}/changes`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-member-token': token }, body: JSON.stringify({ changes: [{ id: `e-${n}`, author: member.id, at: new Date().toISOString(), change: { kind: 'meta', patch: { name: `Renamed ${n}` } } }] }) }).then((r) => r.json());
      expect((await send(open.token, 'new')).rejected).toEqual([]);
      expect((await send(g.token, 'old')).rejected).toEqual([]);
      expect((await send('not-a-secret', 'bad')).rejected).toEqual(['e-bad']);
    });
  });

  it('HT3 a backup round-trips, and anything else is refused in words', () => {
    const t = seedTrip();
    const r = readBackup(JSON.stringify(backupOf(t)));
    expect('trip' in r && r.trip.places.length).toBe(t.places.length);
    expect('error' in readBackup('not json')).toBe(true);
    expect('error' in readBackup(JSON.stringify({ hello: 1 }))).toBe(true);
    expect(backupName({ ...t, name: 'Japan Trip!' }, new Date('2026-12-04T00:00:00Z'))).toBe('japan-trip-2026-12-04.json');
  });
});
