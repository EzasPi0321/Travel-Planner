import { useCallback, useEffect, useRef, useState } from 'react';
import type { Trip } from './types';

const KEY = 'travel-planner.trip.v1';

export function loadTrip(seed: () => Trip, storage: Pick<Storage, 'getItem'> | null = safeStorage()): Trip {
  try {
    const raw = storage?.getItem(KEY);
    if (!raw) return seed();
    const t = JSON.parse(raw) as Trip;
    if (t?.version !== 1 || !Array.isArray(t.places) || typeof t.days !== 'object') return seed();
    return t;
  } catch {
    return seed();
  }
}

export function saveTrip(t: Trip, storage: Pick<Storage, 'setItem'> | null = safeStorage()): boolean {
  try { storage?.setItem(KEY, JSON.stringify(t)); return !!storage; } catch { return false; }
}

function safeStorage(): Storage | null {
  try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; }
}

export function clearSaved() { try { safeStorage()?.removeItem(KEY); } catch { /* ignore */ } }

/** The trip plus an updater; every change is saved to this browser. */
export function useTrip(seed: () => Trip) {
  const [trip, setTrip] = useState<Trip>(() => loadTrip(seed));
  const first = useRef(true);
  const fromOtherTab = useRef(false);
  const [saved, setSaved] = useState(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    // a trip that just arrived from another tab is already saved; writing it back would only echo
    if (fromOtherTab.current) { fromOtherTab.current = false; return; }
    setSaved(saveTrip(trip));
  }, [trip]);
  // Another tab saved: show its trip here too, so this tab's next save cannot erase that change.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== KEY || e.newValue == null) return;
      const raw = e.newValue;
      fromOtherTab.current = true;
      setTrip(loadTrip(seed, { getItem: () => raw }));
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [seed]);
  const update = useCallback((f: (t: Trip) => Trip) => setTrip((t) => f(t)), []);
  return { trip, update, saved, reset: (next: Trip = seed()) => { clearSaved(); setTrip(next); } };
}
