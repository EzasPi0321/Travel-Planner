import { describe, expect, it } from 'vitest';
import { createServer } from 'node:http';
import { createHandler, extractTripId } from './app';
import { createMemoryStore } from './store';
import { seedTrip } from '../src/data/seed';
import { FLIGHT_SOUTHERN_CROSS, NEWSLETTER } from '../src/import/fixtures/emails';

async function withServer(fn: (baseUrl: string) => Promise<void>) {
  const srv = createServer(createHandler({ store: createMemoryStore(), emailDomain: 'trips.app' }));
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', () => r()));
  const addr = srv.address() as { port: number };
  try {
    await fn(`http://127.0.0.1:${addr.port}`);
  } finally {
    await new Promise<void>((r) => srv.close(() => r()));
  }
}

describe('access (review round 1, F2)', () => {
  it('trip codes are made by the server, 20 characters, and a client-chosen code is ignored', async () => {
    await withServer(async (url) => {
      const a = await fetch(`${url}/api/trips`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trip: seedTrip(), id: 'abcd' }) }).then((r) => r.json());
      expect(a.id).toMatch(/^[a-z0-9]{20}$/);
      expect(a.id).not.toBe('abcd');
      const b = await fetch(`${url}/api/trips`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trip: seedTrip(), id: a.id }) }).then((r) => r.json());
      expect(b.id).not.toBe(a.id); // posting someone else's code does not return their trip
    });
  });
  it('with an inbound secret set, a forwarded email without it is refused', async () => {
    const srv = createServer(createHandler({ store: createMemoryStore(), emailDomain: 'trips.app', inboundSecret: 's3cret' }));
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', () => r()));
    const url = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
    try {
      const t = await fetch(`${url}/api/trips`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trip: seedTrip() }) }).then((r) => r.json());
      const body = JSON.stringify({ to: t.inboundEmail, subject: 'Your flight', text: FLIGHT_SOUTHERN_CROSS });
      expect((await fetch(`${url}/api/inbound`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body })).status).toBe(401);
      expect((await fetch(`${url}/api/inbound`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-inbound-secret': 's3cret' }, body })).status).toBe(200);
    } finally { await new Promise<void>((r) => srv.close(() => r())); }
  });
});

describe('sync & inbound email forwarding server', () => {
  it('extracts trip id from forwarding address', () => {
    expect(extractTripId('trip-ab12cd34@trips.app')).toBe('ab12cd34');
    expect(extractTripId('Trip Planner <trip-99aabb@mail.example.com>')).toBe('99aabb');
    expect(extractTripId('hello@example.com')).toBeNull();
  });

  it('creates a trip, ingests a forwarded flight email, deduplicates, and syncs', async () => {
    await withServer(async (url) => {
      const created = await fetch(`${url}/api/trips`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ trip: seedTrip() }),
      }).then((r) => r.json());
      expect(created.inboundEmail).toMatch(/^trip-[a-z0-9]+@trips\.app$/);

      const fwd = await fetch(`${url}/api/inbound`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ to: created.inboundEmail, subject: 'Your flight', text: FLIGHT_SOUTHERN_CROSS }),
      }).then((r) => r.json());
      expect(fwd.ok).toBe(true);
      expect(fwd.added).toBe(1);
      expect(fwd.trip.bookings).toHaveLength(1);
      expect(fwd.trip.end).toBe('2026-12-10');

      // Forwarding the same email again skips duplicates
      const fwd2 = await fetch(`${url}/api/inbound`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ to: created.inboundEmail, text: FLIGHT_SOUTHERN_CROSS }),
      }).then((r) => r.json());
      expect(fwd2.added).toBe(0);
      expect(fwd2.skipped).toBe(1);

      // Non-booking newsletter adds nothing
      const news = await fetch(`${url}/api/inbound`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ to: created.inboundEmail, text: NEWSLETTER }),
      }).then((r) => r.json());
      expect(news.added).toBe(0);
    });
  });
});

describe('serving the built app', () => {
  it('sends module workers and fonts with types a browser accepts', async () => {
    const { mkdtempSync, writeFileSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const dir = mkdtempSync(join(tmpdir(), 'tp-static-'));
    writeFileSync(join(dir, 'index.html'), '<!doctype html>');
    const want: Record<string, string> = { 'w.mjs': 'text/javascript', 'a.js': 'text/javascript', 'f.woff2': 'font/woff2', 's.css': 'text/css' };
    for (const f of Object.keys(want)) writeFileSync(join(dir, f), 'x');
    const srv = createServer(createHandler({ store: createMemoryStore(), emailDomain: 'trips.app', staticDir: dir }));
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', () => r()));
    const url = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
    try {
      for (const [f, type] of Object.entries(want)) expect((await fetch(`${url}/${f}`)).headers.get('content-type'), f).toBe(type);
    } finally { await new Promise<void>((r) => srv.close(() => r())); }
  });

  it('says a built file from an old version is gone, and only pins files whose names carry a version', async () => {
    const { mkdirSync, mkdtempSync, writeFileSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const dir = mkdtempSync(join(tmpdir(), 'tp-static-'));
    writeFileSync(join(dir, 'index.html'), '<!doctype html>');
    writeFileSync(join(dir, 'sw.js'), 'x');
    mkdirSync(join(dir, 'assets'));
    writeFileSync(join(dir, 'assets', 'index-abc.js'), 'x');
    const srv = createServer(createHandler({ store: createMemoryStore(), emailDomain: 'trips.app', staticDir: dir }));
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', () => r()));
    const url = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
    try {
      expect((await fetch(`${url}/assets/Gone-old.js`)).status).toBe(404);
      expect((await fetch(`${url}/assets/index-abc.js`)).headers.get('cache-control')).toContain('immutable');
      expect((await fetch(`${url}/sw.js`)).headers.get('cache-control')).toBe('no-cache');
      // a share link still opens the app
      const link = await fetch(`${url}/?join=abcd`);
      expect(link.status).toBe(200);
      expect(link.headers.get('content-type')).toContain('text/html');
    } finally { await new Promise<void>((r) => srv.close(() => r())); }
  });
});
