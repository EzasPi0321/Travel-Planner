// When the trip server loses changes it had already saved (a machine stopped hard came back with an older file, as on
// 10 Dec 2026), every phone still holds the newer copy. These helpers let a phone notice that and send its own lost
// changes again, instead of quietly keeping its newer copy while friends edit the older one.
import type { Envelope, SharedState } from './changes';

/** Do both copies come from the same history: the same change at every version both of them list? The newest id belongs
 *  to `version` and each one before it to the version before; a phone is only sent the newest part of the list. */
function sameHistory(a: SharedState, b: SharedState): boolean {
  const idAt = (s: SharedState, v: number) => s.applied[s.applied.length - 1 - (s.version - v)];
  const from = Math.max(a.version - a.applied.length, b.version - b.applied.length) + 1;
  for (let v = Math.min(a.version, b.version); v >= from; v--) if (idAt(a, v) !== idAt(b, v)) return false;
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
  const same = !cur || sameHistory(server, cur);
  if (!cur || (same && server.version >= cur.version)) return { state: server, resend: [], wentBack: false };
  const has = new Set(server.applied);
  const resend = me
    ? cur.recent.filter((e) => e.author === me && !has.has(e.id) && e.change.kind !== 'join')
    : [];
  return { state: same ? cur : server, resend, wentBack: !same };
}
