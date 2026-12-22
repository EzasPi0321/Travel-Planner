import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { INDEX_WAIT_MS, mapTrouble, retrier } from './mapRecovery';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('the map recovers from a bad first few seconds', () => {
  it('MR1 a lost connection is recognised in every browser\'s words', () => {
    for (const m of ['Load failed', 'Failed to fetch', 'NetworkError when attempting to fetch resource.', 'AJAXError: Service Unavailable (503): https://tiles.openfreemap.org/planet', 'The network connection was lost.', 'The request timed out.']) expect(mapTrouble(m), m).toBe('network');
    expect(mapTrouble('Worker failed to load. Check that the worker URL is correct.')).toBe('worker');
    expect(mapTrouble('Failed to initialize WebGL')).toBe('webgl');
    expect(mapTrouble('layers.x: unknown property')).toBe('other');
  });

  it('MR2 a failed request is asked for again, with longer and longer waits', () => {
    const at: number[] = []; const t0 = Date.now();
    const r = retrier(() => { at.push((Date.now() - t0) / 1000); r.failed(); });
    r.failed();
    vi.advanceTimersByTime(65_000);
    expect(at).toEqual([1, 3, 7, 15, 31, 61]);
    r.stop();
  });

  it('MR3 a request that never answers is asked for again', () => {
    const again = vi.fn(); const r = retrier(again);
    r.waiting(INDEX_WAIT_MS);
    vi.advanceTimersByTime(INDEX_WAIT_MS - 1); expect(again).toHaveBeenCalledTimes(0);
    vi.advanceTimersByTime(1); expect(again).toHaveBeenCalledTimes(1);
    r.arrived(); vi.advanceTimersByTime(300_000); expect(again).toHaveBeenCalledTimes(1);
  });

  it('MR4 one tile arriving does not cancel the retry for another that failed', () => {
    const again = vi.fn(); const r = retrier(again);
    r.failed(); r.arrived();
    vi.advanceTimersByTime(1000); expect(again).toHaveBeenCalledTimes(1);
    r.arrived(); vi.advanceTimersByTime(300_000); expect(again).toHaveBeenCalledTimes(1);
  });

  it('MR5 a tile that always fails while others arrive is not asked for every second', () => {
    const again = vi.fn(); const r = retrier(() => { again(); r.arrived(); r.failed(); });
    r.failed(); vi.advanceTimersByTime(600_000);
    expect(again.mock.calls.length).toBeLessThan(30);
    r.stop();
  });

  it('MR6 with no signal nothing is asked for; the signal coming back asks at once', () => {
    let online = false; const again = vi.fn(); const r = retrier(again, () => online);
    r.failed(); vi.advanceTimersByTime(120_000); expect(again).toHaveBeenCalledTimes(0);
    online = true; r.nudge(); expect(again).toHaveBeenCalledTimes(1);
    r.arrived(); r.nudge(); expect(again).toHaveBeenCalledTimes(1);
  });

  it('MR7 a map that was taken away asks for nothing more', () => {
    const again = vi.fn(); const r = retrier(again);
    r.failed(); r.stop(); r.failed(); r.waiting(10); r.nudge();
    vi.advanceTimersByTime(120_000); expect(again).toHaveBeenCalledTimes(0);
  });
});
