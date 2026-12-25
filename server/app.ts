import { randomBytes } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Trip } from '../src/types';
import { parseEmail } from '../src/import/parse';
import { toBooking } from '../src/import/toBookings';
import { addBookings } from '../src/plan/trip';
import { keepSnapshot } from './snapshots';
import { AI_MODEL } from '../src/import/model';
import type { StoredTrip, TripStore } from './store';
import { adminsOf, applyAll, applyNoting, envelope, forPhone, startShared, type Envelope, type Member } from '../src/collab/changes';
import { checkEnvelope, checkTrip, tripProblem } from '../src/collab/schema';
import { createHash, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { extname, join, normalize as normPath, resolve as resolvePath, sep } from 'node:path';
import { createFoodSearch } from './food';
import { PRINT_SCRIPT } from '../src/features/export/printItinerary';

/** Sent with every answer: no sniffing a file as another type, no framing by other sites, HTTPS from now on. */
const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  // browsers ignore this over plain http (Wi-Fi, localhost), so it only takes effect on the https host
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
};
/** What the app's page may load. Scripts: only the app's own files, Google Maps, and the print tab's one script (by hash).
 *  Data and images may come from any https address, because the map tiles, place search, routing, exchange rates,
 *  Claude and a sync server the traveller picks all live elsewhere. */
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  `script-src 'self' 'sha256-${createHash('sha256').update(PRINT_SCRIPT).digest('base64')}' https://*.googleapis.com https://*.gstatic.com https://*.google.com https://*.ggpht.com https://*.googleusercontent.com`,
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  "img-src 'self' data: blob: https:",
  "connect-src 'self' https: http://localhost:* http://127.0.0.1:*",
  "worker-src 'self' blob:",
  'frame-src https://*.google.com',
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

export interface ServerOptions {
  store: TripStore;
  emailDomain?: string;
  aiRead?: (text: string) => Promise<ReturnType<typeof parseEmail>>;
  /** when set, POST /api/inbound must send it in the x-inbound-secret header (set the same value in your mail provider's webhook) */
  inboundSecret?: string;
  /** refuse forwarded email altogether while no inboundSecret is set (the real server sets this; tests may leave it off) */
  requireInboundSecret?: boolean;
  /** a built web app (vite build output) to serve, so the share link and the app share one address */
  staticDir?: string;
  /** addresses phones on the same Wi-Fi can open (http://192.168.x.x:8787). A share link made on this computer's
   *  own address (127.0.0.1, localhost) uses one of these instead, because on a phone 127.0.0.1 is the phone. */
  lanUrls?: string[];
  /** the host's Claude key: group members' Claude requests are sent with it (members only, capped per person) */
  claudeKey?: string;
  /** the server's public https address when it runs behind a tunnel or a host (npm run anywhere): share links use it */
  publicUrl?: string;
  /** the host's Google Maps browser key, handed to group members; restrict it to the app's address in Google Cloud */
  googleMapsKey?: string;
  /** a second Google key used only here on the server, for restaurant search: it never reaches a browser, so it can be
   *  restricted to the Places API and this server, while googleMapsKey stays locked to the app's web address */
  googlePlacesServerKey?: string;
  /** stands in for Google in tests; the food search uses googleMapsKey on the server and never sends it to a browser */
  fetchImpl?: typeof fetch;
}

function json(res: ServerResponse, status: number, body: unknown) {
  const text = JSON.stringify(body);
  // a whole trip is a few hundred KB of text and every change answers with one: compressed it is about a tenth
  const zip = text.length > 1400 && /\bgzip\b/.test(String(res.req?.headers['accept-encoding'] ?? ''));
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    ...(zip ? { 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' } : {}),
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
    // any header: the Anthropic library the app uses sends its own (x-api-key, anthropic-version, x-stainless-*)
    'Access-Control-Allow-Headers': '*',
    'Cache-Control': 'no-store',
    ...SECURITY_HEADERS,
  });
  res.end(zip ? gzipSync(text) : text);
}

const MAX_TRIPS = 500;
const STALE_TRIP_MS = 30 * 24 * 3600_000;
function clientIp(req: IncomingMessage): string {
  const flyIp = process.env.FLY_APP_NAME ? req.headers['fly-client-ip'] : undefined;
  const behindProxy = process.env.TRUST_PROXY === '1' || !!process.env.RAILWAY_ENVIRONMENT || !!process.env.RAILWAY_PUBLIC_DOMAIN;
  return typeof flyIp === 'string' && flyIp.trim()
    ? flyIp.trim()
    : (behindProxy && typeof req.headers['x-forwarded-for'] === 'string'
      ? req.headers['x-forwarded-for'].split(',').pop()?.trim()
      : req.socket.remoteAddress) ?? 'local';
}
/** Forget counters whose window is over, once a map grows: one address per visitor would otherwise pile up for ever. */
export function pruneCounters(m: Map<string, { resetAt: number }>, now = Date.now(), over = 5000) {
  if (m.size <= over) return;
  for (const [k, v] of m) if (now > v.resetAt) m.delete(k);
}
function rateOkIn(buckets: Map<string, { count: number; resetAt: number }>, req: IncomingMessage, key: string, max: number, windowMs: number): boolean {
  const k = `${key}:${clientIp(req)}`;
  const now = Date.now();
  pruneCounters(buckets, now);
  const cur = buckets.get(k);
  if (!cur || now > cur.resetAt) {
    buckets.set(k, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (cur.count >= max) return false;
  cur.count++;
  return true;
}

function hasRoom(store: TripStore): boolean {
  const cutoff = Date.now() - STALE_TRIP_MS;
  const active = store.all().filter((r) => Date.parse(r.updatedAt) >= cutoff);
  return active.length < MAX_TRIPS;
}

async function readBody(req: IncomingMessage, max = 1_000_000): Promise<string> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const b = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += b.length;
    if (total > max) throw new Error('Payload too large');
    chunks.push(b);
  }
  return Buffer.concat(chunks).toString('utf8');
}

