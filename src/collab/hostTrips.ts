// The trips this trip server keeps, for the computer running it: a trip is never stuck in one browser or one address.
import type { Trip } from '../types';

export interface HostTrip {
  code: string;
  kind: 'group' | 'solo';
  name: string;
  start: string;
  end: string;
  places: number;
  bookings: number;
  updatedAt: string;
  members: { id: string; name: string }[];
}

/** The server's trips, newest first; [] when this is not the host computer or the server can't be reached. */
export async function hostTrips(base = ''): Promise<HostTrip[]> {
  try {
    const r = await fetch(`${base}/api/host/trips`, { signal: AbortSignal.timeout(4000) });
    if (!r.ok) return [];
    return ((await r.json()) as { trips?: HostTrip[] }).trips ?? [];
  } catch { return []; }
}

/** A link that opens a group trip as `memberId` on this browser (a device link, with a new secret for this browser). */
export async function hostOpenLink(code: string, memberId: string, base = ''): Promise<string> {
  const r = await fetch(`${base}/api/host/trips/${encodeURIComponent(code)}/open`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ memberId }),
  });
  const body = (await r.json().catch(() => ({}))) as { token?: string; error?: string };
  if (!r.ok || !body.token) throw new Error(body.error ?? `Could not open the trip (${r.status})`);
  return `${window.location.origin}/?join=${encodeURIComponent(code)}#me=${encodeURIComponent(memberId)}~${encodeURIComponent(body.token)}`;
}

/** "Japan Trip · 10 Mar – 2 Apr · 24 stops · saved 4 Dec" */
export function hostTripLine(t: HostTrip): string {
  const d = (x: string) => new Date(x + 'T00:00:00Z').toLocaleDateString('en-AU', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const saved = new Date(t.updatedAt).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' });
  const what = [t.places ? `${t.places} stop${t.places === 1 ? '' : 's'}` : 'no stops', t.bookings ? `${t.bookings} booking${t.bookings === 1 ? '' : 's'}` : ''].filter(Boolean).join(', ');
  return `${d(t.start)} – ${d(t.end)} · ${what} · ${t.kind === 'group' ? `shared with ${t.members.length}` : 'just you'} · saved ${saved}`;
}

// ---- backups: the trip as a file, to keep or to move to another device or address ----

export interface Backup { app: 'travel-planner'; kind: 'trip-backup'; savedAt: string; trip: Trip }

export function backupOf(trip: Trip, now = new Date()): Backup {
  return { app: 'travel-planner', kind: 'trip-backup', savedAt: now.toISOString(), trip };
}

/** A backup file's trip, or why it can't be used. Also takes a bare trip (version 1). */
export function readBackup(text: string): { trip: Trip; savedAt?: string } | { error: string } {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return { error: 'That file is not a trip backup (it is not readable as one).' }; }
  const b = raw as Partial<Backup> & Partial<Trip>;
  const t = (b?.kind === 'trip-backup' ? b.trip : b) as Trip | undefined;
  if (!t || t.version !== 1 || !Array.isArray(t.places) || typeof t.days !== 'object' || !Array.isArray(t.bookings) || typeof t.start !== 'string' || typeof t.end !== 'string') {
    return { error: 'That file is not a Travel Planner trip backup.' };
  }
  return { trip: { ...t, wishlist: Array.isArray(t.wishlist) ? t.wishlist : [], unplaced: Array.isArray(t.unplaced) ? t.unplaced : [] }, savedAt: typeof b.savedAt === 'string' ? b.savedAt : undefined };
}

/** The file name: "japan-trip-2026-12-04.json" */
export function backupName(trip: Trip, now = new Date()): string {
  const slug = (trip.name || 'trip').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'trip';
  return `${slug}-${now.toISOString().slice(0, 10)}.json`;
}
