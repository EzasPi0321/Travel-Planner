import type { LatLng } from '../types';
import { findRailPath, type Station } from '../data/railGraph';

const walkCache = new Map<string, LatLng[]>();
const walkPending = new Map<string, Promise<LatLng[] | null>>();

const cacheKey = (a: LatLng, b: LatLng) => `${a.lat.toFixed(4)},${a.lng.toFixed(4)}->${b.lat.toFixed(4)},${b.lng.toFixed(4)}`;

/** Smooth quadratic Bezier fallback when no rail or street polyline is available. */
export function arcPoints(a: LatLng, b: LatLng, curve = 0.12): LatLng[] {
  const dx = b.lng - a.lng;
  const dy = b.lat - a.lat;
  if (Math.hypot(dx, dy) < 0.002) return [a, b];
  const mx = (a.lng + b.lng) / 2;
  const my = (a.lat + b.lat) / 2;
  const cx = mx - dy * curve;
  const cy = my + dx * curve;
  const pts: LatLng[] = [];
  const steps = 14;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    pts.push({
      lat: u * u * a.lat + 2 * u * t * cy + t * t * b.lat,
      lng: u * u * a.lng + 2 * u * t * cx + t * t * b.lng,
    });
  }
  return pts;
}

export interface LegGeometry {
  /** Main path points (station-to-station rail, street walk, or arc fallback). */
  points: LatLng[];
  /** Optional short dashed station-access connectors at start/end of a rail leg. */
  connectors: [LatLng, LatLng][];
  /** Transfer/board stations along the rail path. */
  stations: Station[];
}

/** Smooths sharp transit corners into clean rounded bends and applies parallel corridor offset on intermediate segments. */
function shapeRailPath(pts: LatLng[], laneOffset = 0): LatLng[] {
  if (pts.length < 2) return pts;
  const shifted = laneOffset === 0 ? pts : pts.map((p, i) => {
    if (i === 0 || i === pts.length - 1) return p;
    const a = pts[i - 1];
    const b = pts[i + 1];
    const dx = b.lng - a.lng;
    const dy = b.lat - a.lat;
    const len = Math.hypot(dx, dy) || 1;
    const d = laneOffset * 0.00075;
    return { lat: p.lat + (dx / len) * d, lng: p.lng - (dy / len) * d };
  });
  if (shifted.length < 3) return shifted;
  const out: LatLng[] = [shifted[0]];
  for (let i = 1; i < shifted.length - 1; i++) {
    const prev = shifted[i - 1];
    const curr = shifted[i];
    const next = shifted[i + 1];
    out.push({ lat: prev.lat * 0.22 + curr.lat * 0.78, lng: prev.lng * 0.22 + curr.lng * 0.78 });
    out.push(curr);
    out.push({ lat: curr.lat * 0.78 + next.lat * 0.22, lng: curr.lng * 0.78 + next.lng * 0.22 });
  }
  out.push(shifted[shifted.length - 1]);
  return out;
}

const MAX_DETOUR = 1.6;

function pathLength(pts: LatLng[]): number {
  let sum = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    sum += Math.hypot((a.lng - b.lng) * Math.cos(((a.lat + b.lat) * Math.PI) / 360), a.lat - b.lat);
  }
  return sum;
}

/** Synchronous geometry using cached OSRM walks or offline Japan station-to-station rail graph. */
export function resolveLegGeometry(from: LatLng, to: LatLng, walk: boolean, laneOffset = 0): LegGeometry {
  if (walk) {
    const hit = walkCache.get(cacheKey(from, to));
    return { points: hit ?? [from, to], connectors: [], stations: [] };
  }
  const rail = findRailPath(from, to);
  // A path far longer than the straight line means the graph lacks the real link (a bus, or a line not in it): draw a plain curve rather than a detour.
  if (rail && rail.railPoints.length >= 2 && pathLength([from, ...rail.railPoints, to]) <= MAX_DETOUR * pathLength([from, to]) + 0.01) {
    const shaped = shapeRailPath(rail.railPoints, laneOffset);
    const first = shaped[0];
    const last = shaped[shaped.length - 1];
    const connectors: [LatLng, LatLng][] = [];
    if (Math.hypot(from.lat - first.lat, from.lng - first.lng) > 0.001) connectors.push([from, first]);
    if (Math.hypot(to.lat - last.lat, to.lng - last.lng) > 0.001) connectors.push([last, to]);
    return { points: shaped, connectors, stations: rail.stations };
  }
  return { points: arcPoints(from, to), connectors: [], stations: [] };
}

/** A flight: one clean arc, never along the railway. */
export const flightGeometry = (from: LatLng, to: LatLng): LegGeometry => ({ points: arcPoints(from, to), connectors: [], stations: [] });

/** Fetches street-following walking geometry from public OSRM, cached once per leg. */
export async function fetchWalkGeometry(from: LatLng, to: LatLng): Promise<LatLng[] | null> {
  const k = cacheKey(from, to);
  if (walkCache.has(k)) return walkCache.get(k)!;
  if (walkPending.has(k)) return walkPending.get(k)!;

  const p = (async () => {
    try {
      const url = `https://router.project-osrm.org/route/v1/foot/${from.lng},${from.lat};${to.lng},${to.lat}?overview=full&geometries=geojson`;
      const res = await fetch(url, { signal: AbortSignal.timeout(4500) });
      if (!res.ok) return null;
      const data = await res.json() as { routes?: { geometry?: { coordinates?: [number, number][] } }[] };
      const coords = data.routes?.[0]?.geometry?.coordinates;
      if (!coords?.length) return null;
      const pts = coords.map(([lng, lat]) => ({ lat, lng }));
      walkCache.set(k, pts);
      return pts;
    } catch {
      return null;
    } finally {
      walkPending.delete(k);
    }
  })();

  walkPending.set(k, p);
  return p;
}

/** Interpolates a coordinate at progress t in [0, 1] along a polyline. */
export function interpolateAlongPath(pts: LatLng[], t: number): LatLng {
  if (!pts.length) return { lat: 35.6812, lng: 139.7671 };
  if (pts.length === 1 || t <= 0) return pts[0];
  if (t >= 1) return pts[pts.length - 1];

  let total = 0;
  const segs: number[] = [];
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i].lat - pts[i - 1].lat, pts[i].lng - pts[i - 1].lng);
    segs.push(d);
    total += d;
  }
  if (total === 0) return pts[0];
  let target = t * total;
  for (let i = 0; i < segs.length; i++) {
    if (target <= segs[i] || i === segs.length - 1) {
      const f = segs[i] > 0 ? target / segs[i] : 0;
      return {
        lat: pts[i].lat + (pts[i + 1].lat - pts[i].lat) * f,
        lng: pts[i].lng + (pts[i + 1].lng - pts[i].lng) * f,
      };
    }
    target -= segs[i];
  }
  return pts[pts.length - 1];
}
