// A phone that has just been opened often has no working connection for its first few seconds. The map asks for its
// index, its tiles and its worker once, at the start, so one lost answer left it blank until the app was closed and
// opened again. This decides what went wrong and when to ask again.

export type MapTrouble = 'webgl' | 'worker' | 'network' | 'other';

/** What a map error is about. Every browser words a lost connection its own way: Safari says "Load failed". */
export function mapTrouble(message: string, online = true): MapTrouble {
  const m = message.toLowerCase();
  if (m.includes('webgl')) return 'webgl';
  if (/\bworkers?\b/.test(m)) return 'worker'; // the whole word: Firefox's "NetworkError" has "worker" inside it
  if (!online || /fetch|network|tile|load failed|ajaxerror|connection|timed out|cancelled/.test(m)) return 'network';
  return 'other';
}

/** An answer that has not come after this long is taken as lost. */
export const INDEX_WAIT_MS = 6_000;
/** Tiles are far bigger than the index, so a slow signal gets longer before they are asked for again. */
export const TILES_WAIT_MS = 20_000;
const MAX_WAIT_MS = 30_000;
const QUIET_MS = 60_000;

/** The wait after the nth failure in a row: 1 s, 2 s, 4 s, up to 30 s. */
export const retryDelay = (n: number) => Math.min(MAX_WAIT_MS, 1000 * 2 ** Math.min(n, 10));

export interface Retrier {
  /** Something was asked for: ask again if nothing comes within `ms`. */
  waiting: (ms: number) => void;
  /** It failed: ask again after a wait that grows with every failure. */
  failed: () => void;
  /** Something came: stop, unless another part failed and still has to be asked for again. */
  arrived: () => void;
  /** The signal is back, or the app is on screen again: ask now, if anything is still missing. */
  nudge: () => void;
  stop: () => void;
}

export function retrier(again: () => void, isOnline: () => boolean = () => true): Retrier {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let tries = 0;
  let missing = false;
  let lastFail = 0;
  let stopped = false;
  const clear = () => { if (timer !== null) clearTimeout(timer); timer = null; };
  const arm = (ms: number) => { clear(); if (!stopped) timer = setTimeout(fire, ms); };
  function fire() {
    // no signal at all: asking would only use the battery; coming back online nudges
    if (!isOnline()) { arm(MAX_WAIT_MS); return; }
    tries++;
    missing = false;
    // the next look comes later each time, so a slow answer is not cut off again and again
    arm(Math.min(MAX_WAIT_MS, INDEX_WAIT_MS * 2 ** Math.min(tries, 10)));
    again();
  }
  return {
    waiting: (ms) => arm(ms),
    failed: () => {
      // the waits start short again only after a quiet minute, so one tile that always fails is not asked for every second
      if (Date.now() - lastFail > QUIET_MS) tries = 0;
      lastFail = Date.now();
      missing = true;
      arm(retryDelay(tries));
    },
    arrived: () => { if (!missing) clear(); },
    nudge: () => { if (timer !== null && isOnline()) fire(); },
    stop: () => { stopped = true; clear(); },
  };
}

/** Calls `fn` when the signal comes back or the app is on screen again. Returns the clean-up. */
export function onBack(fn: () => void): () => void {
  const seen = () => { if (document.visibilityState === 'visible') fn(); };
  window.addEventListener('online', fn);
  window.addEventListener('pageshow', fn);
  document.addEventListener('visibilitychange', seen);
  return () => { window.removeEventListener('online', fn); window.removeEventListener('pageshow', fn); document.removeEventListener('visibilitychange', seen); };
}
