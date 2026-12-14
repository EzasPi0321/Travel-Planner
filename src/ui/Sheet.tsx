import { useEffect, useRef, useState, type ReactNode } from 'react';
import { IX } from './icons';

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

export function Sheet({ title, eyebrow, onClose, children, foot, narrow = true, open = true, bodyClass = 'sb', dismissable = true }: SheetProps) {
  const [entered, setEntered] = useState(false);
  const scrimRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLElement>(null);
  const prevFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (open) {
      prevFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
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
    const restore = prevFocus.current;
    if (restore && restore.isConnected && !restore.closest('.sheet')) restore.focus();
  }, [open]);

  useEffect(() => {
    const scrimEl = scrimRef.current as (HTMLDivElement & { inert: boolean }) | null;
    const sheetEl = sheetRef.current as (HTMLElement & { inert: boolean }) | null;
    if (scrimEl) scrimEl.inert = !open;
    if (sheetEl) sheetEl.inert = !open;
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
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ),
        ).filter((el) => el.offsetParent !== null);
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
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
        role="dialog" aria-modal="true" aria-hidden={!open} aria-label={typeof title === 'string' ? title : eyebrow}>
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
