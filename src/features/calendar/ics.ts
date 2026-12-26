// Feature: export the plan to a calendar file. Cut by deleting src/features/calendar and its line in src/features/index.ts.
import type { Trip } from '../../types';
import { simulateTrip } from '../../plan/trip';
import { localEvents } from '../../import/toBookings';
import { LUNCH_MIN } from '../../plan/schedule';
import { modeLabel } from '../../plan/geo';
import { addDays, toHM, toMin } from '../../dates';
import { bookingRows, cleanName } from '../../plan/reservations';
import { openingOf } from '../../plan/opens';

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
/** A stop that runs past midnight ends on the next date. */
const stamp = (date: string, min: number) => { const m = Math.round(min), d = Math.floor(m / 1440); return `${addDays(date, d).replace(/-/g, '')}T${toHM(m - d * 1440).replace(':', '')}00`; };
/** Lines over 75 octets are folded, as the calendar format requires. */
const fold = (line: string) => { const out: string[] = []; let s = line; while (s.length > 74) { out.push(s.slice(0, 74)); s = ' ' + s.slice(74); } out.push(s); return out.join('\r\n'); };

/** One event per planned stop and per booking, in Tokyo time. */
export function tripToIcs(t: Trip, now = new Date()): string {
  const dtstamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const ev: string[] = [];
  // a time in Japan is Tokyo time; a flight event outside Japan (Sydney, a connection) is the clock time where it happens
  const add = (uid: string, date: string, start: number, end: number, title: string, where: string, note: string, local = true) => {
    const tz = local ? ';TZID=Asia/Tokyo' : '';
    ev.push('BEGIN:VEVENT', `UID:${uid}@travel-planner`, `DTSTAMP:${dtstamp}`, `DTSTART${tz}:${stamp(date, start)}`, `DTEND${tz}:${stamp(date, end)}`,
      fold(`SUMMARY:${esc(title)}`), fold(`LOCATION:${esc(where)}`), fold(`DESCRIPTION:${esc(note)}`), 'END:VEVENT');
  };
  for (const d of simulateTrip(t)) for (const r of d.rows) {
    const travel = r.leg.min > 0 ? `${r.leg.walk ? 'Walk' : modeLabel(r.leg.mode).replace(/^./, (c) => c.toUpperCase())} ${r.leg.min} min from the last stop (estimate). ` : '';
    if (r.lunch === 'before') add(`${d.date}-${r.place.id}-lunch`, d.date, r.start - LUNCH_MIN, r.start, 'Lunch break', r.place.area ?? r.place.city ?? '', 'Planned by the app');
    add(`${d.date}-${r.place.id}`, d.date, r.start, r.end, r.place.name, `${r.place.lat},${r.place.lng}`,
      `${travel}Directions: https://www.google.com/maps/dir/?api=1&destination=${r.place.lat},${r.place.lng}&travelmode=transit`);
    if (r.lunch === 'after') add(`${d.date}-${r.place.id}-lunch`, d.date, r.end, r.end + LUNCH_MIN, 'Lunch break', r.place.area ?? r.place.city ?? '', 'Planned by the app');
  }
  for (const b of t.bookings) {
    const local = new Set(localEvents(b));
    b.events.forEach((e, i) => {
      const m = toMin(e.time);
      add(`${b.id}-${i}`, e.date, m, m + 30, `${b.kind === 'flight' ? 'Flight' : 'Hotel'}: ${e.where}`, e.where, b.ref ? `Reference ${b.ref}` : '', local.has(e));
    });
  }
  // the app cannot ring a phone, but its calendar can: a booking that opens on a known day gets an entry with an alert
  for (const { place: p, date } of bookingRows(t)) {
    const o = p.reservation!.status === 'todo' ? openingOf(p.reservation!.opens, date) : null;
    if (!o || o.about) continue;
    const m = toMin(o.time ?? '09:00');
    add(`${p.id}-opens`, o.date, m, m + 15, `Book ${cleanName(p.name)}`, p.reservation!.url ?? '', `Booking opens${o.time ? ` at ${o.time} Japan time` : ' today'}. ${p.reservation!.note ?? ''}`.trim());
    ev.splice(ev.length - 1, 0, 'BEGIN:VALARM', 'ACTION:DISPLAY', fold(`DESCRIPTION:${esc(`Book ${cleanName(p.name)}`)}`), 'TRIGGER:-PT10M', 'END:VALARM');
  }
  // Japan has no daylight saving, so one STANDARD block defines the zone every event names
  const tz = ['BEGIN:VTIMEZONE', 'TZID:Asia/Tokyo', 'BEGIN:STANDARD', 'DTSTART:19700101T000000', 'TZOFFSETFROM:+0900', 'TZOFFSETTO:+0900', 'TZNAME:JST', 'END:STANDARD', 'END:VTIMEZONE'];
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Travel Planner//EN', 'CALSCALE:GREGORIAN', `X-WR-CALNAME:${esc(t.name)}`, ...tz, ...ev, 'END:VCALENDAR'].join('\r\n') + '\r\n';
}

export function downloadIcs(t: Trip) {
  const blob = new Blob([tripToIcs(t)], { type: 'text/calendar' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${t.name.replace(/[^\w-]+/g, '-').toLowerCase() || 'trip'}.ics`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
