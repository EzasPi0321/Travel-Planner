// The three gaps from the security audit (17 Dec 2026): the Claude relay, hand-made trips, and unlimited solo trips.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { CLAUDE_RELAY, CONTENT_SECURITY_POLICY, createHandler, pruneCounters, relayRequestProblem, sameSecret } from './app';
import { PRINT_SCRIPT } from '../src/features/export/printItinerary';
import { envelope } from '../src/collab/changes';
import { FLIGHT_SOUTHERN_CROSS } from '../src/import/fixtures/emails';
import { createMemoryStore } from './store';
import { seedTrip } from '../src/data/seed';
import { checkTrip } from '../src/collab/schema';
import { itineraryHtml } from '../src/features/export/printItinerary';
import type { Member } from '../src/collab/changes';

const aki: Member = { id: 'member-aki-1', name: 'Aki', color: '#DB2777', joinedAt: '' };
afterEach(() => { vi.restoreAllMocks(); });

async function withServer(fn: (url: string) => Promise<void>) {
  const srv = createServer(createHandler({ store: createMemoryStore(), claudeKey: 'host-claude-key' }));
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', () => r()));
  try { await fn(`http://127.0.0.1:${(srv.address() as { port: number }).port}`); } finally { await new Promise<void>((r) => srv.close(() => r())); }
}
const post = (url: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, body: await r.json() }));

const ask = { model: CLAUDE_RELAY.model, max_tokens: 1000, messages: [{ role: 'user', content: 'hello' }] };
const len = (b: unknown) => JSON.stringify(b).length;

describe('H1 the Claude relay takes only what the app itself sends', () => {
  it('accepts the shapes the email reader, ideas, place and hotel features send', () => {
    expect(relayRequestProblem(ask, len(ask))).toBeNull();
    const ideas = { ...ask, max_tokens: 16000, fallbacks: 'default', system: 'You suggest', output_config: { effort: 'low', format: { type: 'json_schema', schema: { type: 'object' } } } };
    expect(relayRequestProblem(ideas, len(ideas))).toBeNull();
    const blocks = { ...ask, messages: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }] };
    expect(relayRequestProblem(blocks, len(blocks))).toBeNull();
  });

  const pic = (data = '/9j/4AAQSkZJRg==', more = {}) => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data }, ...more });
  const withPics = (...pics: unknown[]) => ({ ...ask, messages: [{ role: 'user', content: [...pics, { type: 'text', text: 'hi' }] }] });

  it('H1b accepts up to four JPEG pictures sent inside the request, counted apart from the text limit', () => {
    const big = '/9j/' + 'A'.repeat(CLAUDE_RELAY.maxPictureChars - 4);
    const four = withPics(pic(big), pic(big), pic(big), pic(big));
    expect(relayRequestProblem(four, len(four))).toBeNull();
    // too many, too large, and a long text next to a picture
    const bad = [withPics(pic(), pic(), pic(), pic(), pic()), withPics(pic(big + 'A')), withPics(pic(), { type: 'text', text: 'x'.repeat(CLAUDE_RELAY.maxRequestChars) })];
    for (const b of bad) expect(relayRequestProblem(b, len(b))).not.toBeNull();
  });

  it('H1c refuses pictures by web address or file id, other file types, and extra fields', () => {
    const bad = [
      pic('iVBORw0KGgo='), pic(undefined, { cache_control: { type: 'ephemeral' } }),
      { type: 'image', source: { type: 'base64', media_type: 'image/png', data: '/9j/4AAQ' } },
      { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: '/9j/4AAQ', url: 'http://169.254.169.254/' } },
      { type: 'image', source: { type: 'file', file_id: 'file_1' } }, { type: 'image', source: null }, { type: 'image' },
    ];
    for (const b of bad) expect(relayRequestProblem(withPics(b), 500), JSON.stringify(b)).not.toBeNull();
  });

  it('refuses tools, other fields, non-text content, huge requests and bad sizes', () => {
    const bad: Record<string, unknown>[] = [
      { ...ask, tools: [{ type: 'web_search_20250305', name: 'web_search' }] },
      { ...ask, tool_choice: { type: 'auto' } },
      { ...ask, mcp_servers: [] },
      { ...ask, thinking: { type: 'enabled', budget_tokens: 10000 } },
      { ...ask, stream: true },
      { ...ask, max_tokens: 0 },
      { ...ask, max_tokens: CLAUDE_RELAY.maxTokens + 1 },
      { ...ask, system: [{ type: 'text', text: 'x', cache_control: { type: 'ephemeral' } }] },
      { ...ask, output_config: { effort: 'max', task_budget: 1 } },
      { ...ask, messages: [{ role: 'user', content: [{ type: 'document', source: { type: 'url', url: 'http://169.254.169.254/' } }] }] },
      { ...ask, messages: [{ role: 'user', content: [{ type: 'image', source: { type: 'url', url: 'https://x' } }] }] },
      { ...ask, messages: [] },
    ];
    for (const b of bad) expect(relayRequestProblem(b, len(b)), JSON.stringify(b)).not.toBeNull();
    expect(relayRequestProblem(ask, CLAUDE_RELAY.maxRequestChars + 1)).not.toBeNull();
  });

  it('a member sending a tool gets 400 and nothing reaches Anthropic', async () => {
    const spy = vi.spyOn(globalThis, 'fetch');
    await withServer(async (url) => {
      const made = await post(`${url}/api/shared`, { trip: seedTrip(), member: aki });
      const r = await post(`${url}/api/shared/${made.body.code}/claude/v1/messages`, { ...ask, tools: [{ type: 'web_fetch_20250910', name: 'web_fetch' }] }, { 'x-member-token': made.body.token });
      expect(r.status).toBe(400);
      expect(spy.mock.calls.some(([u]) => String(u).startsWith('https://api.anthropic.com'))).toBe(false);
    });
  });
});

