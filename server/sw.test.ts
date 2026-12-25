// Lives with the server tests: it needs Node (fs, vm), and src/ is type-checked for the browser only.
// The offline worker (public/sw.js), run against a fake network and cache: what a phone gets on a weak signal, with
// no signal, and when the server answers with an error.
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';

type Handler = (e: { request: Request; respondWith: (p: Promise<Response>) => void; waitUntil: (p: Promise<unknown>) => void }) => void;

function worker(net: (req: Request) => Promise<Response>, opts: { precache?: string[] } = {}) {
  const handlers: Record<string, Handler> = {};
  const store = new Map<string, Map<string, Response>>();
  const open = async (name: string) => {
    if (!store.has(name)) store.set(name, new Map());
    const m = store.get(name)!;
    const key = (r: Request | string) => new URL(typeof r === 'string' ? r : r.url, 'https://app.test/').href;
    return {
      match: async (r: Request | string) => m.get(key(r))?.clone(),
      put: async (r: Request | string, res: Response) => { m.set(key(r), res); },
      add: async (u: string) => { const res = await net(new Request(key(u))); if (!res.ok) throw new Error('bad'); m.set(key(u), res); },
      addAll: async (us: string[]) => { for (const u of us) { const res = await net(new Request(key(u))); m.set(key(u), res); } },
      keys: async () => [...m.keys()].map((k) => new Request(k)),
      delete: async (r: Request) => m.delete(key(r)),
    };
  };
  const caches = {
    open,
    keys: async () => [...store.keys()],
    delete: async (k: string) => store.delete(k),
    match: async (r: Request | string) => { for (const n of store.keys()) { const hit = await (await open(n)).match(r); if (hit) return hit; } return undefined; },
  };
  let src = readFileSync('public/sw.js', 'utf8');
  if (opts.precache) src = src.replace('const PRECACHE = [];', `const PRECACHE = ${JSON.stringify(opts.precache)};`);
  const self = { location: new URL('https://app.test/'), addEventListener: (t: string, h: Handler) => { handlers[t] = h; }, skipWaiting: async () => {}, clients: { claim: async () => {} } };
  runInNewContext(src, { self, caches, fetch: (r: Request) => net(r), URL, Request, Response, Promise, setTimeout });
  const run = async (type: 'install' | 'activate') => { let p: Promise<unknown> = Promise.resolve(); handlers[type]({ request: new Request('https://app.test/'), respondWith: () => {}, waitUntil: (x) => { p = x; } }); await p; };
  const get = (url: string, mode: RequestMode = 'cors') => {
    let out: Promise<Response> | null = null;
    const request = new Request(url);
    Object.defineProperty(request, 'mode', { value: mode });
    handlers.fetch({ request, respondWith: (p) => { out = p; }, waitUntil: () => {} });
    return out as Promise<Response> | null;
  };
  return { run, get, store };
}

const page = (body: string, status = 200) => new Response(body, { status, headers: { 'content-type': 'text/html' } });
const js = (body: string) => new Response(body, { headers: { 'content-type': 'text/javascript' } });
const offline = () => Promise.reject(new TypeError('Failed to fetch'));

