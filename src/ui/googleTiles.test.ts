import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { covers, GOOGLE_WAIT_MS, watchTiles } from './googleTiles';
import { FRESH_GAP_MS, mayOpenFresh } from './freshPage';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

const view = { left: 0, top: 0, right: 400, bottom: 800 };
const tile = (left: number, top: number, size = 256) => ({ left, top, right: left + size, bottom: top + size });
const setup = (online = true) => {
  const s = { online, hidden: false, refresh: vi.fn(), shown: vi.fn(), lost: vi.fn() };
  return { s, w: watchTiles({ refresh: s.refresh, shown: s.shown, lost: s.lost, isOnline: () => s.online, isHidden: () => s.hidden }) };
};

describe('Google\'s map on a weak signal', () => {
  it('GT1 a full set of tiles covers the view; one missing tile or one shrunken old tile does not', () => {
    const all = [0, 256].flatMap((x) => [0, 256, 512, 768].map((y) => tile(x, y)));
    expect(covers(all, view)).toBe(true);
    expect(covers(all.filter((_, i) => i !== 1), view)).toBe(false);
    expect(covers([tile(200, 400, 67)], view)).toBe(false); // the grey map with one small patch
    expect(covers([], view)).toBe(false);
    expect(covers([], { left: 0, top: 0, right: 0, bottom: 0 })).toBe(true);
  });

  it('GT2 tiles that come in time show Google\'s map and nothing else happens', () => {
    const { s, w } = setup();
    w.settled(); vi.advanceTimersByTime(3000); w.loaded(true); vi.advanceTimersByTime(300_000);
    expect(s.shown).toHaveBeenCalledTimes(1); expect(s.refresh).not.toHaveBeenCalled(); expect(s.lost).not.toHaveBeenCalled();
  });

  it('GT3 tiles that never answer are asked for once more, then the app\'s own map takes over for good', () => {
    const { s, w } = setup();
    w.settled(); vi.advanceTimersByTime(GOOGLE_WAIT_MS);
    expect(s.refresh).toHaveBeenCalledTimes(1); expect(s.lost).not.toHaveBeenCalled();
    vi.advanceTimersByTime(GOOGLE_WAIT_MS); expect(s.lost).toHaveBeenCalledTimes(1);
    w.settled(); w.loaded(true); vi.advanceTimersByTime(300_000);
    expect(s.shown).not.toHaveBeenCalled(); expect(s.lost).toHaveBeenCalledTimes(1);
  });

  it('GT4 "tiles loaded" with grey gaps is not believed, and a refresh that works puts it right', () => {
    const { s, w } = setup();
    w.settled(); w.loaded(false); expect(s.refresh).toHaveBeenCalledTimes(1); expect(s.shown).not.toHaveBeenCalled();
    w.loaded(true); expect(s.shown).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(300_000); expect(s.lost).not.toHaveBeenCalled();
    w.loaded(false); expect(s.refresh).toHaveBeenCalledTimes(2); // a later loss gets its own refresh
  });

  it('GT5 with no signal the app\'s own map takes over at once; a phone in a pocket is not a lost signal', () => {
    const off = setup(false); off.w.settled(); vi.advanceTimersByTime(GOOGLE_WAIT_MS);
    expect(off.s.lost).toHaveBeenCalledTimes(1); expect(off.s.refresh).not.toHaveBeenCalled();
    const { s, w } = setup(); s.hidden = true; w.settled(); vi.advanceTimersByTime(120_000);
    expect(s.refresh).not.toHaveBeenCalled(); expect(s.lost).not.toHaveBeenCalled(); w.stop();
  });

  it('GT6 the page opens again at most every 20 s, and never while someone is typing', () => {
    expect(mayOpenFresh(0, 1e12, false)).toBe(true);
    expect(mayOpenFresh(1e12, 1e12 + FRESH_GAP_MS - 1, false)).toBe(false);
    expect(mayOpenFresh(1e12, 1e12 + FRESH_GAP_MS, false)).toBe(true);
    expect(mayOpenFresh(0, 1e12, true)).toBe(false);
  });
});
