// A trip of your own, kept in step with its copy on the trip server: saved shortly after every edit, and checked for
// changes from your other devices when the app opens or comes back to the front.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Trip } from './types';
import { loadBase, saveBase, syncOnce, withLaterEdits, type SyncConfig, type SyncResult } from './sync';

const NEWS: Record<NonNullable<SyncResult['news']>, string> = {
  email: 'Synced forwarded booking from email',
  device: 'Updated with the changes from your other device',
  both: 'Your other device changed this trip too: both sets of changes are kept',
};
const AFTER_EDIT_MS = 500, RETRY_MS = 15_000;

export function useSoloSync({ sync, trip, update, active, onNews }: {
  sync: SyncConfig | null; trip: Trip; update: (f: (t: Trip) => Trip) => void;
  /** false in a group: the group has its own way to the server */
  active: boolean; onNews: (text: string) => void;
}) {
  /** the server could not take the last change: it is only on this device until it can */
  const [failed, setFailed] = useState(false);
  const args = useRef({ sync, trip, active, onNews });
  args.current = { sync, trip, active, onNews };
  const running = useRef<Promise<void> | null>(null);

  const round = useCallback(async () => {
    const { sync: cfg, trip: sent, active: on } = args.current;
    if (!cfg || !on) return;
    const r = await syncOnce(cfg, sent, loadBase(cfg.tripId));
    // joined a group, disconnected or opened another trip while this was on its way: that trip is not this one
    if (!args.current.active || args.current.sync?.tripId !== cfg.tripId) return;
    saveBase(r.base);
    if (r.trip) { const got = r.trip; update((now) => withLaterEdits(sent, now, got)); }
    if (r.news) args.current.onNews(NEWS[r.news]);
  }, [update]);

  /** One round at a time, each starting from what the one before it left. */
  const syncNow = useCallback((): Promise<void> => {
    const run = (running.current ?? Promise.resolve()).catch(() => {}).then(round);
    running.current = run;
    return run.then(() => setFailed(false), (e: unknown) => { setFailed(true); throw e; });
  }, [round]);

  useEffect(() => {
    if (!sync || !active) return;
    const t = window.setTimeout(() => { syncNow().catch(() => { /* shown by `failed`; tried again below */ }); }, AFTER_EDIT_MS);
    return () => window.clearTimeout(t);
  }, [sync, trip, active, syncNow]);

  useEffect(() => {
    if (!sync || !active) return;
    const again = () => { if (document.visibilityState === 'visible') syncNow().catch(() => {}); };
    document.addEventListener('visibilitychange', again);
    window.addEventListener('online', again);
    const t = failed ? window.setInterval(again, RETRY_MS) : undefined;
    return () => { document.removeEventListener('visibilitychange', again); window.removeEventListener('online', again); window.clearInterval(t); };
  }, [sync, active, failed, syncNow]);

  return { syncFailed: failed, setSyncFailed: setFailed, syncNow };
}
