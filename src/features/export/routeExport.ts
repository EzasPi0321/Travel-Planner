import { bookingTitle } from '../../import/toBookings';
import { fmtDay, hm, toHM, toMin, tripDays } from '../../dates';
import { changeText, tripConnections } from '../../plan/connections';
import { crowKm } from '../../plan/geo';
import { holdsTicket } from '../../plan/reservations';
import { simulateTrip } from '../../plan/trip';
import { dayEndpoints, LUNCH_MIN } from '../../plan/schedule';
import type { LatLng, Place, Trip } from '../../types';

/** Every point goes to Google as coordinates: a stop's own name ("Sakaemachi Market izakaya alleys, Asato") often
 *  found nothing on a phone, and the route opened with that stop empty. */
const labelFor = (p: { lat: number; lng: number }) => `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;

/** A time of day; past midnight it says so: "01:30 (+1)". */
const clock = (m: number) => (m >= 1440 ? `${toHM(m - 1440)} (+1)` : toHM(m));

const PLACEHOLDER = /^(lunch|dinner|breakfast)\b/i;

/** Google takes up to 9 stops between the ends on a computer, but only 3 on a phone. */
export const WAYPOINTS_DESKTOP = 9, WAYPOINTS_PHONE = 3;
/** stops further apart than this are a ride, not a walk */
const AREA_KM = 15;

export interface RoutePart { url: string; first: number; last: number }

/** A day's stops as Google Maps walking routes, in order, from the day's start (hotel) to its end. A day with more stops
 *  than one link may carry is split into parts that share their end stop ("Stops 1–5", "Stops 5–9"), so no stop is
 *  ever dropped. `first`/`last` are stop numbers in the day (0 is the start, n+1 the end).
 *  Google Maps cannot draw transit through waypoints, so a route with any uses walking. */
export function googleMapsDayRoutes(
  places: Place[],
  start?: LatLng & { name?: string },
  end?: LatLng & { name?: string },
  maxWaypoints = WAYPOINTS_DESKTOP,
): RoutePart[] {
  // a "Lunch" or "Dinner" placeholder is no place to go; a day with under two real stops needs no route
  const real = places.map((p, i) => ({ p: p as LatLng, n: i + 1 })).filter((_, i) => !PLACEHOLDER.test(places[i].name.trim()));
  if (real.length < 2) return [];
  const pts = [...(start ? [{ p: start as LatLng, n: 0 }] : []), ...real, ...(end ? [{ p: end as LatLng, n: places.length + 1 }] : [])];
  // a walking route never crosses a long ride: the day breaks into areas wherever two stops in a row are over 15 km
  // apart (a booked train from Ueno, a day trip), and each area with two or more stops gets its own route
  const areas: (typeof pts)[] = [[]];
  pts.forEach((x, i) => { if (i && crowKm(pts[i - 1].p, x.p) > AREA_KM) areas.push([]); areas[areas.length - 1].push(x); });
  const step = maxWaypoints + 1;
  const parts: RoutePart[] = [];
  for (const area of areas) for (let a = 0; a < area.length - 1; a += step) {
    const seg = area.slice(a, a + step + 1);
    const mid = seg.slice(1, -1);
    const q = new URLSearchParams({ api: '1', origin: labelFor(seg[0].p), destination: labelFor(seg[seg.length - 1].p), travelmode: mid.length ? 'walking' : 'transit' });
    if (mid.length) q.set('waypoints', mid.map(({ p }) => labelFor(p)).join('|'));
    parts.push({ url: `https://www.google.com/maps/dir/?${q.toString()}`, first: seg[0].n, last: seg[seg.length - 1].n });
  }
  return parts;
}

/** One link for the whole day (the text itinerary): the first part, and how many stops it leaves out. */
export function googleMapsDayUrl(
  places: Place[],
  start?: LatLng & { name?: string },
  end?: LatLng & { name?: string },
): { url: string; truncated: number } | null {
  const parts = googleMapsDayRoutes(places, start, end);
  if (!parts.length) return null;
  const real = places.filter((p) => !PLACEHOLDER.test(p.name.trim())).length + (start ? 1 : 0) + (end ? 1 : 0);
  return { url: parts[0].url, truncated: Math.max(0, real - (WAYPOINTS_DESKTOP + 2)) };
}

