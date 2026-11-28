import { useEffect, useRef, useState, type ReactNode } from 'react';

const REDUCED = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Collapsible disclosure animated on grid-template-rows (0fr -> 1fr) and inert when closed. */
export function Expander({ open, children, className = '' }: { open: boolean; children: ReactNode; className?: string }) {
  const innerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = innerRef.current as (HTMLDivElement & { inert: boolean }) | null;
    if (el) el.inert = !open;
  }, [open]);
  return (
    <div className={`expander ${className}`.trim()} data-open={open ? 'true' : 'false'}>
      <div ref={innerRef} className="expander-inner" aria-hidden={!open}>
        {children}
      </div>
    </div>
  );
}

/** Delays showing a pending spinner by 300ms and holds it at least 500ms once visible. */
export function useDelayedBusy(busy: boolean) {
  const [show, setShow] = useState(false);
  const shownAt = useRef(0);
  useEffect(() => {
    if (busy) {
      const t = window.setTimeout(() => {
        shownAt.current = performance.now();
        setShow(true);
      }, 300);
      return () => window.clearTimeout(t);
    }
    if (!show) return;
    const left = Math.max(0, 500 - (performance.now() - shownAt.current));
    const t = window.setTimeout(() => setShow(false), left);
    return () => window.clearTimeout(t);
  }, [busy, show]);
  return show;
}

/** Triggers a one-shot 360ms horizontal shake on explicit invalid submission. */
export function useShake(): [boolean, () => void] {
  const [active, setActive] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const trigger = () => {
    if (REDUCED()) return;
    window.clearTimeout(timer.current);
    setActive(false);
    requestAnimationFrame(() => {
      setActive(true);
      timer.current = window.setTimeout(() => setActive(false), 360);
    });
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return [active, trigger];
}

const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

/** Odometer-style numeric display in tabular-nums; slides only changing digits cleanly. */
export function RollingNumber({ value, format }: { value: number; format: (n: number) => string }) {
  const text = format(value);
  return (
    <span className="roll-wrap">
      <span className="sr" aria-live="polite">{text}</span>
      <span aria-hidden="true" className="roll-visual">
        {[...text].map((ch, idx) => {
          if (ch >= '0' && ch <= '9') {
            const d = Number(ch);
            return (
              <span key={`${text.length - idx}`} className="roll-win">
                <span className="roll-col" style={{ transform: `translateY(${-d * 10}%)` }}>
                  {DIGITS.map((n) => <span key={n}>{n}</span>)}
                </span>
              </span>
            );
          }
          return <span key={`c-${idx}-${ch}`} className="roll-static">{ch}</span>;
        })}
      </span>
    </span>
  );
}
