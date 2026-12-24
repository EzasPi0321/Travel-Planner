// Restore points of a shared trip: the trip as it was before a change. At most one every ten minutes, and always one
// before a big batch (a re-plan, putting an earlier version back), so there is something to go back to.
import type { StoredTrip } from './store';

type Snapshot = NonNullable<StoredTrip['snapshots']>[number];

const EVERY_MS = 10 * 60 * 1000;
const BIG_BATCH = 20, BIG_BATCH_EVERY_MS = 60 * 1000;
export const SNAPSHOTS_KEPT = 30;
/** the newest ones are all kept; before them, one a day, so an evening of edits does not push out last week */
const NEWEST_KEPT = 15;

/** Add this restore point if it is time for one. `size` is how many changes are about to be applied. */
export function keepSnapshot(snaps: Snapshot[] = [], next: Snapshot, size = 1): Snapshot[] {
  const last = snaps[snaps.length - 1];
  const since = last ? Date.parse(next.at) - Date.parse(last.at) : Infinity;
  if (since <= (size >= BIG_BATCH ? BIG_BATCH_EVERY_MS : EVERY_MS)) return snaps;
  const out = [...snaps, next];
  while (out.length > SNAPSHOTS_KEPT) {
    const older = out.slice(0, -NEWEST_KEPT);
    const sameDay = older.findIndex((x, i) => i + 1 < older.length && x.at.slice(0, 10) === older[i + 1].at.slice(0, 10));
    out.splice(Math.max(0, sameDay), 1);
  }
  return out;
}
