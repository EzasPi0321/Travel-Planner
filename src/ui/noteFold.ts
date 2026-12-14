// Which day notes are folded to one line. Each day folds on its own; the choice is kept on this device.
import { useSyncExternalStore } from 'react';

const KEY = 'travel-planner.notes-folded.v2';
const listeners = new Set<() => void>();
const read = (): string[] => {
  try { const v = JSON.parse(localStorage.getItem(KEY) ?? '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []; } catch { return []; }
};
let folded = new Set(read());

export function setNoteFolded(date: string, on: boolean): void {
  folded = new Set(folded);
  if (on) folded.add(date); else folded.delete(date);
  try { if (folded.size) localStorage.setItem(KEY, JSON.stringify([...folded])); else localStorage.removeItem(KEY); } catch { /* storage blocked: still changes for this visit */ }
  listeners.forEach((f) => f());
}
const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };

/** true when this day's note is folded to one line */
export function useNoteFolded(date: string): boolean {
  return useSyncExternalStore(subscribe, () => folded.has(date), () => false);
}
