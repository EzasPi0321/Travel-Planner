// The host's keys, shared with group members only: the map key on request, Claude through a capped relay.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createServer } from 'node:http';
import { CLAUDE_RELAY, createHandler } from './app';
import { createMemoryStore } from './store';
import { seedTrip } from '../src/data/seed';
import { envelope, type Member } from '../src/collab/changes';

const aki: Member = { id: 'member-aki-1', name: 'Aki', color: '#DB2777', joinedAt: '' };
const ben: Member = { id: 'member-ben-2', name: 'Ben', color: '#0D9488', joinedAt: '' };

/** Anthropic, stubbed: records what the relay sent and answers like the API. */
function stubAnthropic() {
  const real = globalThis.fetch;
  const seen: { headers: Record<string, string>; body: unknown }[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const u = String(input instanceof Request ? input.url : input);
    if (!u.startsWith('https://api.anthropic.com/')) return real(input, init);
    seen.push({ headers: init?.headers as Record<string, string>, body: JSON.parse(String(init?.body)) });
    return new Response(JSON.stringify({ id: 'msg_1', type: 'message', role: 'assistant', content: [{ type: 'text', text: 'hi' }], stop_reason: 'end_turn' }), { status: 200 });
  });
  return seen;
}
afterEach(() => { vi.restoreAllMocks(); });

async function withServer(opts: { claudeKey?: string; googleMapsKey?: string }, fn: (url: string) => Promise<void>) {
  const srv = createServer(createHandler({ store: createMemoryStore(), emailDomain: 'trips.app', ...opts }));
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', () => r()));
  try { await fn(`http://127.0.0.1:${(srv.address() as { port: number }).port}`); } finally { await new Promise<void>((r) => srv.close(() => r())); }
}
const call = (url: string, method: string, body?: unknown, token?: string) => fetch(url, {
  method, headers: { 'Content-Type': 'application/json', ...(token ? { 'x-member-token': token } : {}), 'anthropic-version': '2023-06-01', 'anthropic-beta': 'server-side-fallback-2026-07-01,some-other-beta', 'x-api-key': 'group' },
  body: body === undefined ? undefined : JSON.stringify(body),
}).then(async (r) => ({ status: r.status, body: await r.json() }));
async function group(url: string) {
  const made = await call(`${url}/api/shared`, 'POST', { trip: seedTrip(), member: aki });
  const code = made.body.code as string;
  const b = await call(`${url}/api/shared/${code}/changes`, 'POST', { changes: [envelope(ben.id, { kind: 'join', member: ben })] });
  return { code, akiToken: made.body.token as string, benToken: b.body.token as string };
}
const ask = { model: CLAUDE_RELAY.model, max_tokens: 1000, messages: [{ role: 'user', content: 'hello' }] };

