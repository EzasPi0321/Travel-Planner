// Which control opened a sheet, so that closing the sheet can go back to it.

/** A control, or, for an item in a menu that will be gone by then, the menu's own button. */
function owner(el: Element | null): HTMLElement | null {
  if (!(el instanceof HTMLElement) || el === document.body) return null;
  // on a phone the menu is a dialog, and its button only says that it is open
  const menu = el.closest('[role="menu"], dialog');
  if (!menu) return el;
  const names = [...document.querySelectorAll<HTMLElement>('[aria-controls]')];
  return names.find((b) => { const list = document.getElementById(b.getAttribute('aria-controls')!); return !!list && menu.contains(list); })
    ?? document.querySelector<HTMLElement>('[aria-haspopup="dialog"][aria-expanded="true"]');
}

// Safari does not focus a button that is tapped or clicked, and a phone's menu lets go of focus before the sheet is on
// the page: the press itself is the only sure sign. It counts for as long as a sheet may take to download.
const PRESS_MS = 10_000;
let pressed: { el: HTMLElement; at: number } | null = null;
if (typeof document !== 'undefined') {
  document.addEventListener('click', (e) => {
    const el = e.target instanceof Element ? e.target.closest('button, a[href], [role="button"], [role="menuitem"]') : null;
    if (!el || el.closest('.sheet')) return;
    const by = owner(el);
    pressed = by && { el: by, at: Date.now() };
  }, true);
}

/** what opened the sheet on screen, kept when one sheet leads straight to another */
let last: HTMLElement | null = null;

export function openerNow(): HTMLElement | null {
  const at = document.activeElement;
  if (at?.closest('.sheet')) return last;
  last = owner(at) ?? (pressed && Date.now() - pressed.at < PRESS_MS ? pressed.el : null);
  return last;
}
