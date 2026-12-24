// Cross-device sync and email-forwarding client for the optional Travel Planner backend.
import type { Trip } from './types';
import { applyTripChanges, diffTrips } from './collab/changes';

export interface SyncConfig {
  serverUrl: string;
  tripId: string;
  inboundEmail: string;
}

export interface RemoteTrip {
  id: string;
  inboundEmail: string;
  trip: Trip;
  forwardedLog: { at: string; subject: string; added: number; skipped: number }[];
  updatedAt: string;
  /** goes up with every change to the server's copy; missing on an older server */
  rev?: number;
  /** the rev of the last save from a device: a higher `rev` than this means only emails came in since */
  savedRev?: number;
}

const KEY = 'travel-planner.sync.v1';

export function loadSync(): SyncConfig | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const c = JSON.parse(raw) as SyncConfig;
    return c?.serverUrl && c?.tripId ? c : null;
  } catch {
    return null;
  }
}

export function saveSync(cfg: SyncConfig | null) {
  try {
    if (cfg) localStorage.setItem(KEY, JSON.stringify(cfg));
    else localStorage.removeItem(KEY);
  } catch { /* storage blocked */ }
}

const norm = (u: string) => u.trim().replace(/\/+$/, '');

/** What this device and the server last agreed on: the server's rev, and the trip as this device had it then. */
export interface SyncBase { tripId: string; rev?: number; trip: Trip }
const BASE_KEY = 'travel-planner.sync-base.v1';
export function loadBase(tripId: string): SyncBase | null {
  try { const b = JSON.parse(localStorage.getItem(BASE_KEY) ?? 'null') as SyncBase | null; return b?.tripId === tripId && b.trip ? b : null; } catch { return null; }
}
export function saveBase(b: SyncBase | null) {
  try { if (b) localStorage.setItem(BASE_KEY, JSON.stringify(b)); else localStorage.removeItem(BASE_KEY); }
  catch { try { localStorage.removeItem(BASE_KEY); } catch { /* storage blocked */ } } // full: an old base would be worse than none
}
const DEVICE_KEY = 'travel-planner.device.v1';
/** a name for this browser, so the server can tell this device's own last save from another device's */
function deviceId(): string {
  try {
    const had = localStorage.getItem(DEVICE_KEY);
    if (had) return had;
    const id = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
    localStorage.setItem(DEVICE_KEY, id);
    return id;
  } catch { return ''; }
}

export async function createSyncedTrip(serverUrl: string, trip: Trip): Promise<RemoteTrip> {
  const url = norm(serverUrl);
  const res = await fetch(`${url}/api/trips`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ trip }),
  });
  if (!res.ok) throw new Error(`Sync error (${res.status})`);
  const data = (await res.json()) as RemoteTrip;
  saveSync({ serverUrl: url, tripId: data.id, inboundEmail: data.inboundEmail });
  saveBase({ tripId: data.id, rev: data.rev, trip });
  return data;
}

export async function joinSyncedTrip(serverUrl: string, tripId: string): Promise<RemoteTrip> {
  const url = norm(serverUrl);
  const res = await fetch(`${url}/api/trips/${encodeURIComponent(tripId.trim().toLowerCase())}`);
  if (!res.ok) throw new Error(res.status === 404 ? 'Trip code not found on server' : `Sync error (${res.status})`);
  const data = (await res.json()) as RemoteTrip;
  saveSync({ serverUrl: url, tripId: data.id, inboundEmail: data.inboundEmail });
  saveBase({ tripId: data.id, rev: data.rev, trip: data.trip });
  return data;
}

/** Save the trip. With `base`, the server refuses when another device saved after it, and `conflict` holds its copy. */
export async function pushSyncedTrip(cfg: SyncConfig, trip: Trip, base?: number): Promise<RemoteTrip & { conflict?: boolean }> {
  const res = await fetch(`${norm(cfg.serverUrl)}/api/trips/${cfg.tripId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ trip, ...(base !== undefined ? { base, device: deviceId() } : {}) }),
  });
  if (res.status === 409) {
    const r = (await res.json().catch(() => null)) as (RemoteTrip & { conflict?: boolean }) | null;
    if (r?.conflict && r.trip) return r;
  }
  if (!res.ok) throw new Error(`Sync push failed (${res.status})`);
  return { ...((await res.json()) as RemoteTrip), conflict: false };
}

export async function pullSyncedTrip(cfg: SyncConfig): Promise<RemoteTrip> {
  const res = await fetch(`${norm(cfg.serverUrl)}/api/trips/${cfg.tripId}`);
  if (!res.ok) throw new Error(`Sync pull failed (${res.status})`);
  return (await res.json()) as RemoteTrip;
}

const equal = (a: Trip, b: Trip) => a === b || JSON.stringify(a) === JSON.stringify(b);

/** `trip` is the one to show when it differs from the one passed in, and `news` says where the difference came from. */
export interface SyncResult { base: SyncBase; trip?: Trip; news?: 'email' | 'device' | 'both' }

/**
 * One round of sync for a trip on this device. Nothing edited here since the last round: take the server's copy if it
 * is newer. Edited here: save it, and when another device saved first, put this device's edits on top of that copy, so
 * neither device's changes are lost.
 */
export async function syncOnce(cfg: SyncConfig, trip: Trip, base: SyncBase | null): Promise<SyncResult> {
  const tripId = cfg.tripId;
  if (base && equal(trip, base.trip)) {
    const r = await pullSyncedTrip(cfg);
    if (r.rev === undefined || base.rev === undefined || r.rev === base.rev) return { base: { ...base, rev: r.rev } };
    if (equal(r.trip, trip)) return { base: { tripId, rev: r.rev, trip } };
    // a lower rev: the server lost its newest saves, so it needs this copy back
    if (r.rev > base.rev) return { base: { tripId, rev: r.rev, trip: r.trip }, trip: r.trip, news: (r.savedRev ?? r.rev) <= base.rev ? 'email' : 'device' };
  }
  let mine = trip, from = base, news: SyncResult['news'];
  for (let tries = 0; tries < 4; tries++) {
    const r = await pushSyncedTrip(cfg, mine, from?.rev);
    if (!r.conflict) {
      if (r.trip.bookings.length > mine.bookings.length) return { base: { tripId, rev: r.rev, trip: r.trip }, trip: r.trip, news: news ?? 'email' };
      return { base: { tripId, rev: r.rev, trip: mine }, ...(news ? { trip: mine, news } : {}) };
    }
    mine = applyTripChanges(r.trip, diffTrips(from?.trip ?? r.trip, mine));
    from = { tripId, rev: r.rev, trip: r.trip };
    news = 'both';
  }
  throw new Error('Another device keeps changing this trip. Trying again in a moment.');
}

/** The trip to show after a round: `got` when nothing changed here meanwhile, else `got` with those edits on top. */
export const withLaterEdits = (sent: Trip, now: Trip, got: Trip): Trip => (now === sent ? got : applyTripChanges(got, diffTrips(sent, now)));
