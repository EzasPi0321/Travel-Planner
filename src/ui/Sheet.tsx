import { useEffect, useRef, useState, type ReactNode } from 'react';
import { IX } from './icons';
import { openerNow } from './opener';

interface SheetProps {
  title: ReactNode;
  eyebrow?: string;
  onClose: () => void;
  children: ReactNode;
  foot?: ReactNode;
  narrow?: boolean;
  open?: boolean;
  bodyClass?: string;
  /** false: Escape and a tap outside do nothing and there is no close button, for a sheet whose only way out must be a named choice */
  dismissable?: boolean;
}

/** Switch off everything behind the sheet for the keyboard and screen readers, but not the scrim or a spoken message.
 *  Returns what switches it back on; anything that was already off stays off. */
function quietBehind(sheet: HTMLElement): () => void {
  const off: HTMLElement[] = [];
  for (let el: HTMLElement | null = sheet; el && el !== document.body; el = el.parentElement) {
    for (const sib of el.parentElement?.children ?? []) {
      if (sib === el || !(sib instanceof HTMLElement) || sib.inert || sib.matches('.scrim, .sheet, [role="status"], [aria-live]')) continue;
      sib.inert = true;
      off.push(sib);
    }
  }
  return () => off.forEach((el) => { el.inert = false; });
}

export function Sheet({ title, eyebrow, onClose, children, foot, narrow = true, open = true, bodyClass = 'sb', dismissable = true }: SheetProps) {
  const [entered, setEntered] = useState(false);
  const scrimRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const wasOpen = useRef(false);
  // read while drawing: once the sheet is on the page, a box in it that takes focus has already hidden what opened it
  if (open && !wasOpen.current) opener.current = openerNow();
  wasOpen.current = open;

  useEffect(() => {
    if (open) {
      let innerRaf = 0;
      const outerRaf = requestAnimationFrame(() => {
        innerRaf = requestAnimationFrame(() => setEntered(true));
      });
      return () => {
        cancelAnimationFrame(outerRaf);
        cancelAnimationFrame(innerRaf);
      };
    }
    setEntered(false);
  }, [open]);

  useEffect(() => {
    const scrimEl = scrimRef.current as (HTMLDivElement & { inert: boolean }) | null;
    const sheetEl = sheetRef.current as (HTMLElement & { inert: boolean }) | null;
    if (scrimEl) scrimEl.inert = !open;
    if (sheetEl) sheetEl.inert = !open;
    if (!open || !sheetEl) return;
    const unquiet = quietBehind(sheetEl);
    // start inside: on the box that asked for focus, else on the sheet itself, so its name is read out and Tab goes on from there
    const start = () => { if (!sheetEl.contains(document.activeElement)) sheetEl.focus({ preventScroll: true }); };
    start();
    // a phone's menu is a dialog that keeps focus to itself until it has closed: start again then
    const menuClosed = () => window.setTimeout(start);
    document.addEventListener('close', menuClosed, true);
    return () => {
      document.removeEventListener('close', menuClosed, true);
      unquiet();
      const at = document.activeElement;
      // back to what opened it, unless focus has already gone somewhere on purpose
      if (opener.current?.isConnected && (!at || at === document.body || sheetEl.contains(at))) opener.current.focus({ preventScroll: true });
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (dismissable) onClose();
        return;
      }
      if (e.key === 'Tab' && sheetRef.current) {
        const focusables = Array.from(
          sheetRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])',
          ),
          // a box in a closed "Advanced" part cannot take focus, so it is not where the loop ends
        ).filter((el) => el.offsetParent !== null && (el.tagName === 'SUMMARY' || !el.closest('details:not([open])')));
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (!sheetRef.current.contains(document.activeElement)) {
          // the control that had focus is gone, as when one step of a sheet gives way to the next
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
        } else if (e.shiftKey && (document.activeElement === first || document.activeElement === sheetRef.current)) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [open, onClose, dismissable]);

  const isOpen = open && entered;
  return (
    <>
      <div ref={scrimRef} className="scrim" data-open={isOpen ? 'true' : 'false'} aria-hidden={!open} onClick={open && dismissable ? onClose : undefined} />
      <section ref={sheetRef} className={`sheet ${narrow ? 'narrow' : ''}`} data-open={isOpen ? 'true' : 'false'}
        tabIndex={-1} role="dialog" aria-modal="true" aria-hidden={!open} aria-label={typeof title === 'string' ? title : eyebrow}>
        <div className="sh">
          <div>{eyebrow && <div className="sh-sub">{eyebrow}</div>}<b>{title}</b></div>
          {dismissable && <button className="xbtn" onClick={onClose} aria-label="Close"><IX /></button>}
        </div>
        <div className={bodyClass}>{children}</div>
        {foot && <div className="sf">{foot}</div>}
      </section>
    </>
  );
}
