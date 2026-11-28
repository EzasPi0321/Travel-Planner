import { Fragment, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

export interface MoreMenuItem {
  id: string;
  label: string;
  disabled?: boolean;
  danger?: boolean;
  dividerBefore?: boolean;
}

interface MoreMenuProps {
  label: string;
  title?: string;
  icon: ReactNode;
  items: ReadonlyArray<MoreMenuItem>;
  onSelect: (id: string) => void;
  className?: string;
}

/**
 * MIT-adapted from @astryxdesign/core DropdownMenu / MoreMenu for React 18:
 * role="menu", Arrow/Home/End/Escape keyboard navigation, outside-click dismissal, and viewport-safe positioning.
 */
export function MoreMenu({ label, title, icon, items, onSelect, className = 'icon-btn' }: MoreMenuProps) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number; minWidth: number }>({ top: 0, left: 0, minWidth: 196 });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const closeMenu = (restoreFocus = false) => {
    setOpen(false);
    if (restoreFocus) {
      requestAnimationFrame(() => triggerRef.current?.focus());
    }
  };

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const btn = triggerRef.current;
      const menu = menuRef.current;
      if (!btn || !menu) return;
      const rect = btn.getBoundingClientRect();
      const mw = Math.max(196, menu.offsetWidth || 200);
      const mh = menu.offsetHeight || 220;
      const pad = 10;
      let left = rect.right - mw;
      if (left < pad) left = Math.min(rect.left, window.innerWidth - mw - pad);
      left = Math.max(pad, Math.min(left, window.innerWidth - mw - pad));

      let top = rect.bottom + 6;
      if (top + mh > window.innerHeight - pad) {
        const above = rect.top - mh - 6;
        top = above >= pad ? above : Math.max(pad, window.innerHeight - mh - pad);
      }
      setPos({ top, left, minWidth: 196 });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, items.length]);

  useEffect(() => {
    if (!open) return;
    const raf = requestAnimationFrame(() => {
      const first = menuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]:not([disabled])');
      first?.focus();
    });
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (menuRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeMenu(true);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKey);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const handleMenuKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const menu = menuRef.current;
    if (!menu) return;
    const enabled = Array.from(menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not([disabled])'));
    if (!enabled.length) return;
    const idx = enabled.indexOf(document.activeElement as HTMLButtonElement);

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      enabled[(idx + 1) % enabled.length].focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      enabled[(idx - 1 + enabled.length) % enabled.length].focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      enabled[0].focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      enabled[enabled.length - 1].focus();
    } else if (e.key === 'Tab') {
      closeMenu(false);
    }
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={className}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label}
        title={title ?? label}
        onClick={() => setOpen((v) => !v)}
      >
        {icon}
      </button>
      {open &&
        createPortal(
          <div
            ref={menuRef}
            className="menu-pop"
            role="menu"
            aria-label={label}
            style={{ top: pos.top, left: pos.left, minWidth: pos.minWidth }}
            onKeyDown={handleMenuKeyDown}
          >
            {items.map((item) => (
              <Fragment key={item.id}>
                {item.dividerBefore && <div className="menu-sep" role="separator" />}
                <button
                  type="button"
                  role="menuitem"
                  className={`menu-item ${item.danger ? 'danger' : ''}`.trim()}
                  disabled={item.disabled}
                  onClick={() => {
                    closeMenu(true);
                    onSelect(item.id);
                  }}
                >
                  <span>{item.label}</span>
                  {item.disabled && <span className="menu-badge">Current</span>}
                </button>
              </Fragment>
            ))}
          </div>,
          document.body,
        )}
    </>
  );
}
