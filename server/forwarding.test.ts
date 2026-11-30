// No made-up forwarding address: with no mail domain set, the server hands out none (ship test round 6: F3).
import { describe, expect, it } from 'vitest';
import { createServer } from 'node:http';
import { createHandler } from './app';
import { createMemoryStore } from './store';
import { seedTrip } from '../src/data/seed';
import type { Member } from '../src/collab/changes';

const aki: Member = { id: 'member-aki-1', name: 'Aki', color: '#DB2777', joinedAt: '' };

async function start(emailDomain?: string) {
  const srv = createServer(createHandler({ store: createMemoryStore(), emailDomain }));
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', () => r()));
  const url = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  const post = (path: string, body: unknown) => fetch(url + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
  return { url, post, stop: () => new Promise<void>((r) => srv.close(() => r())) };
}

describe('forwarding addresses', () => {
  it('FW1 no EMAIL_DOMAIN: group and sync trips get no forwarding address; with one, they do', async () => {
    const none = await start();
    try {
      expect((await none.post('/api/shared', { trip: seedTrip(), member: aki })).inboundEmail).toBe('');
      expect((await none.post('/api/trips', { trip: seedTrip() })).inboundEmail).toBe('');
      expect((await fetch(`${none.url}/api/health`).then((r) => r.json())).emailDomain).toBeNull();
    } finally { await none.stop(); }
    const real = await start('mail.example.com');
    try {
      expect((await real.post('/api/shared', { trip: seedTrip(), member: aki })).inboundEmail).toMatch(/^trip-[a-z0-9]+@mail\.example\.com$/);
    } finally { await real.stop(); }
  });
});
