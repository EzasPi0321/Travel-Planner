// The three gaps from the security audit (17 Dec 2026): the Claude relay, hand-made trips, and unlimited solo trips.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createServer } from 'node:http';
import { CLAUDE_RELAY, createHandler, relayRequestProblem } from './app';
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
