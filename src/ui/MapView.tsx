import { useEffect, useMemo, useRef, useState } from 'react';
import { MapContainer, TileLayer, Marker, Polyline, CircleMarker, Tooltip, useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import * as maplibregl from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';

maplibregl.setWorkerUrl(maplibreWorkerUrl);
import type { LatLng } from '../types';
import { fetchWalkGeometry, resolveLegGeometry } from '../plan/routeGeo';
import { TELEMETRY_STYLE } from './mapStyle';

export interface Pin { id: string; pos: LatLng; color: string; text: string; label: string; kind?: 'base' | 'wish' | 'stop' | 'air'; dimmed?: boolean; hot?: boolean }
export interface Line { id: string; points: LatLng[]; color: string; dashed?: boolean; dimmed?: boolean; lane?: number }
export interface ScrubMarker { pos: LatLng; color: string; label: string }

interface Props {
  pins: Pin[];
  lines: Line[];
  scrub?: ScrubMarker | null;
  onPick?: (p: LatLng) => void;
  onPin?: (id: string) => void;
  onHover?: (id: string | null) => void;
  fitKey: string;
  googleKey?: string;
  /** A pin to bring into view once, such as a place a friend just added. */
  spotlight?: string | null;
}

function hasWebGL(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

const icon = (p: Pin) => L.divIcon({
  className: '',
  html: `<div class="pin ${p.kind === 'base' ? 'base' : ''} ${p.hot ? 'hot' : ''} ${p.dimmed ? 'dim' : ''}" style="background:${p.color}">${p.text}</div>`,
  iconSize: [26, 26], iconAnchor: [13, 13],
});

const scrubIcon = (color: string) => L.divIcon({
  className: '',
  html: `<div class="scrub-dot" style="--scrub-color:${color}"></div>`,
  iconSize: [18, 18], iconAnchor: [9, 9],
});

function Fit({ pins, fitKey }: { pins: Pin[]; fitKey: string }) {
  const map = useMap();
  useEffect(() => {
    const active = pins.filter((p) => p.kind !== 'air' && !p.dimmed);
    const pts = (active.length ? active : pins.filter((p) => p.kind !== 'air')).map((p) => [p.pos.lat, p.pos.lng] as [number, number]);
    const portraitMobile = typeof window !== 'undefined' && window.innerWidth <= 820 && window.innerHeight > window.innerWidth;
    if (pts.length > 1) {
      map.fitBounds(L.latLngBounds(pts), portraitMobile
        ? { paddingTopLeft: [24, 54], paddingBottomRight: [24, 58], maxZoom: 14 }
        : { padding: [48, 48], maxZoom: 14 });
    } else if (pts.length === 1) map.setView(pts[0], 13);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey]);
  useEffect(() => { const t = setTimeout(() => map.invalidateSize(), 200); return () => clearTimeout(t); }, [map]);
  return null;
}

function Picker({ onPick }: { onPick?: (p: LatLng) => void }) {
  useMapEvents({ click: (e) => onPick?.({ lat: +e.latlng.lat.toFixed(5), lng: +e.latlng.lng.toFixed(5) }) });
  return null;
}

// ---- MapLibre GL custom vector cartography ----
function VectorMapView({
  pins, resolved, scrub, onPick, onPin, onHover, fitKey, spotlight, onFallback,
}: {
  pins: Pin[];
  resolved: { id: string; color: string; dashed?: boolean; dimmed?: boolean; geo: ReturnType<typeof resolveLegGeometry> }[];
  scrub?: ScrubMarker | null;
  onPick?: (p: LatLng) => void;
  onPin?: (id: string) => void;
  onHover?: (id: string | null) => void;
  fitKey: string;
  spotlight?: string | null;
  onFallback: () => void;
}) {
  const lastSpotRef = useRef<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<maplibregl.Marker[]>([]);
  const scrubMarkerRef = useRef<maplibregl.Marker | null>(null);
  const pickRef = useRef(onPick);
  const pinRef = useRef(onPin);
  const hoverRef = useRef(onHover);
  const fallbackRef = useRef(onFallback);
  pickRef.current = onPick;
  pinRef.current = onPin;
  hoverRef.current = onHover;
  fallbackRef.current = onFallback;
  const lastFitRef = useRef('');
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!containerRef.current) return;
    let map: maplibregl.Map;
    try {
      map = new maplibregl.Map({
        container: containerRef.current,
        style: TELEMETRY_STYLE,
        center: [139.76, 35.68],
        zoom: 11.5,
        attributionControl: false,
      });
    } catch {
      fallbackRef.current();
      return;
    }
    mapRef.current = map;

    map.on('error', (e: maplibregl.ErrorEvent) => {
      const msg = String(e.error?.message ?? '').toLowerCase();
      if (msg.includes('webgl') || msg.includes('worker')) fallbackRef.current();
    });

    map.on('load', () => {
      map.addSource('routes', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      map.addSource('stations', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });

      map.addLayer({
        id: 'routes-halo',
        type: 'line',
        source: 'routes',
        filter: ['==', ['get', 'dimmed'], false],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': '#FFFFFF',
          'line-width': ['case', ['get', 'dashed'], 4.5, 6.5],
          'line-opacity': 0.9,
        },
      });
      map.addLayer({
        id: 'routes-solid',
        type: 'line',
        source: 'routes',
        filter: ['==', ['get', 'dashed'], false],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': ['get', 'color'],
          'line-width': ['case', ['get', 'dimmed'], 2.2, 4],
          'line-opacity': ['case', ['get', 'dimmed'], 0.16, 0.94],
        },
      });
      map.addLayer({
        id: 'routes-walk',
        type: 'line',
        source: 'routes',
        filter: ['==', ['get', 'dashed'], true],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': ['get', 'color'],
          'line-width': ['case', ['get', 'dimmed'], 2, 3],
          'line-dasharray': [1.5, 2],
          'line-opacity': ['case', ['get', 'dimmed'], 0.16, 0.9],
        },
      });
      map.addLayer({
        id: 'transfer-stations',
        type: 'circle',
        source: 'stations',
        paint: {
          'circle-radius': 3.5,
          'circle-color': '#FFFFFF',
          'circle-stroke-color': ['get', 'color'],
          'circle-stroke-width': 2,
          'circle-opacity': ['case', ['get', 'dimmed'], 0.2, 1],
          'circle-stroke-opacity': ['case', ['get', 'dimmed'], 0.2, 1],
        },
      });
      setReady(true);
    });

    map.on('click', (e: maplibregl.MapMouseEvent) => {
      if (pickRef.current) {
        pickRef.current({ lat: +e.lngLat.lat.toFixed(5), lng: +e.lngLat.lng.toFixed(5) });
      }
    });

    const ro = new ResizeObserver(() => map.resize());
    ro.observe(containerRef.current);

    return () => {
      ro.disconnect();
      markersRef.current.forEach((m) => m.remove());
      scrubMarkerRef.current?.remove();
      map.remove();
      mapRef.current = null;
      setReady(false);
    };
  }, []);

  // Sync route GeoJSON, transfer stations, markers & bounds
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (ready) {
      const routeFeatures: GeoJSON.Feature[] = [];
      const stationFeatures: GeoJSON.Feature[] = [];
      for (const r of resolved) {
        if (r.geo.points.length >= 2) {
          routeFeatures.push({
            type: 'Feature',
            properties: { color: r.color, dashed: !!r.dashed, dimmed: !!r.dimmed },
            geometry: { type: 'LineString', coordinates: r.geo.points.map((p) => [p.lng, p.lat]) },
          });
        }
        for (const c of r.geo.connectors) {
          routeFeatures.push({
            type: 'Feature',
            properties: { color: r.color, dashed: true, dimmed: !!r.dimmed },
            geometry: { type: 'LineString', coordinates: c.map((p) => [p.lng, p.lat]) },
          });
        }
        r.geo.stations.forEach((st, idx) => {
          if (idx > 0 && idx < r.geo.stations.length - 1) {
            stationFeatures.push({
              type: 'Feature',
              properties: { color: r.color, dimmed: !!r.dimmed, name: st.name },
              geometry: { type: 'Point', coordinates: [st.lng, st.lat] },
            });
          }
        });
      }
      (map.getSource('routes') as maplibregl.GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features: routeFeatures });
      (map.getSource('stations') as maplibregl.GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features: stationFeatures });
    }

    markersRef.current.forEach((m) => m.remove());
    markersRef.current = pins.map((p) => {
      const wrap = document.createElement('div');
      wrap.className = 'pin-wrap';
      const el = document.createElement('div');
      el.className = `pin ${p.kind === 'base' ? 'base' : ''} ${p.hot ? 'hot' : ''} ${p.dimmed ? 'dim' : ''}`;
      el.style.background = p.color;
      el.style.opacity = p.dimmed ? '0.24' : '1';
      el.style.cursor = onPick ? 'crosshair' : 'pointer';
      el.textContent = p.text;
      el.title = p.label;
      wrap.appendChild(el);
      if (p.hot) {
        const tag = document.createElement('span');
        tag.className = 'pin-callout';
        tag.textContent = p.label.replace(/^[^·]+·\s*/, '');
        wrap.appendChild(tag);
      }
      wrap.addEventListener('click', (ev) => {
        if (pickRef.current) return;
        ev.stopPropagation();
        pinRef.current?.(p.id);
      });
      // a finger has no hover: a tap would leave the name stuck open
      wrap.addEventListener('pointerenter', (ev) => { if (!pickRef.current && ev.pointerType === 'mouse') hoverRef.current?.(p.id); });
      wrap.addEventListener('pointerleave', (ev) => { if (!pickRef.current && ev.pointerType === 'mouse') hoverRef.current?.(null); });
      const marker = new maplibregl.Marker({ element: wrap }).setLngLat([p.pos.lng, p.pos.lat]).addTo(map);
      if (p.hot) wrap.style.zIndex = '90';
      return marker;
    });

    const spot = spotlight && spotlight !== lastSpotRef.current ? pins.find((p) => p.id === spotlight) : undefined;
    lastSpotRef.current = spotlight ?? null;
    if (spot) {
      // a friend's new place: bring it to the middle instead of refitting everything
      lastFitRef.current = fitKey;
      map.easeTo({ center: [spot.pos.lng, spot.pos.lat], zoom: Math.max(map.getZoom(), 12.5), offset: [0, 40], duration: 450 }); // a little low, clear of the toast
    } else if (lastFitRef.current !== fitKey) {
      lastFitRef.current = fitKey;
      const active = pins.filter((p) => p.kind !== 'air' && !p.dimmed);
      const pts = active.length ? active : pins.filter((p) => p.kind !== 'air');
      const portraitMobile = window.innerWidth <= 820 && window.innerHeight > window.innerWidth;
      if (pts.length > 1) {
        const bounds = new maplibregl.LngLatBounds();
        pts.forEach((p) => bounds.extend([p.pos.lng, p.pos.lat]));
        map.fitBounds(bounds, {
          padding: portraitMobile
            ? { top: 64, bottom: 26, left: 28, right: 28 }
            : (scrub ? { top: 64, bottom: 96, left: 48, right: 48 } : { top: 64, bottom: 48, left: 48, right: 48 }), // clear of the day chips
          maxZoom: 14,
          duration: 380,
        });
      } else if (pts.length === 1) {
        map.easeTo({ center: [pts[0].pos.lng, pts[0].pos.lat], zoom: 13, duration: 380 });
      }
    }
  }, [pins, resolved, ready, fitKey, onPick, spotlight]);

  // Live scrub cursor marker
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!scrub) {
      scrubMarkerRef.current?.remove();
      scrubMarkerRef.current = null;
      return;
    }
    if (!scrubMarkerRef.current) {
      const el = document.createElement('div');
      el.className = 'scrub-dot';
      el.style.setProperty('--scrub-color', scrub.color);
      el.title = scrub.label;
      scrubMarkerRef.current = new maplibregl.Marker({ element: el }).setLngLat([scrub.pos.lng, scrub.pos.lat]).addTo(map);
    } else {
      const el = scrubMarkerRef.current.getElement();
      el.style.setProperty('--scrub-color', scrub.color);
      el.title = scrub.label;
      scrubMarkerRef.current.setLngLat([scrub.pos.lng, scrub.pos.lat]);
    }
  }, [scrub]);

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%' }}>
      <div ref={containerRef} style={{ width: '100%', height: '100%' }} />
      <div className="map-attr">© OpenFreeMap · © OpenStreetMap</div>
    </div>
  );
}

