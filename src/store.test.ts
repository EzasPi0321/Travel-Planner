import { describe, expect, it } from 'vitest';
import { loadTrip, saveTrip } from './store';
import { seedTrip } from './data/seed';

const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); } }; };

describe('saving and loading a trip', () => {
  it('a saved trip loads back unchanged', () => {
    const s = mem(); const t = { ...seedTrip(), name: 'Osaka' };
    expect(saveTrip(t, s)).toBe(true);
    expect(loadTrip(seedTrip, s)).toEqual(t);
  });
  it('corrupt, missing or wrong-version data falls back to the starter trip instead of crashing', () => {
    for (const raw of ['{not json', 'null', '{"version":2}', '{"version":1,"places":"x","days":{}}']) {
      expect(loadTrip(seedTrip, { getItem: () => raw }).name).toBe(seedTrip().name);
    }
    expect(loadTrip(seedTrip, null).name).toBe(seedTrip().name);
  });
  it('storage that throws (private mode) reports not saved instead of crashing', () => {
    expect(saveTrip(seedTrip(), { setItem: () => { throw new Error('quota'); } })).toBe(false);
  });
});