describe('H2 a whole trip is type-checked before it is kept or shared', () => {
  it('the seed trip passes', () => {
    expect(checkTrip(seedTrip())).not.toBeNull();
  });

  it('markup where a number belongs is refused when starting a group trip and saving a solo one', async () => {
    const evil = { ...seedTrip(), travellers: '<img src=x onerror=alert(1)>' };
    const evilFee = seedTrip();
    (evilFee.places[0] as unknown as { fee: string }).fee = '<script>alert(1)</script>';
    expect(checkTrip(evil)).toBeNull();
    expect(checkTrip(evilFee)).toBeNull();
    await withServer(async (url) => {
      expect((await post(`${url}/api/shared`, { trip: evil, member: aki })).status).toBe(400);
      expect((await post(`${url}/api/trips`, { trip: evilFee })).status).toBe(400);
      const ok = await post(`${url}/api/trips`, { trip: seedTrip() });
      expect(ok.status).toBe(201);
      const put = await fetch(`${url}/api/trips/${ok.body.id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trip: evil }) });
      expect(put.status).toBe(400);
    });
  });

  it('the print page never writes such a value as markup, even from a trip that skipped the check', () => {
    const t = { ...seedTrip(), travellers: '<img src=x onerror=alert(1)>' as unknown as number };
    (t.places[0] as unknown as { fee: string }).fee = '<script>alert(1)</script>';
    const html = itineraryHtml(t, new Date('2026-12-17T00:00:00Z'));
    expect(html).not.toContain('<img src=x');
    expect(html).not.toContain('<script>alert');
  });
});

describe('H3 solo trips are capped per address', () => {
  it('the 31st solo trip from one address in an hour is refused', async () => {
    await withServer(async (url) => {
      // the bucket is shared with starting group trips, and other tests in this file already used a few
      let last = 0;
      for (let i = 0; i < 31; i++) last = (await post(`${url}/api/trips`, { trip: seedTrip() })).status;
      expect(last).toBe(429);
    });
  });
});

// ---- the Medium and Low findings ----
async function serve(opts: Parameters<typeof createHandler>[0], fn: (url: string) => Promise<void>) {
  const srv = createServer(createHandler(opts));
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', () => r()));
  try { await fn(`http://127.0.0.1:${(srv.address() as { port: number }).port}`); } finally { await new Promise<void>((r) => srv.close(() => r())); }
}

describe('M inbound email needs its secret, compared safely, and is capped per trip', () => {
  it('a server that requires the secret refuses forwarding while none is set', async () => {
    await serve({ store: createMemoryStore(), emailDomain: 'trips.app', requireInboundSecret: true }, async (url) => {
      const t = await post(`${url}/api/trips`, { trip: seedTrip() });
      expect((await post(`${url}/api/inbound`, { to: t.body.inboundEmail, text: FLIGHT_SOUTHERN_CROSS })).status).toBe(503);
    });
  });
  it('the 31st email to one trip in an hour is refused', async () => {
    await serve({ store: createMemoryStore(), emailDomain: 'trips.app', inboundSecret: 's3cret', requireInboundSecret: true }, async (url) => {
      const t = await post(`${url}/api/trips`, { trip: seedTrip() });
      const send = () => post(`${url}/api/inbound`, { to: t.body.inboundEmail, text: FLIGHT_SOUTHERN_CROSS }, { 'x-inbound-secret': 's3cret' });
      let last = 0;
      for (let i = 0; i < 31; i++) last = (await send()).status;
      expect(last).toBe(429);
    });
  });
  it('sameSecret matches only the exact secret', () => {
    expect(sameSecret('s3cret', 's3cret')).toBe(true);
    expect(sameSecret('s3cre', 's3cret')).toBe(false);
    expect(sameSecret(undefined, 's3cret')).toBe(false);
    expect(sameSecret(['s3cret'], 's3cret')).toBe(false);
  });
});

describe('M every answer carries the security headers, and the page its CSP', () => {
  it('API answers have nosniff, DENY framing and HSTS', async () => {
    await serve({ store: createMemoryStore() }, async (url) => {
      const r = await fetch(`${url}/api/health`);
      expect(r.headers.get('x-content-type-options')).toBe('nosniff');
      expect(r.headers.get('x-frame-options')).toBe('DENY');
      expect(r.headers.get('strict-transport-security')).toContain('max-age=');
    });
  });
  it('the CSP allows the print tab script by its hash and no other inline script', () => {
    const hash = createHash('sha256').update(PRINT_SCRIPT).digest('base64');
    expect(CONTENT_SECURITY_POLICY).toContain(`'sha256-${hash}'`);
    expect(CONTENT_SECURITY_POLICY).not.toContain("script-src 'self' 'unsafe-inline'");
    expect(CONTENT_SECURITY_POLICY).toContain("frame-ancestors 'none'");
  });
});

describe('L errors, records and counters', () => {
  it('bad JSON is a 400 and a server fault says nothing about its insides', async () => {
    await serve({ store: createMemoryStore() }, async (url) => {
      const r = await fetch(`${url}/api/trips`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{not json' });
      expect(r.status).toBe(400);
      const broken = { get: () => { throw new Error('secret internal path /data/trips.json'); }, set: () => {}, delete: () => {}, all: () => [] };
      vi.spyOn(console, 'error').mockImplementation(() => {});
      await serve({ store: broken }, async (u2) => {
        const r2 = await fetch(`${u2}/api/trips/abcdefgh`);
        expect(r2.status).toBe(500);
        expect(await r2.text()).not.toContain('/data/trips.json');
      });
    });
  });
  it('a group trip read by its code never includes secret hashes or restore points', async () => {
    await serve({ store: createMemoryStore() }, async (url) => {
      const made = await post(`${url}/api/shared`, { trip: seedTrip(), member: aki });
      const r = await (await fetch(`${url}/api/trips/${made.body.code}`)).json();
      expect(r.tokens).toBeUndefined();
      expect(r.deviceTokens).toBeUndefined();
      expect(r.snapshots).toBeUndefined();
      expect(r.trip).toBeDefined();
    });
  });
  it('a member from before secrets existed gets a secret the server made, not one the client chose', async () => {
    const store = createMemoryStore();
    await serve({ store }, async (url) => {
      const made = await post(`${url}/api/shared`, { trip: seedTrip(), member: aki });
      const rec = store.get(made.body.code)!;
      store.set({ ...rec, tokens: {} });
      const r = await post(`${url}/api/shared/${made.body.code}/changes`, { changes: [envelope(aki.id, { kind: 'vote', placeId: rec.trip.places[0].id, on: true })] }, { 'x-member-token': 'chosen-by-client' });
      expect(r.body.token).toBeDefined();
      expect(r.body.token).not.toBe('chosen-by-client');
    });
  });
  it('old counters are forgotten once there are many', () => {
    const m = new Map<string, { resetAt: number }>();
    for (let i = 0; i < 10; i++) m.set(`old${i}`, { resetAt: 1 });
    m.set('live', { resetAt: 1000 });
    pruneCounters(m, 500, 5);
    expect([...m.keys()]).toEqual(['live']);
  });
});

describe('M a new link keeps removed people out for good', () => {
  const ben: Member = { id: 'member-ben-2', name: 'Ben', color: '#0D9488', joinedAt: '' };
  const cat: Member = { id: 'member-cat-3', name: 'Cat', color: '#7C3AED', joinedAt: '' };
  const get = (url: string, token?: string) => fetch(url, { headers: token ? { 'x-member-token': token } : {} }).then(async (r) => ({ status: r.status, body: await r.json() }));

  it('only an admin can make one; the old code then answers members with movedTo and everyone else with 404', async () => {
    const store = createMemoryStore();
    await serve({ store, emailDomain: 'trips.app' }, async (url) => {
      const made = await post(`${url}/api/shared`, { trip: seedTrip(), member: aki });
      const old = made.body.code as string, akiT = made.body.token as string;
      const b = await post(`${url}/api/shared/${old}/changes`, { changes: [envelope(ben.id, { kind: 'join', member: ben })] });
      const c = await post(`${url}/api/shared/${old}/changes`, { changes: [envelope(cat.id, { kind: 'join', member: cat })] });
      const benT = b.body.token as string, catT = c.body.token as string;
      // Aki removes Cat
      await post(`${url}/api/shared/${old}/changes`, { changes: [envelope(aki.id, { kind: 'removeMember', id: cat.id })] }, { 'x-member-token': akiT });

      // Ben is not an admin
      expect((await post(`${url}/api/shared/${old}/relink`, {}, { 'x-member-token': benT })).status).toBe(403);
      expect((await post(`${url}/api/shared/${old}/relink`, {})).status).toBe(403);
      const r = await post(`${url}/api/shared/${old}/relink`, {}, { 'x-member-token': akiT });
      expect(r.status).toBe(200);
      const fresh = r.body.code as string;
      expect(fresh).not.toBe(old);
      expect(r.body.inboundEmail).toBe(`trip-${fresh}@trips.app`);

      // strangers, removed Cat, and the plain solo endpoint get nothing from the old code
      expect((await get(`${url}/api/shared/${old}`)).status).toBe(404);
      expect((await get(`${url}/api/shared/${old}`, catT)).status).toBe(404);
      expect((await get(`${url}/api/trips/${old}`)).status).toBe(404);
      expect((await post(`${url}/api/shared/${old}/changes`, { changes: [envelope('member-dan-4', { kind: 'join', member: { ...ben, id: 'member-dan-4', name: 'Dan' } })] })).status).toBe(404);

      // Ben still reaches the trip with the old code, is told where it moved, and his edits land
      const pulled = await get(`${url}/api/shared/${old}?since=-1`, benT);
      expect(pulled.status).toBe(200);
      expect(pulled.body.movedTo).toBe(fresh);
      const vote = await post(`${url}/api/shared/${old}/changes`, { changes: [envelope(ben.id, { kind: 'vote', placeId: seedTrip().places[0].id, on: true })] }, { 'x-member-token': benT });
      expect(vote.status).toBe(200);
      expect(vote.body.rejected).toEqual([]);
      expect(vote.body.movedTo).toBe(fresh);
      // and with the new code, the same secret works as before
      expect((await get(`${url}/api/shared/${fresh}/config`, benT)).status).toBe(200);
      // the old codes never reach a phone
      expect((await get(`${url}/api/trips/${fresh}`)).body.previousCodes).toBeUndefined();
      expect(store.get(old)).toBeUndefined();
    });
  });
});
