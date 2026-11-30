import type { HM, ISODate } from './types';

export const D = (iso: ISODate) => new Date(iso + 'T00:00:00Z');
export const ymd = (d: Date): ISODate => d.toISOString().slice(0, 10);
export const addDays = (iso: ISODate, n: number): ISODate => { const d = D(iso); d.setUTCDate(d.getUTCDate() + n); return ymd(d); };
export const weekday = (iso: ISODate) => D(iso).getUTCDay();
export const isISO = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(D(s).getTime()) && ymd(D(s)) === s;

/** Every date from start to end inclusive, capped at 30 days so a typo cannot freeze the page. */
export function tripDays(start: ISODate, end: ISODate): ISODate[] {
  if (!isISO(start) || !isISO(end) || end < start) return isISO(start) ? [start] : [];
  const out: ISODate[] = [];
  for (let d = start; d <= end && out.length < 30; d = addDays(d, 1)) out.push(d);
  return out;
}

export const fmtDay = (iso: ISODate) => D(iso).toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
export const fmtLong = (iso: ISODate) => D(iso).toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
export const toMin = (t: HM) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
export const toHM = (m: number): HM => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(Math.round(m % 60)).padStart(2, '0')}`;
/** "45m" under an hour, "1h 05m" from an hour up: short enough for a day header. */
export const dur = (m: number) => (Math.round(m) < 60 ? `${Math.round(m)}m` : hm(m));
export const hm = (m: number) => `${Math.floor(m / 60)}h ${String(Math.round(m % 60)).padStart(2, '0')}m`;
export const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
