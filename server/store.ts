import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { Trip } from '../src/types';
import type { SharedState } from '../src/collab/changes';

export interface StoredTrip {
  id: string;
  inboundEmail: string;
  trip: Trip;
  forwardedLog: { at: string; subject: string; added: number; skipped: number }[];
  updatedAt: string;
  /** set when the trip is shared with friends: the change log's current state */
  shared?: SharedState;
  /** hash of each member's secret, so a change can only be sent as yourself */
  tokens?: Record<string, string>;
  /** more secrets for a member, one per device the host reopened the trip on (from the host computer's trip list) */
  deviceTokens?: Record<string, string[]>;
  /** restore points for a shared trip: the trip before changes, at most one per ten minutes */
  snapshots?: { at: string; version: number; trip: Trip }[];
}

export interface TripStore {
  get(id: string): StoredTrip | undefined;
  set(record: StoredTrip): void;
  all(): StoredTrip[];
}

export function createMemoryStore(): TripStore {
  const map = new Map<string, StoredTrip>();
  return {
    get: (id) => map.get(id),
    set: (record) => { map.set(record.id, record); },
    all: () => [...map.values()],
  };
}

export function createFileStore(filePath: string): TripStore {
  const map = new Map<string, StoredTrip>();
  if (existsSync(filePath)) {
    let raw: unknown;
    try { raw = JSON.parse(readFileSync(filePath, 'utf8')); } catch (e) {
      // never write over trips we could not read: keep the file aside and say so
      const aside = `${filePath}.unreadable-${Date.now()}`;
      renameSync(filePath, aside);
      console.error(`Could not read ${filePath} (${(e as Error).message}). Moved it to ${aside} and started with no trips.`);
    }
    if (Array.isArray(raw)) (raw as StoredTrip[]).forEach((r) => map.set(r.id, r));
  }
  const flush = () => {
    mkdirSync(dirname(filePath), { recursive: true });
    // write a new file and swap it in, so a crash mid-write leaves the old file whole
    const tmp = `${filePath}.tmp`;
    writeFileSync(tmp, JSON.stringify([...map.values()], null, 2));
    renameSync(tmp, filePath);
  };
  return {
    get: (id) => map.get(id),
    set: (record) => { map.set(record.id, record); flush(); },
    all: () => [...map.values()],
  };
}
