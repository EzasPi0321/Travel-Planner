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
