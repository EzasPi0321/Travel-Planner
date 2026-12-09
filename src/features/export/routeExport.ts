import { fmtDay, hm, toHM, toMin, tripDays } from '../../dates';
import { changeText, tripConnections } from '../../plan/connections';
import { simulateTrip } from '../../plan/trip';
import { dayEndpoints, LUNCH_MIN } from '../../plan/schedule';
import type { LatLng, Place, Trip } from '../../types';

const labelFor = (p: { name?: string; area?: string; city?: string; lat: number; lng: number }) =>
  p.name ? `${p.name}${p.area ? `, ${p.area}` : ''}${p.city ? `, ${p.city}` : ''}, Japan` : `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;

/** A time of day; past midnight it says so: "01:30 (+1)". */
const clock = (m: number) => (m >= 1440 ? `${toHM(m - 1440)} (+1)` : toHM(m));

const PLACEHOLDER = /^(lunch|dinner|breakfast)\b/i;

/** Build a multi-stop Google Maps directions URL for a day's stops.
 *  Google Maps URL API does not support waypoints with travelmode=transit,
 *  so multi-stop routes use travelmode=walking (avoids toll-highway driving defaults). */
export function googleMapsDayUrl(
  places: Place[],
  start?: LatLng & { name?: string },
  end?: LatLng & { name?: string },
): { url: string; truncated: number } | null {
  // a "Lunch" or "Dinner" placeholder is no place Google can find; a day with under two real stops needs no route
  places = places.filter((p) => !PLACEHOLDER.test(p.name.trim()));
  if (places.length < 2) return null;
  const origin = start ?? places[0];
  const dest = end ?? places[places.length - 1];
  const middle = start && end
    ? places
    : start
      ? places.slice(0, -1)
      : end
        ? places.slice(1)
        : places.slice(1, -1);
  const capped = middle.slice(0, 9);
  const truncated = Math.max(0, middle.length - capped.length);
  const params = new URLSearchParams({
    api: '1',
    origin: labelFor(origin),
    destination: labelFor(dest),
    travelmode: capped.length ? 'walking' : 'transit',
  });
  if (capped.length) params.set('waypoints', capped.map(labelFor).join('|'));
  return { url: `https://www.google.com/maps/dir/?${params.toString()}`, truncated };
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
      lines.push(`- ${b.kind.toUpperCase()}: ${b.title}${b.ref ? ` (${b.ref})` : ''}`);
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
      const ticket = r.place.fixed ? ` · Ticket ${r.place.fixed.time}` : '';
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
