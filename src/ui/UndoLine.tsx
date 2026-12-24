// "Removed … · Undo", shown where the removed thing was. It stays until it is closed or something else is removed, so a
// slip can be taken back without a race against a timer.
import { useEffect, useRef } from 'react';
import { IX } from './icons';

export interface Removed { /** the removed thing: the line goes once this is back in its list */ id: string; /** where it was in its list */ index: number; text: string; undo: () => void }

const short = (t: string) => (t.length > 60 ? `${t.slice(0, 58).trimEnd()}…` : t);

export function UndoLine({ removed, onClose }: { removed: Removed; onClose: () => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  // the button that was pressed has just gone: keep keyboard users in place, on Undo
  useEffect(() => { ref.current?.focus({ preventScroll: true }); }, [removed]);
  const undo = () => {
    removed.undo(); onClose();
    // and back on the thing itself once it is there again
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-removes="${CSS.escape(removed.id)}"]`)?.focus({ preventScroll: true }));
  };
  return (
    <div className="banner undo-line">
      <span role="status">Removed “{short(removed.text)}” · <button ref={ref} type="button" className="linkbtn" onClick={undo}>Undo</button></span>
      <button type="button" className="xbtn" onClick={onClose} aria-label="Dismiss"><IX /></button>
    </div>
  );
}

/** Rows with the undo line in the place of the row that was removed. */
export function withUndoLine<T extends { id: string }, R>(items: T[], removed: Removed | null, row: (x: T, i: number) => R, line: (r: Removed) => R): R[] {
  const out = items.map(row);
  if (removed && !items.some((x) => x.id === removed.id)) out.splice(Math.min(removed.index, out.length), 0, line(removed));
  return out;
}
