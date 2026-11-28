import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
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
    try {
      const raw = JSON.parse(readFileSync(filePath, 'utf8')) as StoredTrip[];
      if (Array.isArray(raw)) raw.forEach((r) => map.set(r.id, r));
    } catch { /* start clean on corrupt file */ }
  }
  const flush = () => {
    mkdirSync(dirname(filePath), { recursive: true });
    writeFileSync(filePath, JSON.stringify([...map.values()], null, 2));
  };
  return {
    get: (id) => map.get(id),
    set: (record) => { map.set(record.id, record); flush(); },
    all: () => [...map.values()],
  };
}
