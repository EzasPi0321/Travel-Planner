import { useMemo } from 'react';
import { fmtDay } from '../dates';
import { memberColor } from '../collab/changes';
import type { Group } from '../collab/useGroup';
import { dayEndpoints, type BasePoint, type DaySim } from '../plan/schedule';
import { dayBases, legLook } from '../plan/stays';
import type { Booking, ISODate, LatLng, Place, Trip } from '../types';
import type { Line, Pin } from '../ui/MapView';

/** Seven day colours chosen to stay apart from each other on a map: blue, red, green, orange, purple, teal, pink. */
export const DAY_COLORS = ['#1F4B8E', '#C83E2B', '#2D7A47', '#B45309', '#5B3E8E', '#0F6A7B', '#8C3B5A'];
export const dayColor = (i: number) => DAY_COLORS[i % DAY_COLORS.length];

/** One colour per city you stay in, in the order you get there: what the all-days map uses. */
export function cityColors(bases: Record<ISODate, string>): { name: string; color: string }[] {
  return [...new Set(Object.values(bases).filter(Boolean))].map((name, i) => ({ name, color: dayColor(i) }));
}

const hasPos = (p: { lat: number; lng: number }) => Number.isFinite(p.lat) && Number.isFinite(p.lng);

interface MapDataArgs {
  viewTrip: Trip;
  sims: DaySim[];
  byId: Map<string, Place>;
  focusDay: ISODate | null;
  hotPlace: string | null;
  group: Group | null;
}

/** Compute memoized map pins, route lines and bases without rebuilding geometry on hover. */
export function useTripMapData({ viewTrip, sims, byId, focusDay, hotPlace, group }: MapDataArgs) {
  const hotelBookings = useMemo<Booking[]>(
    () => viewTrip.bookings.filter((b) => b.kind === 'hotel'),
    [viewTrip.bookings],
  );

  const { cities, stayColors } = useMemo(() => {
    const bases = dayBases(viewTrip, sims);
    const list = cityColors(Object.fromEntries(sims.filter((s) => s.rows.length).map((s) => [s.date, bases[s.date]])));
    const of = new Map(list.map((c) => [c.name, c.color]));
    return { cities: list, stayColors: Object.fromEntries(sims.map((s, i) => [s.date, of.get(bases[s.date]) ?? dayColor(i)])) as Record<ISODate, string> };
  }, [viewTrip, sims]);

  const { basePins, lines, allBases } = useMemo(() => {
    const outPins: Pin[] = [];
    const outLines: Line[] = [];
    const dayBasesSeen = new Map<string, BasePoint>();
    /** the hotels or start points the focused day uses: the others are dimmed, so the map fits that day only */
    const focusedBases = new Set<string>();

    sims.forEach((s, i) => {
      // every day at once: a colour per city, since seven day colours repeat over a long trip. One day: its own colour.
      const c = focusDay ? dayColor(i) : stayColors[s.date];
      const look = (a: LatLng, b: LatLng, walk: boolean) => { const l = legLook(a, b, walk, s.window.hops); return { dashed: l === 'walk', flight: l === 'flight' }; };
      const lane = (i % 3) - 1;
      const dim = !!focusDay && s.date !== focusDay;
      const ep = dayEndpoints(viewTrip, s.date);
      for (const x of [ep.start, ep.end]) if (x) { dayBasesSeen.set(`${x.name}|${x.lat}|${x.lng}`, x); if (s.date === focusDay) focusedBases.add(`${x.name}|${x.lat}|${x.lng}`); }
      // no start location: the day's line starts at its first stop
      let prev: LatLng | null = ep.start;
      // a move day: the line runs to the new hotel first
      if (s.pre && prev) { outLines.push({ id: `${s.date}-pre`, points: [prev, s.pre.to], color: c, ...look(prev, s.pre.to, s.pre.leg.walk), dimmed: dim, lane }); prev = s.pre.to; }
      s.rows.forEach((r, j) => {
        outPins.push({ id: r.place.id, pos: r.place, color: c, text: String(j + 1), label: `${fmtDay(s.date)} · ${r.place.name}`, kind: 'stop', dimmed: dim, hot: false });
        if (prev) outLines.push({ id: `${s.date}-${j}`, points: [prev, r.place], color: c, ...look(prev, r.place, r.leg.walk), dimmed: dim, lane });
        prev = r.place;
      });
      if (s.rows.length && s.back && prev && ep.end) {
        outLines.push({ id: `${s.date}-back`, points: [prev, ep.end], color: c, ...look(prev, ep.end, s.back.walk), dimmed: dim, lane });
      }
    });

    const friendOf = (id: string) => {
      if (!group) return undefined;
      const m = group.state.members.find((x) => x.id === group.state.addedBy[id]);
      return m && m.id !== 'email' && m.id !== group.me.id ? m : undefined;
    };

    for (const id of [...viewTrip.wishlist, ...viewTrip.unplaced]) {
      const p = byId.get(id);
      if (!p || !hasPos(p)) continue;
      const by = friendOf(id);
      const off = viewTrip.unplaced.includes(id);
      outPins.push({
        id,
        pos: p,
        color: off ? '#C83E2B' : by ? memberColor(by.color) : '#625D55',
        text: off ? '!' : by ? (by.name.trim()[0] ?? '').toUpperCase() : '',
        label: p.name,
        kind: 'wish',
        dimmed: !!focusDay,
        hot: false,
      });
    }

    // only real hotels: a day with no hotel starts at its first stop, so a "start area" pin would point at nothing
    const bases = [...dayBasesSeen.values()];
    bases.forEach((b, k) => outPins.push({
      id: `_base_${k}`,
      pos: b,
      color: hotelBookings.length ? 'var(--ink)' : '#555963',
      text: hotelBookings.length ? 'H' : 'S',
      label: hotelBookings.length ? `Hotel: ${b.name}` : `Start area: ${b.name}`,
      kind: 'base',
      dimmed: !!focusDay && !focusedBases.has(`${b.name}|${b.lat}|${b.lng}`),
    }));

    return { basePins: outPins, lines: outLines, allBases: bases };
  }, [sims, viewTrip, byId, focusDay, group, hotelBookings.length, stayColors]);

  const activeSpot = hotPlace;
  const displayPins = useMemo(
    () => (activeSpot ? basePins.map((p) => (p.id === activeSpot ? { ...p, hot: true } : p)) : basePins),
    [basePins, activeSpot],
  );

  return { hotelBookings, displayPins, lines, allBases, cities, stayColors };
}
