import { fmtDay, hm, toHM, tripDays } from '../../dates';
import { simulateTrip } from '../../plan/trip';
import { dayEndpoints } from '../../plan/schedule';
import type { LatLng, Place, Trip } from '../../types';

const ll = (p: LatLng) => `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;

/** Build a multi-stop Google Maps directions URL for a day's stops.
 *  Google Maps allows up to 9 intermediate waypoints in the free URL API. */
export function googleMapsDayUrl(places: Place[], start?: LatLng, end?: LatLng): string | null {
  if (!places.length) return null;
  const origin = start ?? places[0];
  const dest = end ?? places[places.length - 1];
  const middle = start && end
    ? places
    : start
      ? places.slice(0, -1)
      : end
        ? places.slice(1)
        : places.slice(1, -1);
  const params = new URLSearchParams({
    api: '1',
    origin: ll(origin),
    destination: ll(dest),
    travelmode: 'transit',
  });
  const waypoints = middle.slice(0, 9).map(ll);
  if (waypoints.length) params.set('waypoints', waypoints.join('|'));
  return `https://www.google.com/maps/dir/?${params.toString()}`;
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
  sims.forEach((sim, i) => {
    const dayLabel = days[i] ? fmtDay(days[i]) : sim.date;
    lines.push('', `## Day ${i + 1} · ${dayLabel}`);
    if (!sim.rows.length) {
      lines.push('_Nothing planned yet_');
      return;
    }
    const ep = dayEndpoints(trip, sim.date);
    for (const r of sim.rows) {
      lines.push(`- ${toHM(r.start)}–${toHM(r.end)} **${r.place.name}** (${r.place.area ?? r.place.city ?? 'Stop'}, ${r.place.dur} min)`);
    }
    if (sim.back) {
      lines.push(`  _Back to ${ep.end.name} ~${toHM(sim.backAt)} (${hm(sim.moveMin)} moving${sim.yen ? `, ¥${sim.yen.toLocaleString()}` : ''})_`);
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
