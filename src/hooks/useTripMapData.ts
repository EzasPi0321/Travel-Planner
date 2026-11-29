import { useMemo } from 'react';
import { fmtDay, toHM } from '../dates';
import type { Group } from '../collab/useGroup';
import { interpolateAlongPath, resolveLegGeometry } from '../plan/routeGeo';
import { dayEndpoints, type BasePoint, type DaySim } from '../plan/schedule';
import type { Booking, ISODate, LatLng, Place, Trip } from '../types';
import type { Line, Pin, ScrubMarker } from '../ui/MapView';

export const DAY_COLORS = ['#1D4ED8', '#9F1239', '#0D9488', '#6D28D9', '#B45309', '#0369A1', '#4338CA'];
export const dayColor = (i: number) => DAY_COLORS[i % DAY_COLORS.length];

const hasPos = (p: { lat: number; lng: number }) => Number.isFinite(p.lat) && Number.isFinite(p.lng);

interface MapDataArgs {
  viewTrip: Trip;
  sims: DaySim[];
  byId: Map<string, Place>;
  focusDay: ISODate | null;
  hotPlace: string | null;
  scrubMin: number | null;
  group: Group | null;
}

/** Compute memoized map pins, route lines, bases, and scrubber marker without rebuilding geometry on hover/scrub. */
export function useTripMapData({ viewTrip, sims, byId, focusDay, hotPlace, scrubMin, group }: MapDataArgs) {
  const hotelBookings = useMemo<Booking[]>(
    () => viewTrip.bookings.filter((b) => b.kind === 'hotel'),
    [viewTrip.bookings],
  );

  const { basePins, lines, allBases } = useMemo(() => {
    const outPins: Pin[] = [];
    const outLines: Line[] = [];
    const dayBasesSeen = new Map<string, BasePoint>();

    sims.forEach((s, i) => {
      const c = dayColor(i);
      const lane = (i % 3) - 1;
      const dim = !!focusDay && s.date !== focusDay;
      const ep = dayEndpoints(viewTrip, s.date);
      dayBasesSeen.set(`${ep.start.name}|${ep.start.lat}|${ep.start.lng}`, ep.start);
      dayBasesSeen.set(`${ep.end.name}|${ep.end.lat}|${ep.end.lng}`, ep.end);
      let prev: LatLng = ep.start;
      s.rows.forEach((r, j) => {
        outPins.push({ id: r.place.id, pos: r.place, color: c, text: String(j + 1), label: `${fmtDay(s.date)} · ${r.place.name}`, kind: 'stop', dimmed: dim, hot: false });
        outLines.push({ id: `${s.date}-${j}`, points: [prev, r.place], color: c, dashed: r.leg.walk, dimmed: dim, lane });
        prev = r.place;
      });
      if (s.rows.length && s.back) {
        outLines.push({ id: `${s.date}-back`, points: [prev, ep.end], color: c, dashed: s.back.walk, dimmed: dim, lane });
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
        color: off ? '#B91C1E' : by ? by.color : '#5B6270',
        text: off ? '!' : by ? (by.name.trim()[0] ?? '').toUpperCase() : '',
        label: p.name,
        kind: 'wish',
        dimmed: !!focusDay,
        hot: false,
      });
    }

    const bases = [...dayBasesSeen.values()];
    if (!bases.length) bases.push(viewTrip.base);
    bases.forEach((b, k) => outPins.push({
      id: `_base_${k}`,
      pos: b,
      color: hotelBookings.length ? 'var(--ink)' : '#4B5563',
      text: hotelBookings.length ? 'H' : 'S',
      label: hotelBookings.length ? `Hotel: ${b.name}` : `Start area: ${b.name}`,
      kind: 'base',
    }));

    return { basePins: outPins, lines: outLines, allBases: bases };
  }, [sims, viewTrip, byId, focusDay, group, hotelBookings.length]);

  const focusIdx = useMemo(() => (focusDay ? sims.findIndex((s) => s.date === focusDay) : -1), [focusDay, sims]);
  const focusSim = focusIdx >= 0 ? sims[focusIdx] : null;

  const scrubInfo = useMemo<{ min: number; max: number; cur: number; marker: ScrubMarker; activePlaceId: string | null } | null>(() => {
    if (!focusSim || !focusSim.rows.length) return null;
    const ep = dayEndpoints(viewTrip, focusSim.date);
    const first = focusSim.rows[0];
    const min = Math.max(0, first.arrive - first.leg.min);
    const max = focusSim.backAt || focusSim.rows[focusSim.rows.length - 1].end;
    const cur = Math.min(max, Math.max(min, scrubMin ?? min));
    const color = dayColor(focusIdx);

    let prev: LatLng = ep.start;
    for (const r of focusSim.rows) {
      const leave = r.arrive - r.leg.min;
      if (cur <= r.arrive) {
        const span = Math.max(1, r.arrive - leave);
        const geo = resolveLegGeometry(prev, r.place, r.leg.walk);
        const full = [prev, ...geo.points, r.place];
        const pos = interpolateAlongPath(full, (cur - leave) / span);
        return { min, max, cur, activePlaceId: r.place.id, marker: { pos, color, label: `${toHM(cur)} · ${r.leg.walk ? 'Walking' : 'On train'} to ${r.place.name}` } };
      }
      if (cur <= r.end) {
        return { min, max, cur, activePlaceId: r.place.id, marker: { pos: r.place, color, label: `${toHM(cur)} · At ${r.place.name}` } };
      }
      prev = r.place;
    }
    if (focusSim.back) {
      const last = focusSim.rows[focusSim.rows.length - 1];
      const span = Math.max(1, focusSim.backAt - last.end);
      const geo = resolveLegGeometry(last.place, ep.end, focusSim.back.walk);
      const full = [last.place, ...geo.points, ep.end];
      const pos = interpolateAlongPath(full, (cur - last.end) / span);
      return { min, max, cur, activePlaceId: null, marker: { pos, color, label: `${toHM(cur)} · Back to ${ep.end.name}` } };
    }
    return null;
  }, [focusSim, focusIdx, scrubMin, viewTrip]);

  const activeSpot = hotPlace ?? scrubInfo?.activePlaceId ?? null;
  const displayPins = useMemo(
    () => (activeSpot ? basePins.map((p) => (p.id === activeSpot ? { ...p, hot: true } : p)) : basePins),
    [basePins, activeSpot],
  );

  return { hotelBookings, displayPins, lines, allBases, focusSim, scrubInfo, activeSpot };
}
