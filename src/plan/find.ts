// Search inside the trip: every word typed has to appear somewhere in the stop, hotel or flight.
import { clockHM, fmtDay, tripDays } from '../dates';
import type { ISODate, Trip } from '../types';
import { cleanName } from './reservations';
import type { DaySim } from './schedule';

export interface Found { kind: 'stop' | 'hotel' | 'flight'; id: string; name: string; date: ISODate | null; when: string }

/** letters only: "Tōdai-ji", "todaiji" and "Todai ji" are the same */
const plain = (s: string) => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const tight = (s: string) => s.replace(/[^\p{L}\p{N}]+/gu, '');

export function findInTrip(trip: Trip, sims: DaySim[], q: string, today?: ISODate): Found[] {
  const words = plain(q).split(/\s+/).map(tight).filter(Boolean);
  if (!words.length) return [];
  const days = tripDays(trip.start, trip.end);
  const dayText = (d: ISODate) => (days.includes(d) ? `Day ${days.indexOf(d) + 1} · ${fmtDay(d)}` : fmtDay(d));
  const at = new Map(sims.flatMap((s) => s.rows.map((r) => [r.place.id, { date: s.date, start: r.start }] as const)));
  const rows: (Found & { hay: string; key: string })[] = [];
  for (const p of trip.places) {
    const on = at.get(p.id), date = on?.date ?? null;
    if (!date && !trip.wishlist.includes(p.id) && !trip.unplaced.includes(p.id)) continue;
    rows.push({ kind: 'stop', id: p.id, name: cleanName(p.name), date, when: on ? `${dayText(on.date)} · ${clockHM(on.start)}` : trip.unplaced.includes(p.id) ? 'Did not fit' : 'Wishlist',
      hay: [p.name, p.area, p.city, p.reservation?.ref, p.reservation?.note, date && fmtDay(date)].filter(Boolean).join(' '), key: on ? `${on.date} ${clockHM(on.start)}` : '9' });
  }
  for (const b of trip.bookings) {
    const first = b.events[0], last = b.events[b.events.length - 1];
    if (!first) continue;
    // a return ticket is several flights on different days: each day is its own answer
    const on = b.kind === 'hotel' ? [first] : b.events.filter((e, i) => e.type === 'depart' && b.events.findIndex((x) => x.type === 'depart' && x.date === e.date) === i);
    for (const e of on) {
      if (!days.includes(e.date)) continue;
      rows.push({ kind: b.kind === 'hotel' ? 'hotel' : 'flight', id: b.id, name: b.kind === 'hotel' ? b.title : `Flight from ${e.where}`, date: e.date,
        when: b.kind === 'hotel' ? `${fmtDay(first.date)} to ${fmtDay(last.date)}` : `${dayText(e.date)} · ${e.time}`,
        hay: [b.title, b.ref, e.where, b.kind, b.kind === 'hotel' ? 'stay' : 'airport', ...b.events.filter((x) => x.date === e.date).map((x) => x.where)].filter(Boolean).join(' '), key: `${e.date} ${e.time}` });
    }
  }
  const score = (r: { name: string }) => { const n = plain(r.name); return n.startsWith(words[0]) ? 0 : words.every((w) => tight(n).includes(w)) ? 1 : 2; };
  const behind = (d: ISODate | null) => +(!!today && !!d && d < today);
  return rows.filter((r) => { const h = tight(plain(r.hay)); return words.every((w) => h.includes(w)); })
    .sort((a, b) => behind(a.date) - behind(b.date) || score(a) - score(b) || a.key.localeCompare(b.key))
    .map(({ hay: _h, key: _k, ...r }) => { void _h; void _k; return r; });
}
