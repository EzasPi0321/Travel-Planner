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
export const toMin = (t: HM) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
export const toHM = (m: number): HM => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(Math.round(m % 60)).padStart(2, '0')}`;
/** A time on the clock: a late night's 25:30 reads 01:30. */
export const clockHM = (m: number): HM => toHM(((m % 1440) + 1440) % 1440);
/** "45m" under an hour, "1h 05m" from an hour up: short enough for a day header. */
/** One way to write a length of time everywhere: "45 min", "1h", "1h 05m" */
export const dur = (m: number) => {
  const t = Math.round(m);
  if (t < 60) return `${t} min`;
  const h = Math.floor(t / 60), r = t % 60;
  return r ? `${h}h ${String(r).padStart(2, '0')}m` : `${h}h`;
};
export const hm = dur;
export const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Opening hours as shown: "10:00–20:00", or "open all day" for a place that never closes (00:00–23:59). */
export const hoursText = (open?: string, close?: string) => (!open ? '' : open === '00:00' && (!close || close >= '23:59') ? 'open all day' : `${open}–${close}`);

/** A city name as typed, with a capital when it was typed all in lower case ("kyoto" → "Kyoto"). */
export const cityName = (c: string) => (c === c.toLowerCase() ? c.replace(/(^|[\s-])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase()) : c);
