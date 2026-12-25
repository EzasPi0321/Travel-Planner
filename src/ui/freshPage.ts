// Safari remembers a script that failed to download and fails it again without asking the network, so trying again
// inside the same page can never work there: only opening the page again does.

const LAST = 'travel-planner.fresh-page';
/** At least this long between two of these, so a file that is really missing cannot make the page open in a loop. */
export const FRESH_GAP_MS = 20_000;

export const mayOpenFresh = (last: number, now: number, busy: boolean) => !busy && (!last || now < last || now - last >= FRESH_GAP_MS);

/** Someone is typing or has a sheet open: their words must not be lost. */
const busy = () => !!document.querySelector('.sheet') || !!document.activeElement?.matches('input, textarea, select, [contenteditable="true"]');

/** Opens the page again, once the server really answers. Does nothing while it does not. */
export async function openFreshPage(): Promise<void> {
  const read = () => { try { return Number(sessionStorage.getItem(LAST)) || 0; } catch { return Date.now(); } }; // no storage: no way to stop a loop
  if (!mayOpenFresh(read(), Date.now(), busy())) return;
  const up = await fetch('./api/health', { cache: 'no-store', signal: AbortSignal.timeout(5000) }).then((r) => r.ok, () => false);
  if (!up || !mayOpenFresh(read(), Date.now(), busy())) return;
  try { sessionStorage.setItem(LAST, String(Date.now())); } catch { return; }
  window.location.reload();
}
