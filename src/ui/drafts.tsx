// What someone has typed into a pop-up form but not saved yet. Closing the form any way (a tap outside, Escape, the
// close button) keeps it here until they save it or start again. Memory only: a pasted email is never written to the
// device by this, and closing or reloading the app forgets it.
const drafts = new Map<string, unknown>();

export const readDraft = <T,>(key: string): T | undefined => drafts.get(key) as T | undefined;
/** Keep a draft; undefined forgets it. */
export const keepDraft = (key: string, value: unknown): void => { if (value === undefined) drafts.delete(key); else drafts.set(key, value); };
export const clearDrafts = (): void => drafts.clear();

/** Only the fields that differ from the saved ones, or undefined when none do. Kept this way, a draft put back over a
 *  place that a friend has changed since does not undo the friend's change. */
export function changedFields<T extends object>(saved: T, now: T): Partial<T> | undefined {
  const keys = (Object.keys(now) as (keyof T)[]).filter((k) => JSON.stringify(now[k]) !== JSON.stringify(saved[k]));
  return keys.length ? Object.fromEntries(keys.map((k) => [k, now[k]])) as Partial<T> : undefined;
}

/** Says that a form opened with what was typed before, and offers a clean one. */
export function KeptNote({ text, clear, onClear }: { text: string; clear: string; onClear: () => void }) {
  return <p className="note kept" role="status">{text} <button type="button" className="linkbtn" onClick={onClear}>{clear}</button></p>;
}
