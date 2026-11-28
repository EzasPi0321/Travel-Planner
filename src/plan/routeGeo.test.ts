import { describe, it, expect } from 'vitest';
import { findRailPath } from '../data/railGraph';
import { interpolateAlongPath, resolveLegGeometry } from './routeGeo';

describe('railGraph and routeGeo', () => {
  it('routes Tokyo Station to teamLab Planets (Toyosu) via real intermediate stations', () => {
    const path = findRailPath({ lat: 35.6812, lng: 139.7671 }, { lat: 35.6491, lng: 139.7897 });
    expect(path).not.toBeNull();
    expect(path!.stations.length).toBeGreaterThanOrEqual(3);
    expect(path!.stations[0].id).toBe('tokyo');
    expect(path!.stations[path!.stations.length - 1].id).toBe('toyosu');
  });

  it('connects intercity Tokyo to Kyoto along the Shinkansen corridor', () => {
    const geo = resolveLegGeometry({ lat: 35.6812, lng: 139.7671 }, { lat: 34.9858, lng: 135.7588 }, false);
    expect(geo.stations.map((s) => s.id)).toContain('nagoya');
    expect(geo.points.length).toBeGreaterThanOrEqual(4);
  });

  it('interpolates smoothly along a multi-point route polyline', () => {
    const pts = [
      { lat: 35.0, lng: 139.0 },
      { lat: 35.0, lng: 139.5 },
      { lat: 35.5, lng: 139.5 },
    ];
    const mid = interpolateAlongPath(pts, 0.5);
    expect(mid.lat).toBeCloseTo(35.0, 4);
    expect(mid.lng).toBeCloseTo(139.5, 4);
    expect(interpolateAlongPath(pts, 0)).toEqual(pts[0]);
    expect(interpolateAlongPath(pts, 1)).toEqual(pts[2]);
  });
});
