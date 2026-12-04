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

  it('takes the Mishima bus straight up to Kawaguchiko, not round through Tokyo', () => {
    const geo = resolveLegGeometry({ lat: 35.1265, lng: 138.911 }, { lat: 35.4988, lng: 138.7686 }, false);
    expect(geo.stations.map((s) => s.id)).toEqual(['mishima', 'kawaguchiko']);
  });

  it('runs Kyoto to Mishima along the Tokaido line, not through Hakone', () => {
    const geo = resolveLegGeometry({ lat: 34.9858, lng: 135.7588 }, { lat: 35.1265, lng: 138.911 }, false);
    const ids = geo.stations.map((s) => s.id);
    expect(ids[0]).toBe('kyoto');
    expect(ids[ids.length - 1]).toBe('mishima');
    expect(ids).not.toContain('hakone');
  });

  it('draws a plain curve when the only rail path is a long detour', () => {
    // Odawara to Kamakura: the graph only links them through Yokohama
    const geo = resolveLegGeometry({ lat: 35.2562, lng: 139.1556 }, { lat: 35.319, lng: 139.5504 }, false);
    expect(geo.stations).toEqual([]);
    expect(geo.points.length).toBeGreaterThan(2);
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
