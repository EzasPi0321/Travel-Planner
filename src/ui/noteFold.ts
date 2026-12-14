// Whether day notes show in full or as one line. One choice for every day, kept on this device.
import { useSyncExternalStore } from 'react';

const KEY = 'travel-planner.notes-collapsed.v1';
const listeners = new Set<() => void>();
const read = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } };

export function setNotesCollapsed(on: boolean): void {
  try { if (on) localStorage.setItem(KEY, '1'); else localStorage.removeItem(KEY); } catch { /* storage blocked: still changes for this visit */ }
  shut = on;
  listeners.forEach((f) => f());
}
let shut = read();
const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };

/** true when day notes are folded to one line */
export function useNotesCollapsed(): boolean {
  return useSyncExternalStore(subscribe, () => shut, () => false);
}
