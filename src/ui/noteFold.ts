// Which day notes are open in full. A long note shows its first two lines; each day opens on its own, kept on this device.
import { useSyncExternalStore } from 'react';

const KEY = 'travel-planner.notes-open.v1';
const listeners = new Set<() => void>();
const read = (): string[] => {
  try { const v = JSON.parse(localStorage.getItem(KEY) ?? '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []; } catch { return []; }
};
let opened = new Set(read());

export function setNoteOpen(date: string, on: boolean): void {
  opened = new Set(opened);
  if (on) opened.add(date); else opened.delete(date);
  try { if (opened.size) localStorage.setItem(KEY, JSON.stringify([...opened])); else localStorage.removeItem(KEY); } catch { /* storage blocked: still changes for this visit */ }
  listeners.forEach((f) => f());
}
const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };

/** true when this day's note shows in full */
export function useNoteOpen(date: string): boolean {
  return useSyncExternalStore(subscribe, () => opened.has(date), () => false);
}
