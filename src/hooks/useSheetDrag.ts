import { useRef, useState, type PointerEvent } from 'react';

function rubberBand(overshoot: number) {
  const deadZone = 12;
  const softness = 150;
  const ceiling = 36;
  const past = Math.max(0, Math.abs(overshoot) - deadZone);
  const mag = ceiling * (past / (past + softness));
  return Math.sign(overshoot) * mag;
}

/** Mobile bottom-sheet pointer drag with 1:1 tracking, velocity flick, and rubber-banding. */
export function useSheetDrag() {
  const [tall, setTall] = useState(false);
  const [sheetDragging, setSheetDragging] = useState(false);
  const sideRef = useRef<HTMLElement>(null);
  const dragRef = useRef<{ y0: number; lastY: number; lastT: number; vy: number; moved: boolean } | null>(null);
  const suppressClickRef = useRef(false);

  const onHandleDown = (e: PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { y0: e.clientY, lastY: e.clientY, lastT: performance.now(), vy: 0, moved: false };
    setSheetDragging(true);
  };

  const onHandleMove = (e: PointerEvent<HTMLButtonElement>) => {
    const d = dragRef.current;
    const side = sideRef.current;
    if (!d || !side) return;
    const raw = e.clientY - d.y0;
    if (Math.abs(raw) > 4) d.moved = true;
    const now = performance.now();
    const dt = Math.max(1, now - d.lastT);
    d.vy = (e.clientY - d.lastY) / dt;
    d.lastY = e.clientY;
    d.lastT = now;

    const span = window.innerHeight * 0.24;
    let offset = raw;
    if (tall) {
      if (raw < 0) offset = rubberBand(raw);
      else if (raw > span) offset = span + rubberBand(raw - span);
    } else {
      if (raw > 0) offset = rubberBand(raw);
      else if (raw < -span) offset = -span + rubberBand(raw + span);
    }
    side.style.setProperty('--sheet-drag', `${offset.toFixed(1)}px`);
  };

  const onHandleEnd = (e: PointerEvent<HTMLButtonElement>) => {
    const d = dragRef.current;
    const side = sideRef.current;
    if (!d) return;
    dragRef.current = null;
    setSheetDragging(false);
    side?.style.removeProperty('--sheet-drag');
    if (d.moved) {
      suppressClickRef.current = true;
      window.setTimeout(() => { suppressClickRef.current = false; }, 50);
      const dy = e.clientY - d.y0;
      const span = window.innerHeight * 0.24;
      if (Math.abs(d.vy) > 0.1) setTall(d.vy < 0);
      else if (Math.abs(dy) > span * 0.35) setTall(dy < 0);
    }
  };

  const onHandleClick = () => {
    if (!suppressClickRef.current) setTall((cur) => !cur);
  };

  return { sideRef, tall, setTall, sheetDragging, onHandleDown, onHandleMove, onHandleEnd, onHandleClick };
}
