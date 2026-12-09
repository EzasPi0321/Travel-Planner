import { useCallback, useEffect, useRef, type PointerEvent } from 'react';

function rubberBand(overshoot: number) {
  const deadZone = 12;
  const softness = 150;
  const ceiling = 36;
  const past = Math.max(0, Math.abs(overshoot) - deadZone);
  const mag = ceiling * (past / (past + softness));
  return Math.sign(overshoot) * mag;
}

interface Drag { y0: number; lastY: number; lastT: number; vy: number; moved: boolean }

/** The sheet's three resting places, as how far it sits below its raised position:
 *  0 raised (the list fills the screen), 1 half (map above, list below), 2 lowered (only its header shows). */
export type SheetLevel = 0 | 1 | 2;
/** how much of the lowered sheet stays on screen: the handle and the trip name */
export const PEEK = 92;
function levelY(l: SheetLevel) {
  const h = window.innerHeight;
  return l === 0 ? 0 : l === 1 ? h * 0.24 : Math.max(h * 0.24, h * 0.92 - PEEK);
}

/** How far the sheet follows the finger: 1:1 between raised and lowered, rubber-banded past either end. */
function sheetOffset(raw: number, from: SheetLevel) {
  const y = levelY(from) + raw, top = 0, bottom = levelY(2);
  const at = y < top ? top + rubberBand(y - top) : y > bottom ? bottom + rubberBand(y - bottom) : y;
  return at - levelY(from);
}

/** Where the sheet settles: a flick goes one place in its direction, else the nearest resting place. */
function settle(d: Drag, y: number, from: SheetLevel): SheetLevel {
  if (Math.abs(d.vy) > 0.1) return Math.max(0, Math.min(2, from + (d.vy < 0 ? -1 : 1))) as SheetLevel;
  const at = levelY(from) + (y - d.y0);
  return ([0, 1, 2] as SheetLevel[]).reduce((best, l) => Math.abs(levelY(l) - at) < Math.abs(levelY(best) - at) ? l : best, from);
}

const NO_DRAG = 'input, select, textarea, [contenteditable="true"], .leaflet-container';

/**
 * Phone bottom sheet. Drag it by the handle or its header. In the list a swipe up only scrolls
 * the list (it never covers the map), and pulling the list down when it is scrolled to the top
 * lowers a raised sheet. 1:1 tracking, flick, rubber band.
 */
export function useSheetDrag() {
  // The sheet's place lives on the page itself, not in React state: a drag or a snap must never redraw the trip
  // (a big trip took a beat to redraw at the start and the end of every drag, which felt like a delay).
  const sideRef = useRef<HTMLElement>(null);
  const levelRef = useRef<SheetLevel>(1);
  const setLevel = useCallback((next: SheetLevel | ((cur: SheetLevel) => SheetLevel)) => {
    const l = typeof next === 'function' ? next(levelRef.current) : next;
    levelRef.current = l;
    const side = sideRef.current;
    if (!side) return;
    side.classList.toggle('tall', l === 0);
    side.classList.toggle('low', l === 2);
    side.parentElement?.classList.toggle('map-only', l === 2);
    side.querySelector('.handle')?.setAttribute('aria-label', l === 1 ? 'Show more list' : 'Show the map with the list');
  }, []);
  const setSheetDragging = (on: boolean) => {
    const side = sideRef.current;
    if (!side) return;
    if (on) side.style.removeProperty('transition-duration');
    side.classList.toggle('dragging', on);
  };
  /** raise the sheet (true), or bring a raised one back to half so the map shows (false) */
  const setTall = useCallback((v: boolean) => setLevel((cur) => (v ? 0 : cur === 0 ? 1 : cur)), [setLevel]);
  const dragRef = useRef<Drag | null>(null);
  const suppressClickRef = useRef(false);

  const track = (d: Drag, y: number) => {
    const now = performance.now();
    d.vy = (y - d.lastY) / Math.max(1, now - d.lastT);
    d.lastY = y;
    d.lastT = now;
    // a transform on the sheet itself, not a CSS variable: a variable is inherited by every stop in the list, and a big
    // trip then restyled all of them on every finger move (about 55 ms each, which felt like the sheet lagging)
    const from = levelRef.current;
    const side = sideRef.current;
    if (side) side.style.transform = `translateY(${(levelY(from) + sheetOffset(y - d.y0, from)).toFixed(1)}px)`;
  };

  const finish = (d: Drag, y: number) => {
    const side = sideRef.current;
    const from = levelRef.current;
    const next = d.moved ? settle(d, y, from) : from;
    if (side && d.moved) {
      const curY = levelY(from) + sheetOffset(y - d.y0, from);
      const dist = Math.abs(levelY(next) - curY);
      const speed = Math.max(0.55, Math.abs(d.vy));
      const ms = Math.round(Math.max(120, Math.min(280, dist / speed)));
      side.style.transitionDuration = `${ms}ms`;
      const clear = () => { side.style.removeProperty('transition-duration'); side.removeEventListener('transitionend', clear); };
      side.addEventListener('transitionend', clear, { once: true });
    }
    setSheetDragging(false);
    side?.style.removeProperty('transform');
    if (!d.moved) return;
    suppressClickRef.current = true;
    window.setTimeout(() => { suppressClickRef.current = false; }, 80);
    setLevel(next);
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
      // the bottom edge belongs to the phone (the home bar swipe): never start a sheet drag there
      if (p.clientY > window.innerHeight - 28) return;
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
          // the list only ever lowers the sheet (pulled down at its top); a swipe up scrolls the list and never covers
          // the map: raise the sheet by its handle or header
          const lower = levelRef.current < 2 && dy > 0 && atTop;
          if (!lower) { start = null; return; }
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
    // a tap: a lowered sheet comes back to half, half goes up, raised goes back to half
    if (!suppressClickRef.current) setLevel((cur) => (cur === 1 ? 0 : 1));
  };

  return { sideRef, setTall, onHandleDown, onHandleMove, onHandleEnd, onHandleClick };
}
