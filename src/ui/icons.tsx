// Small line icons drawn for this app (no icon font, no emoji).
const S = { fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

export const IPlane = () => <svg viewBox="0 0 24 24" {...S}><path d="M10.5 13.5 3 11l1.5-1.5 7.5 1L16.5 6c1-1 2.5-1.5 3-1s0 2-1 3l-4.5 4.5 1 7.5L13.5 21 11 13.5" /></svg>;
export const IBed = () => <svg viewBox="0 0 24 24" {...S}><path d="M3 18V7M3 13h18v5M21 13a3 3 0 0 0-3-3h-7v3" /><circle cx="7" cy="10.5" r="1.6" /></svg>;
export const INav = () => <svg viewBox="0 0 24 24" {...S}><path d="M3 11l18-8-8 18-2-8-8-2z" /></svg>;
export const IMove = () => <svg viewBox="0 0 24 24" {...S}><circle cx="12" cy="5" r="1.25" fill="currentColor" stroke="none" /><circle cx="12" cy="12" r="1.25" fill="currentColor" stroke="none" /><circle cx="12" cy="19" r="1.25" fill="currentColor" stroke="none" /></svg>;
export const ITrash = () => <svg viewBox="0 0 24 24" {...S}><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></svg>;
export const IPlus = () => <svg viewBox="0 0 24 24" {...S}><path d="M12 5v14M5 12h14" /></svg>;
export const ISearch = () => <svg viewBox="0 0 24 24" {...S}><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>;
export const IWalk = () => <svg viewBox="0 0 24 24" {...S}><circle cx="13" cy="4" r="2" /><path d="m9 21 2-6 3 3v3M7 12l2-4 4 1 2 3 3 1M11 15l-2-3" /></svg>;
export const ITrain = () => <svg viewBox="0 0 24 24" {...S}><rect x="5" y="3" width="14" height="14" rx="3" /><path d="M5 11h14M8 21l2-4M16 21l-2-4" /><circle cx="9" cy="14" r=".5" /><circle cx="15" cy="14" r=".5" /></svg>;
export const IBowl = () => <svg viewBox="0 0 24 24" {...S}><path d="M3 11h18a9 9 0 0 1-18 0zM8 7c0-2 2-2 2-4M13 7c0-2 2-2 2-4" /></svg>;
export const IGear = () => <svg viewBox="0 0 24 24" {...S}><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 0 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 0 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 0 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 0 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></svg>;
export const ICheck = () => <svg viewBox="0 0 24 24" {...S}><path d="M5 13l4 4L19 7" /></svg>;
export const ICopy = () => <svg viewBox="0 0 24 24" {...S}><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></svg>;
export const Spinner = () => <span className="spinner" aria-hidden="true" />;
export const IUsers = () => <svg viewBox="0 0 24 24" {...S}><circle cx="9" cy="8" r="3.2" /><path d="M3 19c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5" /><circle cx="17" cy="9" r="2.6" /><path d="M16 13.6c2.9.2 5 2.2 5 5.4" /></svg>;
export const IHeart = ({ filled = false }: { filled?: boolean }) => <svg viewBox="0 0 24 24" {...S} fill={filled ? 'currentColor' : 'none'}><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" /></svg>;
export const IChat = () => <svg viewBox="0 0 24 24" {...S}><path d="M4 5h16v11H9l-5 4z" /></svg>;
export const ILink = () => <svg viewBox="0 0 24 24" {...S}><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" /></svg>;
