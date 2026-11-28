import { useEffect, type ReactNode } from 'react';

export function Sheet({ title, eyebrow, onClose, children, foot, narrow = true }: { title: ReactNode; eyebrow?: string; onClose: () => void; children: ReactNode; foot?: ReactNode; narrow?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <>
      <div className="scrim" onClick={onClose} />
      <section className={`sheet ${narrow ? 'narrow' : ''}`} role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : eyebrow}>
        <div className="sh">
          <div>{eyebrow && <div className="eyebrow">{eyebrow}</div>}<b>{title}</b></div>
          <button className="xbtn" onClick={onClose} aria-label="Close">×</button>
        </div>
        <div className="sb">{children}</div>
        {foot && <div className="sf">{foot}</div>}
      </section>
    </>
  );
}