export function extractTripId(toAddress: string): string | null {
  const m = /trip-([a-z0-9]{4,24})@/i.exec(toAddress);
  return m ? m[1].toLowerCase() : null;
}

/**
 * Save a solo trip a device sent. `base` is the rev that device last had; without it (an app from before revs) the save
 * is taken as it is. Another device saved since then: refused, so an old copy never quietly replaces newer changes.
 * Bookings that came by email and that the device has not seen are kept; one it had and removed stays removed.
 */
export function saveSolo(rec: StoredTrip, trip: Trip, from: { base?: number; device?: string }, now: string): StoredTrip | null {
  const rev = rec.rev ?? 1, savedRev = rec.savedRev ?? rev;
  const { base, device } = from;
  // a device's own last save counts as seen: its answer may have been lost on the way back
  if (base !== undefined && base < savedRev && !(device && device === rec.savedBy)) return null;
  // before revs, which bookings came by email was not written down: with any email in the log, all of them may have
  const emailed = rec.emailed ?? (rec.forwardedLog.length && base === undefined ? rec.trip.bookings.map((b) => ({ id: b.id, rev })) : []);
  const has = new Set(trip.bookings.map((b) => b.id));
  const unseen = emailed.filter((e) => !has.has(e.id) && (base === undefined || e.rev > base));
  const back = rec.trip.bookings.filter((b) => unseen.some((e) => e.id === b.id));
  const merged = back.length ? addBookings(trip, back).trip : trip;
  return { ...rec, trip: merged, rev: rev + 1, savedRev: rev + 1, savedBy: device, updatedAt: now,
    // still marked for an app without revs; one with revs has them from this answer on
    emailed: base === undefined ? unseen : unseen.map((e) => ({ ...e, rev: rev + 1 })) };
}

/** 20 characters from a-z0-9: about 103 random bits, too many to guess or enumerate. */
export function newTripCode(): string {
  const abc = 'abcdefghijklmnopqrstuvwxyz0123456789';
  return Array.from(randomBytes(20), (b) => abc[b % abc.length]).join('');
}

const EMAIL_MEMBER: Member = { id: 'email', name: 'Forwarded email', color: '#475569', joinedAt: '1970-01-01T00:00:00Z' };
const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.woff2': 'font/woff2', '.woff': 'font/woff', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.txt': 'text/plain; charset=utf-8', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.ico': 'image/x-icon' };

function validMember(m: unknown): m is Member {
  const x = m as Member;
  return !!x && typeof x.id === 'string' && /^[a-z0-9-]{6,40}$/i.test(x.id) && typeof x.name === 'string' && x.name.trim().length > 0 && x.name.length <= 40
    && typeof x.color === 'string' && /^#[0-9a-f]{6}$/i.test(x.color);
}

/** A trip record as it may be sent to a phone: never the members' secret hashes or the restore points. */
export function publicRecord(rec: StoredTrip) {
  const { tokens: _t, deviceTokens: _d, snapshots: _s, previousCodes: _p, savedBy: _b, emailed: _e, ...rest } = rec;
  // a trip saved before revs existed counts as rev 1, and the phone must know: without it, its next save looks like
  // one from an old app and quietly replaces another device's
  const rev = rec.rev ?? 1;
  return { ...rest, rev, savedRev: rec.savedRev ?? rev };
}

/** Compare two secrets in a time that does not depend on where they first differ. */
export function sameSecret(given: unknown, want: string): boolean {
  if (typeof given !== 'string') return false;
  const a = createHash('sha256').update(given).digest(), b = createHash('sha256').update(want).digest();
  return timingSafeEqual(a, b);
}

const hashToken = (t: string) => createHash('sha256').update(t).digest('hex');
/** Does this secret speak for this member: their first device's, or one the host made for another device. */
const tokenFits = (rec: Pick<StoredTrip, 'deviceTokens'>, tokens: Record<string, string>, id: string, token: string) =>
  !!token && (hashToken(token) === tokens[id] || !!rec.deviceTokens?.[id]?.includes(hashToken(token)));

/** A request from the trip server's own computer, typed into its own browser: never one that came through the tunnel
 *  (cloudflared connects from this computer too, but adds its headers and keeps the public host name), a proxy or Wi-Fi. */
