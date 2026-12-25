// When a booking opens, read from the words a traveller typed ("10 Feb 2027, 10:00 JST (sells out fast)",
// "4–6 weeks ahead"), so the Bookings tab can put what to book first at the top and say when it is time.
import { addDays, fmtDay, isISO } from '../dates';
import type { ISODate } from '../types';
import type { BookingRow } from './reservations';

export interface Opening {
  date: ISODate;
  /** Japan time; missing when only the day is known */
  time?: string;
  /** worked out from "2 months ahead": not a date anyone gave */
  about?: true;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MON = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?';
const pad = (n: number) => String(n).padStart(2, '0');

/** "10:00", "10am", "9.30 pm" */
function timeIn(s: string): string | undefined {
  const m = /\b(\d{1,2})[:.](\d{2})\s*(am|pm)?\b/i.exec(s) ?? /\b(\d{1,2})()\s*(am|pm)\b/i.exec(s);
  if (!m) return undefined;
  const half = m[3]?.toLowerCase();
  const h = half ? (+m[1] % 12) + (half === 'pm' ? 12 : 0) : +m[1], min = +(m[2] || 0);
  return h < 24 && min < 60 ? `${pad(h)}:${pad(min)}` : undefined;
}

/** N calendar months before a date; the 31st of a shorter month is its last day */
function monthsBefore(d: ISODate, n: number): ISODate {
  const [y, m, day] = d.split('-').map(Number);
  const at = y * 12 + (m - 1) - n, yy = Math.floor(at / 12), mm = at - yy * 12;
  return `${yy}-${pad(mm + 1)}-${pad(Math.min(day, new Date(Date.UTC(yy, mm + 1, 0)).getUTCDate()))}`;
}

/** The day booking opens, or null when the words do not say. `on` is the day the stop is planned. */
export function openingOf(text: string | undefined, on: ISODate | null): Opening | null {
  const s = (text ?? '').trim();
  if (!s) return null;
  const made = (y: number | undefined, m: number, d: number, rest: string): Opening | null => {
    const md = `${pad(m)}-${pad(d)}`;
    // no year given: the last such day before the stop
    const year = y ?? (on ? (md <= on.slice(5) ? +on.slice(0, 4) : +on.slice(0, 4) - 1) : undefined);
    const date = year ? `${year}-${md}` : '';
    if (!isISO(date)) return null;
    const time = timeIn(rest);
    return { date, ...(time ? { time } : {}) };
  };
  const iso = /\b(20\d\d)-(\d\d)-(\d\d)\b/.exec(s);
  if (iso) return made(+iso[1], +iso[2], +iso[3], s.replace(iso[0], ' '));
  const dm = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+${MON}(?:,?\\s+(20\\d\\d))?`, 'i').exec(s);
  if (dm) return made(dm[3] ? +dm[3] : undefined, MONTHS.indexOf(dm[2].toLowerCase()) + 1, +dm[1], s.replace(dm[0], ' '));
  const md = new RegExp(`\\b${MON}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s+(20\\d\\d))?`, 'i').exec(s);
  if (md) return made(md[3] ? +md[3] : undefined, MONTHS.indexOf(md[1].toLowerCase()) + 1, +md[2], s.replace(md[0], ' '));
  // "4–6 weeks ahead": the earliest of the two, so it is never too late
  const rel = /\b(\d{1,3})(?:\s*(?:-|–|—|to)\s*(\d{1,3}))?\s*(day|week|month)s?\s+(?:ahead|before|in advance|prior|early)\b/i.exec(s);
  if (rel && on) {
    const n = Math.max(+rel[1], +(rel[2] ?? 0)), unit = rel[3].toLowerCase();
    return { date: unit === 'month' ? monthsBefore(on, n) : addDays(on, -n * (unit === 'week' ? 7 : 1)), about: true };
  }
  return null;
}

/** The moment it opens. With no time given it is the start of that day in Japan. */
export const openMs = (o: Opening): number => Date.parse(`${o.date}T${o.time ?? '00:00'}:00+09:00`);

/** "Opens Wed, 10 Feb at 10:00 Japan time (12:00 where you are)" */
export function openText(o: Opening, now: number, here = -new Date(openMs(o)).getTimezoneOffset()): string {
  const open = openMs(o) <= now;
  if (o.about) return `${open ? 'Opened' : 'Opens'} about ${fmtDay(o.date)}`;
  if (!o.time) return `${open ? 'Opened' : 'Opens'} ${fmtDay(o.date)}`;
  const local = new Date(openMs(o) + here * 60_000).toISOString(), day = local.slice(0, 10);
  const yours = here === 540 ? '' : ` (${day === o.date ? '' : `${fmtDay(day)}, `}${local.slice(11, 16)} where you are)`;
  return `${open ? 'Opened' : 'Opens'} ${fmtDay(o.date)} at ${o.time} Japan time${yours}`;
}

/** What the typed words add to openText: "about 2 months ahead", or a warning in brackets. The date itself is not said twice. */
export const openExtra = (opens: string | undefined, o: Opening | null): string => (!o || o.about ? (opens ?? '').trim() : (/\(([^)]+)\)/.exec(opens ?? '')?.[1] ?? ''));

/** under the box while typing: how the words were read, and whether a reminder will follow */
export function openHint(o: Opening | null, now: number): string {
  if (!o) return 'No date found. Write it like “10 Feb 2027, 10:00” to be reminded.';
  return `${openText(o, now)}.${openMs(o) > now ? ' The Plan tab will remind you.' : ''}`;
}

export interface OpenRow extends BookingRow { opening: Opening | null }
/** What is still to book, in the order to do it: open now, then no opening date given, then what opens later. */
export function toBookOrder(rows: BookingRow[], now: number): { open: OpenRow[]; any: OpenRow[]; later: OpenRow[] } {
  const all = rows.filter((r) => r.place.reservation?.status === 'todo').map((r) => ({ ...r, opening: openingOf(r.place.reservation!.opens, r.date) }));
  const when = (r: OpenRow) => openMs(r.opening!);
  return {
    open: all.filter((r) => r.opening && when(r) <= now),
    any: all.filter((r) => !r.opening),
    later: all.filter((r) => r.opening && when(r) > now).sort((a, b) => when(a) - when(b)),
  };
}

const DAY = 86_400_000;
/** Worth a line on the Plan tab: opens within 3 days, or opened in the last 7, and not booked. Soonest to open first. */
export function openingSoon(rows: BookingRow[], now: number): (OpenRow & { opening: Opening })[] {
  const { open, later } = toBookOrder(rows, now);
  return [...open, ...later].filter((r): r is OpenRow & { opening: Opening } => !!r.opening && openMs(r.opening) - now <= 3 * DAY && now - openMs(r.opening) <= 7 * DAY)
    .sort((a, b) => Math.abs(openMs(a.opening) - now) - Math.abs(openMs(b.opening) - now));
}