describe('offline worker', () => {
  it('W1 installs this build\'s files, so every screen opens with no signal later', async () => {
    const w = worker(async (r) => (r.url.endsWith('.js') ? js('x') : page('app')), { precache: ['./assets/AddPlaceSheet-1.js', './assets/MapView-2.js'] });
    await w.run('install');
    const files = [...w.store.values()].flatMap((m) => [...m.keys()]);
    expect(files).toEqual(expect.arrayContaining(['https://app.test/assets/AddPlaceSheet-1.js', 'https://app.test/assets/MapView-2.js', 'https://app.test/index.html']));
  });

  it('W2 with no signal the saved app opens at once', async () => {
    let online = true;
    const w = worker((r) => (online ? Promise.resolve(page(`v1 ${r.url}`)) : offline()));
    await w.run('install');
    online = false;
    const res = await w.get('https://app.test/?join=abcd', 'navigate')!;
    expect(await res.text()).toContain('v1');
  });

  it('W3 on a weak signal the saved app opens after a short wait, not when the network gives up', async () => {
    let slow = false;
    const w = worker((r) => (slow ? new Promise<Response>(() => {}) : Promise.resolve(page(`v1 ${r.url}`))));
    await w.run('install');
    slow = true;
    const t0 = Date.now();
    const res = await w.get('https://app.test/', 'navigate')!;
    expect(await res.text()).toContain('v1');
    expect(Date.now() - t0).toBeLessThan(6000);
  }, 10_000);

  it('W4 a server answering with an error still opens the saved app', async () => {
    let down = false;
    const w = worker(async (r) => (down ? page('502 Bad Gateway', 502) : page(`v1 ${r.url}`)));
    await w.run('install');
    down = true;
    const res = await w.get('https://app.test/', 'navigate')!;
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('v1');
  });

  it('W5 a page sent in place of a missing script is never kept as that script', async () => {
    const w = worker(async () => page('index'));
    await (await w.get('https://app.test/assets/Old-1.js'))!.text();
    await new Promise((r) => setTimeout(r, 0));
    const kept = [...w.store.values()].some((m) => m.has('https://app.test/assets/Old-1.js'));
    expect(kept).toBe(false);
  });

  it('W6 map tiles already seen still draw with no signal; live trip data is never cached', async () => {
    let online = true;
    const w = worker(async (r) => { if (!online) throw new TypeError('Failed to fetch'); return new Response(`tile ${r.url}`, { headers: { 'content-type': 'application/x-protobuf' } }); });
    const url = 'https://tiles.openfreemap.org/planet/20250101/14/14552/6451.pbf';
    await (await w.get(url))!.text();
    online = false;
    expect(await (await w.get(url))!.text()).toBe(`tile ${url}`);
    expect(w.get('https://app.test/api/shared/abcd?since=3')).toBeNull();
  });

  it('W8 the map\'s index comes from the phone when the network fails, hangs or answers with an error', async () => {
    let mode: 'ok' | 'fail' | 'hang' | '503' = 'ok';
    const w = worker(() => (mode === 'ok' ? Promise.resolve(new Response('index')) : mode === 'fail' ? offline() : mode === '503' ? Promise.resolve(new Response('no', { status: 503 })) : new Promise<Response>(() => {})));
    const url = 'https://tiles.openfreemap.org/planet';
    expect(await (await w.get(url)!).text()).toBe('index');
    for (mode of ['fail', '503', 'hang'] as const) expect(await (await w.get(url)!).text(), mode).toBe('index');
  }, 10_000);

  it('W7 a new version keeps the one before it for pages still open, drops older ones, and keeps the map tiles', async () => {
    const w = worker(async () => js('x'));
    for (const v of ['v2', 'v3']) w.store.set(`travel-planner-${v}`, new Map([[`https://app.test/assets/${v}.js`, js(v)]]));
    w.store.set('travel-planner-tiles-v1', new Map([['https://tiles.openfreemap.org/x.pbf', js('t')]]));
    await w.run('install');
    await w.run('activate');
    expect([...w.store.keys()].sort()).toEqual(['travel-planner-dev', 'travel-planner-tiles-v1', 'travel-planner-v3']);
    expect(await (await w.get('https://app.test/assets/v3.js'))!.text()).toBe('v3');
  });

  it('W9 a new version that did not all arrive does not take over, and carries on where it stopped', async () => {
    let bad = true; const asked: string[] = [];
    const w = worker(async (r) => { asked.push(r.url); if (bad && r.url.includes('MapView')) throw new TypeError('Load failed'); return r.url.endsWith('.js') ? js('x') : page('app'); }, { precache: ['./assets/index-1.js', './assets/MapView-2.js'] });
    await expect(w.run('install')).rejects.toThrow('not all');
    bad = false; asked.length = 0;
    await w.run('install');
    expect(asked).toEqual(['https://app.test/assets/MapView-2.js']);
  });

  it('W10 a built file whose request is lost is asked for again, so Safari never sees it fail', async () => {
    let n = 0;
    const w = worker(async () => { if (++n < 3) throw new TypeError('Load failed'); return js('map'); });
    expect(await (await w.get('https://app.test/assets/MapView-9.js'))!.text()).toBe('map');
    expect(n).toBe(3);
  }, 10_000);

  it('W11 a newer page is shown but not kept for offline use: this version does not have its files', async () => {
    let v = 1; let up = true;
    const w = worker((r) => (!up ? offline() : Promise.resolve(r.url.endsWith('.js') ? js('x') : page(`<script src="/assets/index-${v}.js"></script>`))), { precache: ['./assets/index-1.js'] });
    await w.run('install');
    v = 2;
    expect(await (await w.get('https://app.test/', 'navigate'))!.text()).toContain('index-2');
    await new Promise((r) => setTimeout(r, 10));
    up = false;
    expect(await (await w.get('https://app.test/', 'navigate'))!.text()).toContain('index-1');
  });
});
