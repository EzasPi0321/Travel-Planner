import { useEffect, useRef, useState, type PointerEvent } from 'react';

function rubberBand(overshoot: number) {
  const deadZone = 12;
  const softness = 150;
  const ceiling = 36;
  const past = Math.max(0, Math.abs(overshoot) - deadZone);
  const mag = ceiling * (past / (past + softness));
  return Math.sign(overshoot) * mag;
}

interface Drag { y0: number; lastY: number; lastT: number; vy: number; moved: boolean }

/** How far the sheet follows the finger: 1:1 inside its travel, rubber-banded past either end. */
function sheetOffset(raw: number, tall: boolean) {
  const span = window.innerHeight * 0.24;
  if (tall) {
    if (raw < 0) return rubberBand(raw);
    if (raw > span) return span + rubberBand(raw - span);
  } else {
    if (raw > 0) return rubberBand(raw);
    if (raw < -span) return -span + rubberBand(raw + span);
  }
  return raw;
}

/** Where the sheet settles: a flick wins, else past a third of the travel. null = stay. */
function settle(d: Drag, y: number): boolean | null {
  const dy = y - d.y0;
  const span = window.innerHeight * 0.24;
  if (Math.abs(d.vy) > 0.1) return d.vy < 0;
  if (Math.abs(dy) > span * 0.35) return dy < 0;
  return null;
}

const NO_DRAG = 'input, select, textarea, [contenteditable="true"], .leaflet-container';

/**
 * Phone bottom sheet. Drag it by the handle, by its header, or by the list itself:
 * pulling the list down when it is scrolled to the top lowers the sheet, and pushing
 * the low sheet up raises it, the way map apps do. 1:1 tracking, flick, rubber band.
 */
export function useSheetDrag() {
  const [tall, setTall] = useState(false);
  const [sheetDragging, setSheetDragging] = useState(false);
  const sideRef = useRef<HTMLElement>(null);
  const tallRef = useRef(tall);
  tallRef.current = tall;
  const dragRef = useRef<Drag | null>(null);
  const suppressClickRef = useRef(false);

  const track = (d: Drag, y: number) => {
    const now = performance.now();
    d.vy = (y - d.lastY) / Math.max(1, now - d.lastT);
    d.lastY = y;
    d.lastT = now;
    sideRef.current?.style.setProperty('--sheet-drag', `${sheetOffset(y - d.y0, tallRef.current).toFixed(1)}px`);
  };

  const finish = (d: Drag, y: number) => {
    setSheetDragging(false);
    sideRef.current?.style.removeProperty('--sheet-drag');
    if (!d.moved) return;
    suppressClickRef.current = true;
    window.setTimeout(() => { suppressClickRef.current = false; }, 80);
    const to = settle(d, y);
    if (to !== null) setTall(to);
  };

  // Touch: native listeners, because a sheet drag must be able to stop the list from scrolling (passive: false).
  useEffect(() => {
    const side = sideRef.current;
    if (!side) return;
    let start: { x: number; y: number; zone: 'head' | 'pane'; pane: HTMLElement | null } | null = null;
    let drag: Drag | null = null;

    const onStart = (e: TouchEvent) => {
      drag = null;
      start = null;
      if (e.touches.length !== 1) return;
      const t = e.target as Element;
      if (t.closest(NO_DRAG)) return;
      const p = e.touches[0];
      if (t.closest('.handle, .head, .trip-tabs')) start = { x: p.clientX, y: p.clientY, zone: 'head', pane: null };
      else {
        const pane = t.closest<HTMLElement>('.pane');
        if (pane) start = { x: p.clientX, y: p.clientY, zone: 'pane', pane };
      }
    };

    const onMove = (e: TouchEvent) => {
      if (!start || e.touches.length !== 1) return;
      const p = e.touches[0];
      if (!drag) {
        const dx = p.clientX - start.x;
        const dy = p.clientY - start.y;
        if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
        if (Math.abs(dx) > Math.abs(dy)) { start = null; return; }
        if (start.zone === 'pane') {
          const atTop = (start.pane?.scrollTop ?? 0) <= 0;
          const lower = tallRef.current && dy > 0 && atTop;
          const raise = !tallRef.current && dy < 0;
          if (!lower && !raise) { start = null; return; }
        }
        drag = { y0: p.clientY, lastY: p.clientY, lastT: performance.now(), vy: 0, moved: true };
        setSheetDragging(true);
      }
      if (e.cancelable) e.preventDefault();
      track(drag, p.clientY);
    };

    const onEnd = (e: TouchEvent) => {
      const d = drag;
      drag = null;
      start = null;
      if (!d) return;
      finish(d, e.changedTouches[0]?.clientY ?? d.lastY);
    };

    side.addEventListener('touchstart', onStart, { passive: true });
    side.addEventListener('touchmove', onMove, { passive: false });
    side.addEventListener('touchend', onEnd);
    side.addEventListener('touchcancel', onEnd);
    return () => {
      side.removeEventListener('touchstart', onStart);
      side.removeEventListener('touchmove', onMove);
      side.removeEventListener('touchend', onEnd);
      side.removeEventListener('touchcancel', onEnd);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Mouse and pen: the handle only (touch is handled above).
  const onHandleDown = (e: PointerEvent<HTMLButtonElement>) => {
    if (e.pointerType === 'touch' || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { y0: e.clientY, lastY: e.clientY, lastT: performance.now(), vy: 0, moved: false };
    setSheetDragging(true);
  };

  const onHandleMove = (e: PointerEvent<HTMLButtonElement>) => {
    const d = dragRef.current;
    if (!d) return;
    if (Math.abs(e.clientY - d.y0) > 4) d.moved = true;
    track(d, e.clientY);
  };

  const onHandleEnd = (e: PointerEvent<HTMLButtonElement>) => {
    const d = dragRef.current;
    if (!d) return;
    dragRef.current = null;
    finish(d, e.clientY);
  };

  const onHandleClick = () => {
    if (!suppressClickRef.current) setTall((cur) => !cur);
  };

  return { sideRef, tall, setTall, sheetDragging, onHandleDown, onHandleMove, onHandleEnd, onHandleClick };
}
