// Keeps the app usable with no network (ferries, rural Okinawa): the page and its files come from this cache.
// The build (vite.config.ts, swPrecache) fills in BUILD and PRECACHE, so every version installs all of its own files
// at once and drops the last version's. Left as they are here, the worker only caches what the app loads.
const BUILD = 'dev';
const PRECACHE = [];
const CACHE = `travel-planner-${BUILD}`;
/** Map tiles, fonts and style from OpenFreeMap that this phone has already shown: the map still draws offline. */
const TILES = 'travel-planner-tiles-v1';
const TILE_HOST = 'tiles.openfreemap.org';
const TILE_MAX = 1200;
/** On a weak signal, wait this long for a new page before opening the saved one. */
const NAV_WAIT_MS = 3500;

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    await c.addAll(['./', './index.html', './icon.svg', './apple-touch-icon.png', './manifest.webmanifest']).catch(() => {});
    // one file that fails must not stop the rest: the app also caches what it loads
    await Promise.allSettled(PRECACHE.map((u) => c.add(u)));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => k !== CACHE && k !== TILES).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

/** A built file, never the page sent in its place (an old server answered unknown paths with the page). */
const isFile = (res) => res.ok && !(res.headers.get('content-type') || '').includes('text/html');

function savePage(res) {
  if (res.ok && (res.headers.get('content-type') || '').includes('text/html')) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put('./index.html', copy)); }
  return res;
}

let tilePuts = 0;
async function trimTiles() {
  const c = await caches.open(TILES);
  const keys = await c.keys();
  // the oldest first: the cache keeps them in the order they were added
  await Promise.all(keys.slice(0, Math.max(0, keys.length - TILE_MAX)).map((k) => c.delete(k)));
}

async function tile(req, url) {
  const c = await caches.open(TILES);
  // tiles, fonts and icons never change at their address; the map's index (no file ending) does, so it is network first
  const fixed = /\.(pbf|png|webp|jpg|json)$/i.test(url.pathname);
  if (fixed) {
    const hit = await c.match(req);
    if (hit) return hit;
  }
  const net = fetch(req).then(async (res) => {
    if (res.ok) {
      // a phone with no room left still gets its tile
      await c.put(req, res.clone()).catch(() => {});
      if (++tilePuts % 50 === 0) void trimTiles();
    }
    return res;
  });
  const saved = fixed ? undefined : await c.match(req);
  if (!saved) return net;
  // the map's index: a phone just opened may wait a long time for it, and the map is blank until it comes
  const late = new Promise((done) => setTimeout(() => done(saved), NAV_WAIT_MS));
  return Promise.race([net.then((res) => (res.ok ? res : saved), () => saved), late]);
}

async function page(req) {
  const saved = await caches.match('./index.html');
  // a server that answers with an error (stopped, restarting) still gets the saved app, which then says it is offline
  const net = fetch(req).then((res) => (res.ok || !saved ? savePage(res) : saved));
  if (!saved) return net;
  // the newest page when it comes in time; the saved one when the signal is too weak, while the new one still saves
  const late = new Promise((done) => setTimeout(() => done(saved), NAV_WAIT_MS));
  return Promise.race([net.catch(() => saved), late]);
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.hostname === TILE_HOST) { e.respondWith(tile(req, url)); return; }
  // live data from the sync server is never cached: a cached answer would hide friends' changes
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  if (req.mode === 'navigate') { e.respondWith(page(req)); return; }
  // built files have hashed names, so cache first is safe
  e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => {
    if (isFile(res)) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
    return res;
  })));
});
