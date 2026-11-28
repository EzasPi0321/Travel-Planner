// Cross-device sync and email-forwarding client for the optional Travel Planner backend.
import type { Trip } from './types';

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
  return data;
}

export async function joinSyncedTrip(serverUrl: string, tripId: string): Promise<RemoteTrip> {
  const url = norm(serverUrl);
  const res = await fetch(`${url}/api/trips/${encodeURIComponent(tripId.trim().toLowerCase())}`);
  if (!res.ok) throw new Error(res.status === 404 ? 'Trip code not found on server' : `Sync error (${res.status})`);
  const data = (await res.json()) as RemoteTrip;
  saveSync({ serverUrl: url, tripId: data.id, inboundEmail: data.inboundEmail });
  return data;
}

export async function pushSyncedTrip(cfg: SyncConfig, trip: Trip): Promise<RemoteTrip> {
  const res = await fetch(`${norm(cfg.serverUrl)}/api/trips/${cfg.tripId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ trip }),
  });
  if (!res.ok) throw new Error(`Sync push failed (${res.status})`);
  return (await res.json()) as RemoteTrip;
}

export async function pullSyncedTrip(cfg: SyncConfig): Promise<RemoteTrip> {
  const res = await fetch(`${norm(cfg.serverUrl)}/api/trips/${cfg.tripId}`);
  if (!res.ok) throw new Error(`Sync pull failed (${res.status})`);
  return (await res.json()) as RemoteTrip;
}

export async function forwardEmailToSync(cfg: SyncConfig, text: string, subject = 'Forwarded booking'): Promise<{ added: number; skipped: number; notes: string[]; trip: Trip }> {
  const res = await fetch(`${norm(cfg.serverUrl)}/api/inbound`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ to: cfg.inboundEmail, subject, text }),
  });
  if (!res.ok) throw new Error(`Forward failed (${res.status})`);
  return (await res.json()) as { added: number; skipped: number; notes: string[]; trip: Trip };
}