/** Format the trip as clean, shareable plain text / Markdown for pasting into chat or notes. */
export function formatTripItinerary(trip: Trip): string {
  const sims = simulateTrip(trip);
  const byId = new Map(trip.places.map((p) => [p.id, p]));
  const lines: string[] = [
    `# ${trip.name} (${fmtDay(trip.start)} – ${fmtDay(trip.end)}, ${trip.travellers} traveller${trip.travellers > 1 ? 's' : ''})`,
  ];

  if (trip.bookings.length) {
    lines.push('', '## Bookings');
    for (const b of trip.bookings) {
      lines.push(`- ${b.kind.toUpperCase()}: ${bookingTitle(b)}${b.ref ? ` (${b.ref})` : ''}`);
    }
  }

  const days = tripDays(trip.start, trip.end);
  const conn = tripConnections(trip.bookings);
  sims.forEach((sim, i) => {
    const dayLabel = days[i] ? fmtDay(days[i]) : sim.date;
    const name = trip.dayLabels?.[sim.date]?.trim();
    lines.push('', `## Day ${i + 1}${name ? ` · ${name}` : ''} · ${dayLabel}`);
    const note = trip.dayNotes?.[sim.date]?.trim();
    if (note) lines.push(...note.split('\n').map((l, k) => `> ${k ? '' : 'Note: '}${l}`));
    if (!sim.rows.length && !trip.bookings.some((b) => b.events.some((e) => e.date === sim.date))) {
      lines.push('_Nothing planned yet_');
      return;
    }
    const ep = dayEndpoints(trip, sim.date);
    // flights and hotel times slot in among the stops by the clock
    const evs = trip.bookings.flatMap((b) => b.events.filter((e) => e.date === sim.date && !conn.skip.has(e)).map((e) => ({ e, b })))
      .sort((x, y) => x.e.time.localeCompare(y.e.time));
    const evLine = ({ e, b }: (typeof evs)[number]) => `- ${e.time} ${conn.changeAt.has(e) ? `Change planes ${changeText(conn.changeAt.get(e)!)}` : e.type === 'depart' ? `Fly out · ${e.where}` : e.type === 'arrive' ? `Land · ${e.where}` : `${e.type === 'checkin' ? 'Check in' : 'Check out'} · ${b.title}`}`;
    const lunch = (from: number) => `- ${clock(from)}–${clock(from + LUNCH_MIN)} Lunch break`;
    let ei = 0;
    for (const r of sim.rows) {
      while (ei < evs.length && toMin(evs[ei].e.time) < r.start) lines.push(evLine(evs[ei++]));
      if (r.lunch === 'before') lines.push(lunch(r.start - LUNCH_MIN));
      const ticket = r.place.fixed ? ` · ${holdsTicket(r.place) ? 'Ticket' : 'Set time'} ${r.place.fixed.time}${r.place.reservation?.status === 'todo' ? ' (not booked yet)' : ''}` : '';
      lines.push(`- ${clock(r.start)}–${clock(r.end)} **${r.place.name}** (${r.place.area ?? r.place.city ?? 'Stop'}, ${r.place.dur} min${ticket})`);
      if (r.lunch === 'after') lines.push(lunch(r.end));
    }
    while (ei < evs.length) lines.push(evLine(evs[ei++]));
    const route = googleMapsDayUrl(sim.rows.map((r) => r.place), ep.start ?? undefined, ep.end ?? undefined);
    if (route) lines.push(`  [Open route in Google Maps](${route.url})`);
    if (sim.back && ep.end) {
      lines.push(`  _Back to ${ep.end.name} ~${clock(sim.backAt)} (${hm(sim.moveMin)} moving${sim.yen ? `, ¥${sim.yen.toLocaleString()}` : ''})_`);
    }
  });

  if (trip.wishlist.length) {
    lines.push('', '## Wishlist');
    for (const id of trip.wishlist) {
      const p = byId.get(id);
      if (p) lines.push(`- ${p.name}${p.area ? ` (${p.area})` : ''}`);
    }
  }

  return lines.join('\n');
}

/** The itinerary as plain text for a chat app or notes: no Markdown marks, no long route links. */
export function plainTripItinerary(trip: Trip): string {
  return formatTripItinerary(trip)
    .split('\n')
    .filter((l) => !/^\s*\[Open route in Google Maps\]\(/.test(l))
    .map((l) => l.replace(/^#+ /, '').replace(/\*\*/g, '').replace(/^- /, '• ').replace(/^> /, '').replace(/^(\s*)_(.*)_$/, '$1$2'))
    .join('\n');
}

export function downloadItinerary(trip: Trip): void {
  const text = formatTripItinerary(trip);
  const blob = new Blob([text], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${trip.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'trip'}-itinerary.md`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
