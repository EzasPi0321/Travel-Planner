// Google's map never asks again for tiles it lost, and says "tiles loaded" even when all of them failed. On a weak
// signal that left grey with a few old tiles until the app was opened again. This watches the tiles: one refresh when
// they are late or missing, and after that the app's own map takes over (it keeps its tiles on the phone).

type Box = { left: number; top: number; right: number; bottom: number };

/** How long Google has to fill the view before its tiles count as lost. */
export const GOOGLE_WAIT_MS = 8_000;
/** Refreshes before the app's own map takes over. */
const REFRESHES = 1;

/** True when tiles cover the whole view, tried at a grid of points: a few old, shrunken tiles do not count. */
export function covers(tiles: Box[], view: Box, grid = 4): boolean {
  const w = view.right - view.left, h = view.bottom - view.top;
  if (w <= 0 || h <= 0) return true; // nothing is on screen, so nothing is missing
  for (let i = 0; i < grid; i++) {
    for (let j = 0; j < grid; j++) {
      const x = view.left + (w * (i + 0.5)) / grid, y = view.top + (h * (j + 0.5)) / grid;
      if (!tiles.some((t) => x >= t.left && x <= t.right && y >= t.top && y <= t.bottom)) return false;
    }
  }
  return true;
}

export interface TileWatch {
  /** The view moved and settled: its tiles are on their way. */
  settled: () => void;
  /** Google says its tiles are in; `full` is whether they really cover the view. */
  loaded: (full: boolean) => void;
  stop: () => void;
}

export function watchTiles(o: { refresh: () => void; shown: () => void; lost: () => void; isOnline: () => boolean; isHidden: () => boolean }): TileWatch {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let misses = 0;
  let over = false;
  const wait = () => { clearTimeout(timer); timer = setTimeout(miss, GOOGLE_WAIT_MS); };
  function miss() {
    if (over) return;
    // a phone in a pocket loads nothing: look again once the app is on screen
    if (o.isHidden()) { wait(); return; }
    if (!o.isOnline() || misses >= REFRESHES) { over = true; clearTimeout(timer); o.lost(); return; }
    misses++;
    o.refresh();
    wait();
  }
  return {
    settled: () => { if (!over) wait(); },
    loaded: (full) => {
      if (over) return;
      if (!full) { miss(); return; }
      clearTimeout(timer);
      misses = 0;
      o.shown();
    },
    stop: () => { over = true; clearTimeout(timer); },
  };
}
