// On a phone the on-screen keyboard covers the bottom of the page, and this app never scrolls the page (only its
// lists), so the browser cannot move a text box above the keyboard. This keeps --kb (the keyboard's height) and
// --vvh (the height left above it) up to date, and bottom sheets sit on top of the keyboard instead of under it.
export function installKeyboardInset(): void {
  const vv = typeof window !== 'undefined' ? window.visualViewport : null;
  if (!vv) return;
  const root = document.documentElement;
  let last = '';
  const set = () => {
    const kb = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
    const key = `${kb}|${Math.round(vv.height)}`;
    if (key === last) return;
    last = key;
    root.style.setProperty('--kb', `${kb}px`);
    root.style.setProperty('--vvh', `${Math.round(vv.height)}px`);
  };
  vv.addEventListener('resize', set);
  vv.addEventListener('scroll', set);
  set();
}