// ---- Optional Google Maps JS loader (loaded only when user saves a Google Maps key) ----
type GoogleMapsNS = {
  maps: {
    Map: new (el: HTMLElement, opts: Record<string, unknown>) => {
      fitBounds: (b: unknown, pad?: number) => void;
      setCenter: (pos: LatLng) => void;
      setZoom: (z: number) => void;
      addListener: (ev: string, fn: (e: { latLng?: { lat: () => number; lng: () => number } }) => void) => { remove: () => void };
    };
    LatLngBounds: new () => { extend: (pos: LatLng) => void };
    Marker: new (opts: Record<string, unknown>) => {
      setMap: (m: unknown) => void;
      addListener: (ev: string, fn: () => void) => void;
    };
    Polyline: new (opts: Record<string, unknown>) => { setMap: (m: unknown) => void };
    SymbolPath: { CIRCLE: unknown };
  };
};

let googlePromise: Promise<GoogleMapsNS> | null = null;
let loadedKey = '';

function loadGoogleMaps(key: string): Promise<GoogleMapsNS> {
  const g = (window as unknown as { google?: GoogleMapsNS }).google;
  if (g?.maps && loadedKey === key) return Promise.resolve(g);
  if (googlePromise && loadedKey === key) return googlePromise;
  loadedKey = key;
  googlePromise = new Promise((resolve, reject) => {
    const existing = document.getElementById('google-maps-js');
    if (existing) existing.remove();
    const s = document.createElement('script');
    s.id = 'google-maps-js';
    s.async = true;
    s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&v=weekly`;
    s.onload = () => {
      const ns = (window as unknown as { google?: GoogleMapsNS }).google;
      if (ns?.maps) resolve(ns);
      else reject(new Error('Google Maps did not initialize'));
    };
    s.onerror = () => reject(new Error('Could not load Google Maps'));
    document.head.appendChild(s);
  });
  return googlePromise;
}

function GoogleMapView({ pins, resolved, onPick, onPin, fitKey, googleKey, onFallback }: {
  pins: Pin[];
  resolved: { id: string; color: string; dashed?: boolean; dimmed?: boolean; geo: ReturnType<typeof resolveLegGeometry> }[];
  onPick?: (p: LatLng) => void;
  onPin?: (id: string) => void;
  fitKey: string;
  googleKey: string;
  onFallback: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const mapRef = useRef<InstanceType<GoogleMapsNS['maps']['Map']> | null>(null);
  const overlaysRef = useRef<{ setMap: (m: unknown) => void }[]>([]);
  const pickRef = useRef(onPick);
  const pinRef = useRef(onPin);
  pickRef.current = onPick;
  pinRef.current = onPin;
  const lastFitRef = useRef('');

  useEffect(() => {
    let alive = true;
    loadGoogleMaps(googleKey)
      .then((gm) => {
        if (!alive || !ref.current) return;
        if (!mapRef.current) {
          mapRef.current = new gm.maps.Map(ref.current, {
            center: { lat: 35.68, lng: 139.76 },
            zoom: 12,
            mapTypeControl: false,
            streetViewControl: false,
            fullscreenControl: false,
          });
          mapRef.current.addListener('click', (e) => {
            if (pickRef.current && e.latLng) {
              pickRef.current({ lat: +e.latLng.lat().toFixed(5), lng: +e.latLng.lng().toFixed(5) });
            }
          });
        }
        const map = mapRef.current;
        overlaysRef.current.forEach((o) => o.setMap(null));
        overlaysRef.current = [];

        for (const l of resolved) {
          const poly = new gm.maps.Polyline({
            path: l.geo.points,
            strokeColor: l.color,
            strokeOpacity: l.dashed ? 0 : (l.dimmed ? 0.16 : 0.88),
            strokeWeight: l.dashed ? 3 : 4,
            icons: l.dashed
              ? [{ icon: { path: gm.maps.SymbolPath.CIRCLE, fillOpacity: l.dimmed ? 0.2 : 0.9, fillColor: l.color, strokeWeight: 0, scale: 2.2 }, offset: '0', repeat: '10px' }]
              : undefined,
            clickable: false,
          });
          poly.setMap(map);
          overlaysRef.current.push(poly);
        }

        for (const p of pins) {
          const fill = p.color.startsWith('var(') ? '#1F2A44' : p.color;
          const marker = new gm.maps.Marker({
            position: p.pos,
            title: p.label,
            clickable: !pickRef.current,
            label: { text: p.text, color: '#ffffff', fontSize: '11px', fontWeight: '700' },
            icon: {
              path: gm.maps.SymbolPath.CIRCLE,
              fillColor: fill,
              fillOpacity: p.dimmed ? 0.3 : 1,
              strokeColor: '#ffffff',
              strokeWeight: 2,
              scale: p.hot ? 14 : p.kind === 'base' ? 12 : 11,
            },
          });
          marker.addListener('click', () => { if (!pickRef.current) pinRef.current?.(p.id); });
          marker.setMap(map);
          overlaysRef.current.push(marker);
        }

        if (lastFitRef.current !== fitKey) {
          lastFitRef.current = fitKey;
          const active = pins.filter((p) => p.kind !== 'air' && !p.dimmed);
          const pts = active.length ? active : pins.filter((p) => p.kind !== 'air');
          if (pts.length > 1) {
            const b = new gm.maps.LatLngBounds();
            pts.forEach((p) => b.extend(p.pos));
            map.fitBounds(b, 36);
          } else if (pts.length === 1) {
            map.setCenter(pts[0].pos);
            map.setZoom(13);
          }
        }
      })
      .catch(() => { if (alive) onFallback(); });
    return () => { alive = false; };
  }, [googleKey, pins, resolved, fitKey, onFallback]);

  return <div ref={ref} style={{ width: '100%', height: '100%' }} />;
}

export function MapView({ pins, lines, scrub, onPick, onPin, onHover, fitKey, googleKey, spotlight }: Props) {
  const [walkRev, setWalkRev] = useState(0);
  const [vectorFailed, setVectorFailed] = useState(() => !hasWebGL());
  const [googleFallback, setGoogleFallback] = useState(false);

  // Fetch real OSRM street paths in background for walking legs
  useEffect(() => {
    let alive = true;
    const walkLegs = lines.filter((l) => l.dashed && l.points.length >= 2);
    if (!walkLegs.length) return;
    Promise.all(walkLegs.map((l) => fetchWalkGeometry(l.points[0], l.points[l.points.length - 1])))
      .then((res) => { if (alive && res.some(Boolean)) setWalkRev((r) => r + 1); })
      .catch(() => {});
    return () => { alive = false; };
  }, [lines]);

  const resolved = useMemo(
    () => lines.map((l) => ({
      id: l.id,
      color: l.color,
      dashed: l.dashed,
      dimmed: l.dimmed,
      geo: l.points.length >= 2 ? resolveLegGeometry(l.points[0], l.points[l.points.length - 1], !!l.dashed, l.lane ?? 0) : { points: l.points, connectors: [], stations: [] },
    })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lines, walkRev],
  );

  const icons = useMemo(() => new Map(pins.map((p) => [p.id, icon(p)])), [pins]);
  useEffect(() => { setGoogleFallback(false); }, [googleKey]);

  if (googleKey && !googleFallback) {
    return <GoogleMapView pins={pins} resolved={resolved} onPick={onPick} onPin={onPin} fitKey={fitKey} googleKey={googleKey} onFallback={() => setGoogleFallback(true)} />;
  }

  if (!vectorFailed) {
    return <VectorMapView pins={pins} resolved={resolved} scrub={scrub} onPick={onPick} onPin={onPin} onHover={onHover} fitKey={fitKey} spotlight={spotlight} onFallback={() => setVectorFailed(true)} />;
  }

  return (
    <MapContainer center={[35.68, 139.76]} zoom={12} style={{ height: '100%', width: '100%' }} zoomControl={false} attributionControl>
      <TileLayer
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        maxZoom={18}
      />
      {resolved.filter((l) => !l.dimmed).map((l) => (
        <Polyline key={`${l.id}-halo`} positions={l.geo.points.map((p) => [p.lat, p.lng])} pathOptions={{ color: '#FFFFFF', weight: l.dashed ? 5 : 6.5, opacity: 0.9, dashArray: l.dashed ? '2 8' : undefined, lineCap: 'round' }} interactive={false} />
      ))}
      {resolved.map((l) => (
        <Polyline key={l.id} positions={l.geo.points.map((p) => [p.lat, p.lng])} pathOptions={{ color: l.color, weight: l.dimmed ? 2.5 : (l.dashed ? 3 : 4), opacity: l.dimmed ? 0.16 : 0.92, dashArray: l.dashed ? '2 8' : undefined, lineCap: 'round' }} interactive={false} />
      ))}
      {resolved.flatMap((l) => l.geo.connectors.map((c, idx) => (
        <Polyline key={`${l.id}-conn-${idx}`} positions={c.map((p) => [p.lat, p.lng])} pathOptions={{ color: l.color, weight: 2.5, opacity: l.dimmed ? 0.16 : 0.78, dashArray: '2 6', lineCap: 'round' }} interactive={false} />
      )))}
      {resolved.flatMap((l) => l.geo.stations.slice(1, -1).map((st) => (
        <CircleMarker key={`${l.id}-st-${st.id}`} center={[st.lat, st.lng]} radius={3.5} pathOptions={{ color: l.color, weight: 2, fillColor: '#FFFFFF', fillOpacity: 1, opacity: l.dimmed ? 0.2 : 1 }} interactive={false} />
      )))}
      {pins.map((p) => (
        <Marker key={p.id} position={[p.pos.lat, p.pos.lng]} icon={icons.get(p.id)!} zIndexOffset={p.hot ? 900 : p.dimmed ? -100 : 0} interactive={!onPick}
          eventHandlers={onPick ? undefined : {
            click: () => onPin?.(p.id),
            mouseover: () => onHover?.(p.id),
            mouseout: () => onHover?.(null),
          }}>
          <Tooltip direction="right" offset={[12, 0]} opacity={0.95}>{p.label}</Tooltip>
        </Marker>
      ))}
      {scrub && (
        <Marker position={[scrub.pos.lat, scrub.pos.lng]} icon={scrubIcon(scrub.color)} zIndexOffset={1000} interactive={false}>
          <Tooltip direction="top" offset={[0, -10]} permanent>{scrub.label}</Tooltip>
        </Marker>
      )}
      <Fit pins={pins} fitKey={fitKey} />
      <Picker onPick={onPick} />
    </MapContainer>
  );
}
