// When the trip server loses changes it had already saved (a machine stopped hard came back with an older file, as on
// 10 Dec 2026), every phone still holds the newer copy. These helpers let a phone notice that and send its own lost
// changes again, instead of quietly keeping its newer copy while friends edit the older one.
import type { Envelope, SharedState } from './changes';

/** Is `older` simply an earlier answer from the same server (every change it has, `newer` has too, in the same order)? */
function isPrefix(older: string[], newer: string[]): boolean {
  if (older.length > newer.length) return false;
  for (let i = older.length - 1; i >= 0; i--) if (older[i] !== newer[i]) return false;
  return true;
}

export interface Reconciled {
  /** the copy to show: the server's when it really went back, otherwise the newer of the two */
  state: SharedState;
  /** this member's own changes the server no longer has: send them again (the server skips any it already has) */
  resend: Envelope[];
  /** the server went back and others have edited on top of the older trip since: certain, not a late answer */
  wentBack: boolean;
}

/**
 * Compare the copy this phone holds with what the server just sent.
 * - Same or newer from the server: take it.
 * - Older, but only missing the latest changes: could be a late answer to an earlier request, so keep ours,
 *   and send our own missing changes again (harmless if the server has them).
 * - Older, with changes ours does not have: the server lost changes and the group carried on from the older
 *   trip. Take the server's copy and send our own lost changes again on top of it.
 */
export function reconcile(cur: SharedState | null, server: SharedState, me: string | undefined): Reconciled {
  if (!cur || server.version >= cur.version && cur.applied.every((id, i) => server.applied[i] === id)) {
    return { state: server, resend: [], wentBack: false };
  }
  const has = new Set(server.applied);
  const missing = cur.applied.some((id) => !has.has(id));
  if (!missing) return { state: cur.version > server.version ? cur : server, resend: [], wentBack: false };
  const resend = me
    ? cur.recent.filter((e) => e.author === me && !has.has(e.id) && e.change.kind !== 'join')
    : [];
  const wentBack = !isPrefix(server.applied, cur.applied);
  return { state: wentBack || server.version >= cur.version ? server : cur, resend, wentBack };
}