describe("the host's keys", () => {
  it('K1 only members get the map key and the Claude relay; strangers and wrong secrets are refused', async () => {
    const seen = stubAnthropic();
    await withServer({ claudeKey: 'host-claude-key', googleMapsKey: 'host-maps-key' }, async (url) => {
      const { code, benToken } = await group(url);
      expect((await call(`${url}/api/shared/${code}/config`, 'GET', undefined, benToken)).body).toEqual({ claude: true, googleKey: 'host-maps-key' });
      expect((await call(`${url}/api/shared/${code}/config`, 'GET')).status).toBe(403);
      expect((await call(`${url}/api/shared/${code}/config`, 'GET', undefined, 'not-a-secret')).status).toBe(403);
      expect((await call(`${url}/api/shared/${code}/claude/v1/messages`, 'POST', ask)).status).toBe(403);
      expect(seen).toHaveLength(0);
      const ok = await call(`${url}/api/shared/${code}/claude/v1/messages`, 'POST', ask, benToken);
      expect(ok.status).toBe(200);
      expect(ok.body.content[0].text).toBe('hi');
      // the host's key is added on the server, the member's placeholder never reaches Anthropic, unknown betas are dropped
      expect(seen[0].headers['x-api-key']).toBe('host-claude-key');
      expect(seen[0].headers['anthropic-beta']).toBe('server-side-fallback-2026-07-01');
      expect(seen[0].body).toEqual(ask);
      // the key itself is never sent back to anyone
      expect(JSON.stringify(ok.body)).not.toContain('host-claude-key');
    });
  });

  it('K2 the relay answers only the app\'s own requests: its model, a capped answer size, no streaming', async () => {
    const seen = stubAnthropic();
    await withServer({ claudeKey: 'host-claude-key' }, async (url) => {
      const { code, akiToken } = await group(url);
      const send = (b: unknown) => call(`${url}/api/shared/${code}/claude/v1/messages`, 'POST', b, akiToken);
      expect((await send({ ...ask, model: 'claude-fable-5-2' })).status).toBe(400);
      expect((await send({ ...ask, max_tokens: CLAUDE_RELAY.maxTokens + 1 })).status).toBe(400);
      expect((await send({ ...ask, stream: true })).status).toBe(400);
      expect(seen).toHaveLength(0);
      expect((await call(`${url}/api/shared/${code}/config`, 'GET', undefined, akiToken)).body).toEqual({ claude: true, googleKey: null });
    });
  });

  it('K2b a request with four full-size screenshots reaches Anthropic; one far over the limit is refused before it is read', async () => {
    const seen = stubAnthropic();
    await withServer({ claudeKey: 'host-claude-key' }, async (url) => {
      const { code, akiToken } = await group(url);
      const data = '/9j/' + 'A'.repeat(CLAUDE_RELAY.maxPictureChars - 4);
      const body = (n: number) => ({ ...ask, messages: [{ role: 'user', content: [...Array.from({ length: n }, () => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } })), { type: 'text', text: 'hi' }] }] });
      const send = (b: unknown) => call(`${url}/api/shared/${code}/claude/v1/messages`, 'POST', b, akiToken);
      expect((await send(body(4))).status).toBe(200);
      expect(seen[0].body).toEqual(body(4));
      expect((await send(body(5)).catch(() => ({ status: 413 }))).status).toBe(413);
      expect(seen).toHaveLength(1);
    });
  });

  it('K3 each member is capped per hour, and one member hitting the cap does not stop another', async () => {
    stubAnthropic();
    await withServer({ claudeKey: 'host-claude-key' }, async (url) => {
      const { code, akiToken, benToken } = await group(url);
      const send = (t: string) => call(`${url}/api/shared/${code}/claude/v1/messages`, 'POST', ask, t);
      for (let i = 0; i < CLAUDE_RELAY.perMemberPerHour; i++) expect((await send(akiToken)).status).toBe(200);
      const over = await send(akiToken);
      expect(over.status).toBe(429);
      expect(over.body.error.type).toBe('rate_limit_error');
      expect((await send(benToken)).status).toBe(200);
    });
  });

  it('K4 with no key on the server, members are told so and nothing is sent', async () => {
    const seen = stubAnthropic();
    await withServer({}, async (url) => {
      const { code, akiToken } = await group(url);
      expect((await call(`${url}/api/shared/${code}/config`, 'GET', undefined, akiToken)).body).toEqual({ claude: false, googleKey: null });
      expect((await call(`${url}/api/shared/${code}/claude/v1/messages`, 'POST', ask, akiToken)).status).toBe(404);
      expect(seen).toHaveLength(0);
    });
  });

  it('K5 a member an admin removes loses the shared keys at once, and the server refuses their changes', async () => {
    stubAnthropic();
    await withServer({ claudeKey: 'host-claude-key', googleMapsKey: 'host-maps-key' }, async (url) => {
      const { code, akiToken, benToken } = await group(url);
      // ben is not the admin: he cannot remove aki
      const tried = await call(`${url}/api/shared/${code}/changes`, 'POST', { changes: [envelope(ben.id, { kind: 'removeMember', id: aki.id })] }, benToken);
      expect(tried.body.state.removed).toBeUndefined();
      const out = await call(`${url}/api/shared/${code}/changes`, 'POST', { changes: [envelope(aki.id, { kind: 'removeMember', id: ben.id })] }, akiToken);
      expect(out.body.state.removed).toEqual([ben.id]);
      expect((await call(`${url}/api/shared/${code}/config`, 'GET', undefined, benToken)).status).toBe(403);
      expect((await call(`${url}/api/shared/${code}/claude/v1/messages`, 'POST', ask, benToken)).status).toBe(403);
      const later = envelope(ben.id, { kind: 'addTodo', todo: { id: 't1', text: 'still here?' } });
      const sent = await call(`${url}/api/shared/${code}/changes`, 'POST', { changes: [later] }, benToken);
      expect(sent.body.rejected).toEqual([later.id]);
      expect(sent.body.token).toBeUndefined();
      expect((await call(`${url}/api/shared/${code}/config`, 'GET', undefined, akiToken)).status).toBe(200);
    });
  });
});