export function fromHostComputer(req: Pick<IncomingMessage, 'headers' | 'socket'>): boolean {
  const ip = req.socket.remoteAddress ?? '';
  const loop = ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
  const host = String(req.headers.host ?? '').replace(/:\d+$/, '').toLowerCase();
  const localName = host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
  const proxied = ['cf-connecting-ip', 'cf-ray', 'x-forwarded-for', 'x-forwarded-host', 'fly-client-ip', 'x-real-ip', 'forwarded'].some((h) => h in req.headers);
  // a page from another site open in the host's own browser sends its Origin: only the app's own pages, on this computer, may ask
  const origin = req.headers.origin;
  let ownPage = true;
  if (origin !== undefined) {
    try { ownPage = ['localhost', '127.0.0.1', '[::1]'].includes(new URL(String(origin)).hostname.toLowerCase()); } catch { ownPage = false; }
  }
  return loop && localName && !proxied && ownPage;
}
/** a secret for one member of one trip: the server keeps only its hash, the member's device keeps the secret */
const issueToken = () => randomBytes(24).toString('base64url');
/** old codes of a trip whose members' devices may still use them (a phone offline for weeks comes back with one) */
const PREVIOUS_CODES_KEPT = 10;

/** The only model and the largest answer a member's Claude request may ask for, and how many each member may send. */
export const CLAUDE_RELAY = {
  model: AI_MODEL, maxTokens: 16000, perMemberPerHour: 40, perTripPerDay: 300, betas: ['server-side-fallback-2026-07-01'],
  /** every trip on this server together: anyone can start a trip, so the per-trip cap alone does not bound the bill */
  perServerPerDay: 1000,
  /** the whole request as JSON: the app's largest (a long confirmation email, a big trip's ideas prompt) stays well under */
  maxRequestChars: 200_000,
  /** screenshots of a post (src/features/suggest/fromPost.ts), shrunk on the phone first; counted apart from the text */
  maxPictures: 4, maxPictureChars: 700_000,
  timeoutMs: 300_000,
};

/** The fields the app's own Claude features send (email reader, ideas, place and hotel suggestions). Anything else,
 *  such as tools, tool_choice, mcp_servers, thinking or metadata, would turn the host's key into a general Claude proxy. */
const RELAY_FIELDS = new Set(['model', 'max_tokens', 'messages', 'system', 'output_config', 'fallbacks']);

/** The base64 of a JPEG picture block exactly as the app sends it, or null for anything else. */
function pictureData(b: unknown): string | null {
  if (!b || typeof b !== 'object' || (b as { type?: unknown }).type !== 'image' || !Object.keys(b).every((k) => k === 'type' || k === 'source')) return null;
  const s = (b as { source?: unknown }).source as Record<string, unknown> | null | undefined;
  if (!s || typeof s !== 'object' || Object.keys(s).some((k) => !['type', 'media_type', 'data'].includes(k))) return null;
  // a JPEG file always starts with these bytes
  return s.type === 'base64' && s.media_type === 'image/jpeg' && typeof s.data === 'string' && s.data.startsWith('/9j/') ? s.data : null;
}
const picturesIn = (body: Record<string, unknown>): string[] => (Array.isArray(body.messages) ? body.messages : [])
  .flatMap((m) => { const c = (m as { content?: unknown } | null)?.content; return Array.isArray(c) ? c.map(pictureData).filter((d): d is string => d !== null) : []; });

/** Why a member's request may not use the host's key, or null when it is one the app itself would send. */
export function relayRequestProblem(body: Record<string, unknown>, rawLength: number): string | null {
  const extra = Object.keys(body).filter((k) => !RELAY_FIELDS.has(k));
  if (extra.length) return `The trip's Claude key does not accept ${extra.join(', ')}.`;
  if (body.model !== CLAUDE_RELAY.model || typeof body.max_tokens !== 'number' || !Number.isInteger(body.max_tokens) || body.max_tokens < 1 || body.max_tokens > CLAUDE_RELAY.maxTokens) {
    return `The trip's Claude key only answers ${CLAUDE_RELAY.model} requests of up to ${CLAUDE_RELAY.maxTokens} tokens.`;
  }
  const pictures = picturesIn(body);
  if (pictures.length > CLAUDE_RELAY.maxPictures || pictures.some((d) => d.length > CLAUDE_RELAY.maxPictureChars)) return 'Those pictures are too many or too large for the trip\'s Claude key.';
  if (rawLength - pictures.reduce((n, d) => n + d.length, 0) > CLAUDE_RELAY.maxRequestChars) return 'That request is too long for the trip\'s Claude key.';
  if (body.system !== undefined && typeof body.system !== 'string') return 'The system prompt must be plain text.';
  if (body.fallbacks !== undefined && body.fallbacks !== 'default') return 'Only the default fallback is allowed.';
  if (body.output_config !== undefined) {
    const oc = body.output_config as Record<string, unknown> | null;
    if (!oc || typeof oc !== 'object' || Object.keys(oc).some((k) => k !== 'effort' && k !== 'format')) return 'Unsupported output settings.';
    if (oc.effort !== undefined && !['low', 'medium', 'high'].includes(oc.effort as string)) return 'Unsupported effort.';
    const f = oc.format as Record<string, unknown> | undefined;
    if (f !== undefined && (!f || typeof f !== 'object' || f.type !== 'json_schema')) return 'Only a JSON schema answer format is allowed.';
  }
  // text and JPEG pictures sent inside the request: no web addresses (nothing may be fetched), documents, tool results or other blocks
  const allowed = (c: unknown) => typeof c === 'string' || (Array.isArray(c) && c.length > 0 && c.every((b) => pictureData(b) !== null
    || (!!b && typeof b === 'object' && (b as { type?: unknown }).type === 'text' && typeof (b as { text?: unknown }).text === 'string'
      && Object.keys(b).every((k) => k === 'type' || k === 'text'))));
  const msgs = body.messages;
  if (!Array.isArray(msgs) || !msgs.length || msgs.length > 20
    || !msgs.every((m) => !!m && typeof m === 'object' && ((m as { role?: unknown }).role === 'user' || (m as { role?: unknown }).role === 'assistant')
      && Object.keys(m).every((k) => k === 'role' || k === 'content') && allowed((m as { content?: unknown }).content))) {
    return 'Messages must be text or JPEG pictures from the user or the assistant.';
  }
  return null;
}

