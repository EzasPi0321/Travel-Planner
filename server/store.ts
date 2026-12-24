import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, writeSync } from 'node:fs';
import { dirname } from 'node:path';
import type { Trip } from '../src/types';
import type { SharedState } from '../src/collab/changes';

export interface StoredTrip {
  id: string;
  inboundEmail: string;
  trip: Trip;
  forwardedLog: { at: string; subject: string; added: number; skipped: number }[];
  updatedAt: string;
  /** solo trips: goes up by one each time the trip here changes, by a device or by a forwarded email */
  rev?: number;
  /** solo trips: the rev of the last save from a device, and which device it was */
  savedRev?: number;
  savedBy?: string;
  /** solo trips: bookings that came by email, with the rev they came in at, until a device has them */
  emailed?: { id: string; rev: number }[];
  /** set when the trip is shared with friends: the change log's current state */
  shared?: SharedState;
  /** hash of each member's secret, so a change can only be sent as yourself */
  tokens?: Record<string, string>;
  /** more secrets for a member, one per device the host reopened the trip on (from the host computer's trip list) */
  deviceTokens?: Record<string, string[]>;
  /** restore points for a shared trip: the trip before changes, at most one per ten minutes */
  snapshots?: { at: string; version: number; trip: Trip }[];
  /** codes this trip had before an admin made a new link: they still work for members, never for anyone else */
  previousCodes?: string[];
}

export interface TripStore {
  get(id: string): StoredTrip | undefined;
  set(record: StoredTrip): void;
  /** forget a code: only when a trip moves to a new one (the record is set again under its new id) */
  delete(id: string): void;
  all(): StoredTrip[];
}

export function createMemoryStore(): TripStore {
  const map = new Map<string, StoredTrip>();
  return {
    get: (id) => map.get(id),
    set: (record) => { map.set(record.id, record); },
    delete: (id) => { map.delete(id); },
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
    // no indentation: this file is written on every change, and the spaces were a third of it
    writeDurably(filePath, JSON.stringify([...map.values()]));
  };
  return {
    get: (id) => map.get(id),
    set: (record) => { map.set(record.id, record); flush(); },
    // no flush here: the move always sets the new record right after, and that writes the file once
    delete: (id) => { map.delete(id); },
    all: () => [...map.values()],
  };
}

/** Write a new file, force it onto the disk, swap it in and force the swap onto the disk too, so a change the server
 *  has answered "saved" to is still there after the machine is stopped or loses power. Without the two fsyncs the
 *  file can sit in memory only, and a machine stopped hard comes back with an older trip (seen on 10 Dec 2026). */
export function writeDurably(filePath: string, text: string, fs = { openSync, writeSync, fsyncSync, closeSync, renameSync }) {
  const tmp = `${filePath}.tmp`;
  const fd = fs.openSync(tmp, 'w');
  try {
    fs.writeSync(fd, text);
    fs.fsyncSync(fd);
  } finally { fs.closeSync(fd); }
  // a crash before this line leaves the old file whole
  fs.renameSync(tmp, filePath);
  // the rename lives in the folder: sync it as well (Linux; Windows cannot open a folder for this and needs no help)
  let dir: number | undefined;
  try { dir = fs.openSync(dirname(filePath), 'r'); fs.fsyncSync(dir); } catch { /* not supported here */ } finally { if (dir !== undefined) fs.closeSync(dir); }
}