export function createHandler({ store, emailDomain, aiRead, inboundSecret, requireInboundSecret, staticDir, lanUrls = [], claudeKey, googleMapsKey, googlePlacesServerKey, publicUrl, fetchImpl }: ServerOptions) {
  // until a server-only key is set, the browser key is used here too (it then cannot be locked to the web address)
  // this server's own counters (a test that starts a fresh server starts with fresh ones)
  const buckets = new Map<string, { count: number; resetAt: number }>();
  const rateOk = (req: IncomingMessage, key: string, max: number, windowMs: number) => rateOkIn(buckets, req, key, max, windowMs);
  const foodSearch = createFoodSearch({ key: googlePlacesServerKey ?? googleMapsKey, fetchImpl });
  const relayCounts = new Map<string, { count: number; resetAt: number }>();
  const relayOk = (k: string, max: number, ms: number) => {
    const now = Date.now(); pruneCounters(relayCounts, now); const cur = relayCounts.get(k);
    if (!cur || now > cur.resetAt) { relayCounts.set(k, { count: 1, resetAt: now + ms }); return true; }
    if (cur.count >= max) return false;
    cur.count++; return true;
  };
  /** the member a request speaks for, from its secret; null for anyone else */
  const memberOf = (rec: StoredTrip, token: string) => {
    if (!token) return null;
    const h = hashToken(token);
    const id = Object.entries(rec.tokens ?? {}).find(([, v]) => v === h)?.[0]
      ?? Object.entries(rec.deviceTokens ?? {}).find(([, v]) => v.includes(h))?.[0] ?? null;
    return id && !rec.shared?.removed?.includes(id) ? id : null;
  };
  return async (req: IncomingMessage, res: ServerResponse) => {
    if (req.method === 'OPTIONS') return json(res, 204, {});
    const url = new URL(req.url ?? '/', 'http://localhost');
    const path = url.pathname;

    try {
      if (req.method === 'GET' && path === '/api/health') {
        return json(res, 200, { ok: true, emailDomain: emailDomain ?? null, lanUrls, publicUrl: publicUrl ?? null });
      }

      // ---- restaurants near a stop, with Google ratings: the key stays here, results are cached and capped ----
      if (req.method === 'GET' && path === '/api/food/nearby') {
        const r = await foodSearch(url.searchParams, clientIp(req));
        return json(res, r.status, r.body);
      }

      // ---- the host's own computer: every trip this server keeps, so a trip is never stuck in one browser ----
      if (path === '/api/host/trips' || path.startsWith('/api/host/trips/')) {
        if (!fromHostComputer(req)) return json(res, 403, { error: 'Only the computer running the trip server can list its trips. Open http://localhost:8787 there.' });
        if (req.method === 'GET' && path === '/api/host/trips') {
          const trips = store.all().map((r) => {
            const t = r.shared?.trip ?? r.trip;
            const members = r.shared ? r.shared.members.filter((m) => m.id !== EMAIL_MEMBER.id && !r.shared!.removed?.includes(m.id)).map((m) => ({ id: m.id, name: m.name })) : [];
            return { code: r.id, kind: r.shared ? 'group' : 'solo', name: t.name, start: t.start, end: t.end, places: t.places.length, bookings: t.bookings.length, updatedAt: r.updatedAt, members };
          }).sort((x, y) => y.updatedAt.localeCompare(x.updatedAt));
          return json(res, 200, { trips });
        }
        // reopen a group trip as one of its members on this browser: a new secret for this device, the member's others still work
        const open = /^\/api\/host\/trips\/([a-z0-9]{4,24})\/open$/i.exec(path);
        if (req.method === 'POST' && open) {
          // the body first: a change a friend sends while it is read must not be written over
          const body = JSON.parse(await readBody(req) || '{}') as { memberId?: string };
          const rec = store.get(open[1].toLowerCase());
          if (!rec?.shared) return json(res, 404, { error: 'No group trip with that code' });
          const m = rec.shared.members.find((x) => x.id === body.memberId && x.id !== EMAIL_MEMBER.id);
          if (!m || rec.shared.removed?.includes(m.id)) return json(res, 404, { error: 'That person is not in this trip' });
          const token = issueToken();
          const deviceTokens = { ...(rec.deviceTokens ?? {}), [m.id]: [...(rec.deviceTokens?.[m.id] ?? []), hashToken(token)].slice(-8) };
          store.set({ ...rec, deviceTokens });
          return json(res, 200, { code: rec.id, memberId: m.id, token });
        }
        return json(res, 404, { error: 'Not found' });
      }

      // ---- shared trips: a change log applied in arrival order ----
      if (req.method === 'POST' && path === '/api/shared') {
        if (!rateOk(req, 'create', 30, 3600_000)) return json(res, 429, { error: 'Too many trips created from this address. Try again later.' });
        if (!hasRoom(store)) return json(res, 503, { error: 'Trip limit reached on this server' });
        const body = JSON.parse(await readBody(req) || '{}') as { trip?: unknown; member?: Member };
        // the starting trip goes to every friend who opens the link, so it is checked as strictly as a change
        const trip = checkTrip(body.trip);
        if (!trip) return json(res, 400, { error: tripProblem(body.trip) });
        if (!validMember(body.member)) return json(res, 400, { error: 'Pick a name (up to 40 characters) and a colour' });
        const id = newTripCode();
        const member = { id: body.member.id, color: body.member.color, name: body.member.name.trim(), joinedAt: new Date().toISOString() };
        const token = issueToken();
        let shared = startShared(trip);
        shared = applyAll(shared, [envelope(EMAIL_MEMBER.id, { kind: 'join', member: EMAIL_MEMBER }), envelope(member.id, { kind: 'join', member })]);
        const rec: StoredTrip = { id, inboundEmail: emailDomain ? `trip-${id}@${emailDomain}` : '', trip: shared.trip, forwardedLog: [], updatedAt: new Date().toISOString(), shared, tokens: { [member.id]: hashToken(token) } };
        store.set(rec);
        return json(res, 201, { code: id, inboundEmail: rec.inboundEmail, state: shared, token });
      }
      const sharedMatch = /^\/api\/shared\/([a-z0-9]{4,24})(\/changes|\/config|\/relink|\/history(?:\/\d{1,9})?|\/claude\/v1\/messages)?$/i.exec(path);
      if (sharedMatch) {
        const asked = sharedMatch[1].toLowerCase();
        // a code an admin has replaced still works, but only for someone still in the trip: their device learns the new
        // code from `movedTo` and uses it from then on. Anyone else (a removed member, a stranger with the old link) gets 404.
        let code = asked;
        if (!store.get(asked)) {
          const moved = store.all().find((r) => r.shared && r.previousCodes?.includes(asked));
          if (moved && memberOf(moved, String(req.headers['x-member-token'] ?? ''))) code = moved.id;
        }
        const movedTo = code !== asked ? { movedTo: code } : {};
        // ---- an admin makes a new link: the trip moves to a new code and the old link stops working ----
        if (sharedMatch[2] === '/relink') {
          if (req.method !== 'POST') return json(res, 405, { error: 'POST only' });
          if (!rateOk(req, 'relink', 10, 3600_000)) return json(res, 429, { error: 'Too many new links in a short time. Try again later.' });
          const rec = store.get(code);
          if (!rec?.shared) return json(res, 404, { error: 'This trip link is not valid any more' });
          const who = memberOf(rec, String(req.headers['x-member-token'] ?? ''));
          if (!who || !adminsOf(rec.shared).includes(who)) return json(res, 403, { error: 'Only an admin of this trip can make a new link.' });
          const id = newTripCode();
          const next: StoredTrip = { ...rec, id, inboundEmail: emailDomain ? `trip-${id}@${emailDomain}` : '',
            previousCodes: [...(rec.previousCodes ?? []), rec.id].slice(-PREVIOUS_CODES_KEPT), updatedAt: new Date().toISOString() };
          store.delete(rec.id);
          store.set(next);
          return json(res, 200, { code: id, inboundEmail: next.inboundEmail, state: forPhone(next.shared!) });
        }
        // ---- restore points, for admins: the list, and one of them to look at. Putting one back is an ordinary edit ----
        if (sharedMatch[2]?.startsWith('/history')) {
          if (req.method !== 'GET') return json(res, 405, { error: 'GET only' });
          const rec = store.get(code);
          if (!rec?.shared) return json(res, 404, { error: 'This trip link is not valid any more' });
          const who = memberOf(rec, String(req.headers['x-member-token'] ?? ''));
          if (!who || !adminsOf(rec.shared).includes(who)) return json(res, 403, { error: 'Only an admin of this trip can see its earlier versions.' });
          const snaps = rec.snapshots ?? [];
          if (sharedMatch[2] === '/history') {
            return json(res, 200, { points: [...snaps].reverse().map((x) => ({ version: x.version, at: x.at, start: x.trip.start, end: x.trip.end,
              planned: Object.values(x.trip.days).flat().length, places: x.trip.places.length, bookings: x.trip.bookings.length })) });
          }
          const one = snaps.find((x) => x.version === Number(sharedMatch[2]!.slice('/history/'.length)));
          return one ? json(res, 200, { at: one.at, trip: one.trip }) : json(res, 404, { error: 'That version is no longer kept. Pick another one.' });
        }
        // the host's keys, for members of this trip only
        if (sharedMatch[2] === '/config' || sharedMatch[2] === '/claude/v1/messages') {
          const rec = store.get(code);
          if (!rec?.shared) return json(res, 404, { type: 'error', error: { type: 'not_found_error', message: 'This trip link is not valid any more' } });
          const who = memberOf(rec, String(req.headers['x-member-token'] ?? ''));
          if (!who) return json(res, 403, { type: 'error', error: { type: 'permission_error', message: 'Only members of this trip can use its keys.' } });
          if (sharedMatch[2] === '/config') {
            if (req.method !== 'GET') return json(res, 405, { error: 'GET only' });
            return json(res, 200, { claude: !!claudeKey, googleKey: googleMapsKey ?? null });
          }
          if (req.method !== 'POST') return json(res, 405, { type: 'error', error: { type: 'invalid_request_error', message: 'POST only' } });
          if (!claudeKey) return json(res, 404, { type: 'error', error: { type: 'not_found_error', message: 'This trip server has no Claude key.' } });
          const raw = await readBody(req, CLAUDE_RELAY.maxRequestChars + CLAUDE_RELAY.maxPictures * CLAUDE_RELAY.maxPictureChars + 10_000);
          let body: Record<string, unknown>;
          try { body = JSON.parse(raw || '{}'); } catch { body = {}; }
          const problem = !body || typeof body !== 'object' || Array.isArray(body) ? 'Send a JSON request.' : relayRequestProblem(body, raw.length);
          if (problem) return json(res, 400, { type: 'error', error: { type: 'invalid_request_error', message: problem } });
          if (!relayOk(`m:${code}:${who}`, CLAUDE_RELAY.perMemberPerHour, 3600_000) || !relayOk(`t:${code}`, CLAUDE_RELAY.perTripPerDay, 86_400_000)) {
            return json(res, 429, { type: 'error', error: { type: 'rate_limit_error', message: 'You have used the trip\'s Claude key a lot this hour. Try again later, or add your own key in Settings.' } });
          }
          if (!relayOk('server', CLAUDE_RELAY.perServerPerDay, 86_400_000)) {
            return json(res, 429, { type: 'error', error: { type: 'rate_limit_error', message: 'This trip server has used its Claude allowance for today. Try again tomorrow, or add your own key in Settings.' } });
          }
          const version = String(req.headers['anthropic-version'] ?? '2023-06-01');
          const betas = String(req.headers['anthropic-beta'] ?? '').split(',').map((b) => b.trim()).filter((b) => CLAUDE_RELAY.betas.includes(b));
          const r = await fetch('https://api.anthropic.com/v1/messages', {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-api-key': claudeKey, 'anthropic-version': /^\d{4}-\d{2}-\d{2}$/.test(version) ? version : '2023-06-01', ...(betas.length ? { 'anthropic-beta': betas.join(',') } : {}) },
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(CLAUDE_RELAY.timeoutMs),
          });
          const text = await r.text();
          res.writeHead(r.status, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Cache-Control': 'no-store', ...SECURITY_HEADERS });
          return res.end(text);
        }
        if (req.method === 'GET' && !sharedMatch[2]) {
          const rec = store.get(code);
          if (!rec?.shared) return json(res, 404, { error: 'This trip link is not valid any more' });
          const since = Number(url.searchParams.get('since') ?? -1);
          if (since === rec.shared.version) return json(res, 200, { version: since, unchanged: true, ...movedTo });
          return json(res, 200, { code: rec.id, inboundEmail: rec.inboundEmail, state: forPhone(rec.shared), ...movedTo });
        }
        if (req.method === 'POST' && sharedMatch[2]) {
          if (!rateOk(req, 'changes', 180, 60_000)) return json(res, 429, { error: 'Too many edits in a short time. Wait a moment.' });
          // Read the whole body first, then read, apply and save the trip with nothing awaited in between,
          // so two friends' changes that overlap in time are both applied, one after the other.
          const body = JSON.parse(await readBody(req) || '{}') as { changes?: unknown[] };
          const rec = store.get(code);
          if (!rec?.shared) return json(res, 404, { error: 'This trip link is not valid any more' });
          const token = String(req.headers['x-member-token'] ?? '');
          const tokens = { ...(rec.tokens ?? {}) };
          const now = new Date().toISOString();
          const accepted: Envelope[] = [];
          const rejected: string[] = [];
          let issued: string | undefined;
          // this device's secret no longer speaks for its member: the app should ask it to rejoin, not blame the change
          let notSignedIn = false;
          for (const raw of Array.isArray(body.changes) ? body.changes.slice(0, 200) : []) {
            const e = checkEnvelope(raw);
            const rawId = typeof (raw as { id?: unknown })?.id === 'string' ? (raw as { id: string }).id : '';
            if (!e || e.author === EMAIL_MEMBER.id) { if (rawId) rejected.push(rawId); continue; }
            if (rec.shared.removed?.includes(e.author)) { rejected.push(e.id); continue; } // taken out of the trip by an admin
            const isMember = rec.shared.members.some((m) => m.id === e.author) || accepted.some((x) => x.change.kind === 'join' && x.author === e.author);
            if (e.change.kind === 'join' && !isMember) {
              if (e.change.member.id !== e.author || !validMember(e.change.member)) { rejected.push(e.id); continue; }
              issued = issueToken();
              tokens[e.author] = hashToken(issued);
              accepted.push({ ...e, at: now, change: { kind: 'join', member: { ...e.change.member, name: e.change.member.name.trim(), joinedAt: now } } } as Envelope);
              continue;
            }
            const want = tokens[e.author];
            if (want === undefined && isMember) {
              // a member from before tokens existed: the first device that speaks for them gets one
              // always a fresh secret from the server: a client must not choose the value that will speak for a member
              issued = issueToken();
              tokens[e.author] = hashToken(issued);
            } else if (!tokenFits(rec, tokens, e.author, token)) { rejected.push(e.id); notSignedIn = true; continue; }
            accepted.push({ ...e, at: now } as Envelope);
          }
          const { state: shared, done, stale } = applyNoting(rec.shared, accepted);
          const changed = shared !== rec.shared;
          // a removed member's secret is forgotten, so nothing they send is accepted again
          const deviceTokens = { ...(rec.deviceTokens ?? {}) };
          for (const id of shared.removed ?? []) { delete tokens[id]; delete deviceTokens[id]; }
          // changes that did nothing need no write: a phone may send the same ones again
          if (changed || issued) {
            store.set({ ...rec, shared, trip: shared.trip, tokens, ...(Object.keys(deviceTokens).length ? { deviceTokens } : {}),
              snapshots: changed ? keepSnapshot(rec.snapshots, { at: now, version: rec.shared.version, trip: rec.shared.trip }, accepted.length) : rec.snapshots,
              updatedAt: changed ? now : rec.updatedAt });
          }
          // `rejected` tells the phone to stop sending; `stale` says which of those a friend's change had overtaken
          return json(res, 200, { code: rec.id, inboundEmail: rec.inboundEmail, state: forPhone(shared), rejected: [...rejected, ...stale], ...(stale.length ? { stale } : {}), ...(done.length ? { done } : {}), ...(notSignedIn ? { notSignedIn } : {}), ...(issued ? { token: issued } : {}), ...movedTo });
        }
      }

      if (req.method === 'POST' && path === '/api/trips') {
        // anyone may save a solo trip, so this is capped like starting a group trip: each one is kept on the server's disk
        if (!rateOk(req, 'create', 30, 3600_000)) return json(res, 429, { error: 'Too many trips created from this address. Try again later.' });
        if (!hasRoom(store)) return json(res, 503, { error: 'Trip limit reached on this server' });
        const body = JSON.parse(await readBody(req) || '{}') as { trip?: unknown; id?: string };
        const trip = checkTrip(body.trip);
        if (!trip) return json(res, 400, { error: tripProblem(body.trip) });
        // The trip code is the key to the trip, so only the server makes it, from ~103 random bits; client-chosen codes are ignored.
        void body.id;
        const id = newTripCode();
        const existing = store.get(id);
        const rec: StoredTrip = existing ?? {
          id,
          inboundEmail: emailDomain ? `trip-${id}@${emailDomain}` : '',
          trip,
          forwardedLog: [],
          updatedAt: new Date().toISOString(),
          rev: 1, savedRev: 1, emailed: [],
        };
        store.set(rec);
        return json(res, existing ? 200 : 201, publicRecord(rec));
      }

      const tripMatch = /^\/api\/trips\/([a-z0-9]{4,24})$/i.exec(path);
      if (tripMatch) {
        const id = tripMatch[1].toLowerCase();
        let rec = store.get(id);
        if (!rec) return json(res, 404, { error: 'Trip not found' });
        if (req.method === 'GET') return json(res, 200, publicRecord(rec));
        if (req.method === 'PUT') {
          // a group trip changes only through its change log: a whole trip sent from one phone's copy would undo friends' edits
          if (rec.shared) return json(res, 409, { error: 'This is a group trip: send changes to /api/shared/<code>/changes instead' });
          if (!rateOk(req, 'save', 120, 60_000)) return json(res, 429, { error: 'Too many saves in a short time. Wait a moment.' });
          const body = JSON.parse(await readBody(req) || '{}') as { trip?: unknown; base?: unknown; device?: unknown };
          const trip = checkTrip(body.trip);
          if (!trip) return json(res, 400, { error: tripProblem(body.trip) });
          // read again: an email may have arrived while the body did
          rec = store.get(id) ?? rec;
          const next = saveSolo(rec, trip, {
            ...(typeof body.base === 'number' ? { base: body.base } : {}),
            ...(typeof body.device === 'string' ? { device: body.device.slice(0, 60) } : {}),
          }, new Date().toISOString());
          if (!next) return json(res, 409, { error: 'This trip was changed on another device.', conflict: true, ...publicRecord(rec) });
          store.set(next);
          return json(res, 200, publicRecord(next));
        }
      }

      // Standard inbound email webhook: accepts Postmark, Mailgun, Resend, Cloudflare Worker, or { to, subject, text }
      if (req.method === 'POST' && path === '/api/inbound') {
        if (!inboundSecret && requireInboundSecret) return json(res, 503, { error: 'Email forwarding is off on this server: set INBOUND_SECRET to turn it on' });
        if (inboundSecret && !sameSecret(req.headers['x-inbound-secret'], inboundSecret)) return json(res, 401, { error: 'Missing or wrong inbound secret' });
        const raw = await readBody(req);
        const payload = JSON.parse(raw || '{}') as Record<string, unknown>;
        const to = String(
          payload.to
          ?? payload.recipient
          ?? payload.OriginalRecipient
          ?? (Array.isArray(payload.ToFull) ? (payload.ToFull[0] as { Email?: string })?.Email : '')
          ?? ''
        );
        const tripId = extractTripId(to) ?? (typeof payload.tripId === 'string' ? payload.tripId.toLowerCase() : null);
        if (!tripId) return json(res, 400, { error: 'Could not determine tripId from recipient address' });
        if (!store.get(tripId)) return json(res, 404, { error: `Trip ${tripId} not found` });
        // each email may be read by Claude with the host's key: a few an hour per trip is plenty for real bookings
        if (!rateOk(req, `inbound:${tripId}`, 30, 3600_000)) return json(res, 429, { error: 'Too many emails for this trip. Try again later.' });

        const subject = String(payload.subject ?? payload.Subject ?? '');
        const textBody = String(payload.text ?? payload.TextBody ?? payload['stripped-text'] ?? payload['body-plain'] ?? payload.raw ?? '');
        const fullEmail = subject ? `${subject}\n\n${textBody}` : textBody;
        if (!fullEmail.trim()) return json(res, 400, { error: 'Empty email body' });

        const parsed = aiRead ? await aiRead(fullEmail) : parseEmail(fullEmail);
        const bookings = parsed.bookings.map((b) => toBooking(b));
        // only now read the trip: Claude can take a minute over an email, and friends keep editing meanwhile
        const rec = store.get(tripId) ?? store.all().find((r) => r.previousCodes?.includes(tripId));
        if (!rec) return json(res, 404, { error: `Trip ${tripId} not found` });
        const now = new Date().toISOString();
        if (rec.shared) {
          // a shared trip takes the booking as one more change, credited to "Forwarded email"
          const before = rec.shared.trip.bookings.length;
          const shared = applyAll(rec.shared, [envelope(EMAIL_MEMBER.id, { kind: 'addBookings', bookings })]);
          const added = shared.trip.bookings.length - before;
          store.set({ ...rec, shared, trip: shared.trip, updatedAt: now,
            ...(added ? { snapshots: keepSnapshot(rec.snapshots, { at: now, version: rec.shared.version, trip: rec.shared.trip }) } : {}),
            forwardedLog: [{ at: now, subject: subject || '(forwarded email)', added, skipped: bookings.length - added }, ...rec.forwardedLog.slice(0, 19)] });
          return json(res, 200, { ok: true, tripId, added, skipped: bookings.length - added, notes: parsed.notes, trip: shared.trip });
        }
        const resAdd = addBookings(rec.trip, bookings);
        const added = bookings.length - resAdd.skipped;
        const had = new Set(rec.trip.bookings.map((b) => b.id));
        const rev = (rec.rev ?? 1) + 1;
        const next: StoredTrip = {
          ...rec,
          trip: resAdd.trip,
          rev,
          savedRev: rec.savedRev ?? rec.rev ?? 1,
          emailed: [...(rec.emailed ?? []), ...resAdd.trip.bookings.filter((b) => !had.has(b.id)).map((b) => ({ id: b.id, rev }))],
          forwardedLog: [
            { at: now, subject: subject || '(forwarded email)', added, skipped: resAdd.skipped },
            ...rec.forwardedLog.slice(0, 19),
          ],
          updatedAt: now,
        };
        store.set(next);
        return json(res, 200, { ok: true, tripId, added, skipped: resAdd.skipped, notes: parsed.notes, trip: next.trip });
      }

      if (req.method === 'GET' && staticDir && !path.startsWith('/api/')) return serveStatic(res, staticDir, path);
      return json(res, 404, { error: 'Not found' });
    } catch (e) {
      // say what the caller can fix; keep everything else in the server log, not in the answer
      if (e instanceof SyntaxError) return json(res, 400, { error: 'The request was not valid JSON' });
      if (e instanceof URIError) return json(res, 400, { error: 'The address was not valid' });
      if ((e as Error).message === 'Payload too large') return json(res, 413, { error: 'The request is too large' });
      console.error(`${req.method} ${path} failed:`, e);
      return json(res, 500, { error: 'Something went wrong on the trip server' });
    }
  };
}

/** Serve the built web app; unknown paths get index.html so a share link like /?join=code opens the app. */
function serveStatic(res: ServerResponse, dir: string, path: string) {
  const root = resolvePath(dir);
  let file = resolvePath(root, '.' + normPath(decodeURIComponent(path)));
  const found = (file === root || file.startsWith(root + sep)) && existsSync(file) && !statSync(file).isDirectory();
  // a built file from an older version is gone: say so, rather than send the page in its place (the app reloads on a
  // failed part, and the offline copy must never keep a page under a script's name)
  if (!found && path.startsWith('/assets/')) { res.writeHead(404, { 'Cache-Control': 'no-store' }); res.end('Not found'); return; }
  if (!found) file = join(root, 'index.html');
  if (!existsSync(file)) { res.writeHead(404); res.end('Build the app first: npm run build'); return; }
  // only the built files have a version in their name; the page, the offline worker, the icons and the manifest are re-checked
  const hashed = file.startsWith(join(root, 'assets') + sep);
  const type = MIME[extname(file)] ?? 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': type, 'Cache-Control': hashed ? 'public, max-age=31536000, immutable' : 'no-cache', ...SECURITY_HEADERS,
    ...(type.startsWith('text/html') ? { 'Content-Security-Policy': CONTENT_SECURITY_POLICY } : {}) });
  res.end(readFileSync(file));
}
