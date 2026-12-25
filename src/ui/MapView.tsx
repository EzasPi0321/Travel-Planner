import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
const LeafletMap = lazy(() => import('./LeafletMap'));
import * as maplibregl from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';

maplibregl.setWorkerUrl(maplibreWorkerUrl);
import type { LatLng } from '../types';
import { fetchWalkGeometry, flightGeometry, resolveLegGeometry } from '../plan/routeGeo';
import { TELEMETRY_STYLE } from './mapStyle';
import { INDEX_WAIT_MS, TILES_WAIT_MS, mapTrouble, onBack, retrier, retryDelay } from './mapRecovery';
import { covers, watchTiles } from './googleTiles';
import { chipsBottom } from './mapRoom';

export interface Pin { id: string; pos: LatLng; color: string; text: string; label: string; kind?: 'base' | 'wish' | 'stop' | 'air' | 'me'; dimmed?: boolean; hot?: boolean }
/** A pin on the map, kept between renders and updated in place. */
interface PinEl { marker: maplibregl.Marker; wrap: HTMLDivElement; el: HTMLDivElement; callout: HTMLDivElement | null; pin: Pin; sig: string }
export interface Line { id: string; points: LatLng[]; color: string; dashed?: boolean; /** drawn as a flight: long dashes in grey */ flight?: boolean; dimmed?: boolean; lane?: number }

interface Props {
  pins: Pin[];
  lines: Line[];
  onPick?: (p: LatLng) => void;
  onPin?: (id: string) => void;
  /** Directions, from the button on a pin's label */
  onDir?: (id: string) => void;
  /** a tap on the map itself, away from every pin */
  onBlank?: () => void;
  onHover?: (id: string | null) => void;
  fitKey: string;
  googleKey?: string;
  /** A pin to bring into view once, such as a place a friend just added. */
  spotlight?: string | null;
}

const MAP_SPOT_MS = 400;
/** Flights are grey on every map: they belong to no city. */
const FLIGHT_COLOR = '#5B6270';
/** What a screen reader says for the map: its pins repeat the plan list, so they are not read one by one. */
export const MAP_LABEL = 'Map of the trip. Every stop is in the plan list.';
const MAP_FIT_MS = 360;
/** The map's worker has this long to answer before the map is built again with a new one. */
const WORKER_WAIT_MS = 10_000;
const isOnline = () => typeof navigator === 'undefined' || navigator.onLine !== false;
const prefersReducedMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

function hasWebGL(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

// ---- MapLibre GL custom vector cartography ----
function VectorMapView({
  pins, resolved, onPick, onPin, onDir, onBlank, onHover, fitKey, spotlight, onFallback, onWorkerLost, workerWaitMs,
}: {
  onDir?: (id: string) => void;
  onBlank?: () => void;
  pins: Pin[];
  resolved: { id: string; color: string; dashed?: boolean; flight?: boolean; dimmed?: boolean; geo: ReturnType<typeof resolveLegGeometry> }[];
  onPick?: (p: LatLng) => void;
  onPin?: (id: string) => void;
  onHover?: (id: string | null) => void;
  fitKey: string;
  spotlight?: string | null;
  onFallback: () => void;
  /** The map's worker did not load or never answered: only a new map gets a new worker. */
  onWorkerLost: () => void;
  workerWaitMs: number;
}) {
  const lastSpotRef = useRef<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<maplibregl.Marker[]>([]);
  const pinEls = useRef(new Map<string, PinEl>());
  const pickRef = useRef(onPick);
  const pinRef = useRef(onPin);
  const hoverRef = useRef(onHover);
  const fallbackRef = useRef(onFallback);
  pickRef.current = onPick;
  pinRef.current = onPin;
  hoverRef.current = onHover;
  fallbackRef.current = onFallback;
  const dirRef = useRef(onDir);
  dirRef.current = onDir;
  const blankRef = useRef(onBlank);
  blankRef.current = onBlank;
  const lostRef = useRef(onWorkerLost);
  lostRef.current = onWorkerLost;
  const lastFitRef = useRef('');
  const [ready, setReady] = useState(false);
  const [trouble, setTrouble] = useState<'offline' | 'retrying' | null>(null);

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
        // an iPhone screen is 3x: drawn at 2x the map looks the same at arm's length and has less than half the
        // pixels to fill, so panning stays smooth and the battery lasts on a long day out
        pixelRatio: Math.min(2, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1),
      });
    } catch {
      fallbackRef.current();
      return;
    }
    mapRef.current = map;
    map.getCanvas().setAttribute('aria-label', MAP_LABEL);

    // the background map: its index first, then its tiles. Whatever is lost is asked for again.
    const base = retrier(() => {
      const src = map.getSource('openmaptiles') as maplibregl.VectorTileSource | undefined;
      if (src?.url) src.setUrl(src.url);
    }, isOnline);
    base.waiting(INDEX_WAIT_MS);
    const offBack = onBack(base.nudge);
    let workerTimer: ReturnType<typeof setTimeout> | undefined;

    map.on('error', (e: maplibregl.ErrorEvent) => {
      const kind = mapTrouble(String(e.error?.message ?? ''), isOnline());
      if (kind === 'webgl') fallbackRef.current();
      else if (kind === 'worker') { clearTimeout(workerTimer); lostRef.current(); }
      else if (kind === 'network') { setTrouble(isOnline() ? 'retrying' : 'offline'); base.failed(); }
    });
    map.on('sourcedata', (e) => {
      // the worker answers for the routes without any signal, so this tells a dead worker from a slow connection
      if (e.sourceId === 'routes') { clearTimeout(workerTimer); return; }
      if (e.sourceId !== 'openmaptiles') return;
      if (e.tile?.state === 'loaded') { base.arrived(); setTrouble(null); }
      else if (e.sourceDataType === 'metadata') base.waiting(TILES_WAIT_MS);
    });

    // as soon as the style is in, not after the first tiles: the routes show even when the background is slow
    map.on('style.load', () => {
      if (map.getSource('routes')) return; // a style rebuilt after the phone took the graphics away keeps them
      workerTimer = setTimeout(() => lostRef.current(), workerWaitMs);
      map.addSource('routes', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      map.addSource('stations', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });

      map.addLayer({
        id: 'routes-halo',
        type: 'line',
        source: 'routes',
        filter: ['all', ['==', ['get', 'dimmed'], false], ['==', ['get', 'flight'], false]],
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
        filter: ['all', ['==', ['get', 'dashed'], false], ['==', ['get', 'flight'], false]],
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
        id: 'routes-flight',
        type: 'line',
        source: 'routes',
        filter: ['==', ['get', 'flight'], true],
        layout: { 'line-cap': 'butt', 'line-join': 'round' },
        paint: {
          'line-color': FLIGHT_COLOR,
          'line-width': 2,
          'line-dasharray': [5, 3],
          'line-opacity': ['case', ['get', 'dimmed'], 0.12, 0.8],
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
      } else blankRef.current?.();
    });

    const ro = new ResizeObserver(() => map.resize());
    ro.observe(containerRef.current);

    return () => {
      base.stop(); offBack(); clearTimeout(workerTimer);
      ro.disconnect();
      markersRef.current.forEach((m) => m.remove()); pinEls.current.clear();
      map.remove();
      mapRef.current = null;
      setReady(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Routes and transfer stations: only when the lines change, not on every pin highlight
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
            properties: { color: r.color, dashed: !!r.dashed, flight: !!r.flight, dimmed: !!r.dimmed },
            geometry: { type: 'LineString', coordinates: r.geo.points.map((p) => [p.lng, p.lat]) },
          });
        }
        for (const c of r.geo.connectors) {
          routeFeatures.push({
            type: 'Feature',
            properties: { color: r.color, dashed: true, flight: false, dimmed: !!r.dimmed },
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

  }, [resolved, ready]);

  // Pins are kept and updated in place: rebuilding all ~130 markers on every change (lighting one pin, a stop's
  // length) took ~180 ms each time. Only pins that appear or go away are added or removed.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const seen = new Map<string, number>();
    const keyOf = (p: Pin) => { const k = `${p.kind ?? ''}:${p.id}`; const n = seen.get(k) ?? 0; seen.set(k, n + 1); return `${k}:${n}`; };
    const old = pinEls.current;
    const next = new Map<string, PinEl>();
    markersRef.current = pins.map((p) => {
      const key = keyOf(p);
      let it = old.get(key);
      if (!it) {
        const wrap = document.createElement('div');
        wrap.className = 'pin-wrap';
        wrap.setAttribute('aria-hidden', 'true'); // 140 bare numbers to a screen reader: every stop is in the plan list
        const el = document.createElement('div');
        wrap.appendChild(el);
        const marker = new maplibregl.Marker({ element: wrap }).setLngLat([p.pos.lng, p.pos.lat]).addTo(map);
        it = { marker, wrap, el, callout: null, pin: p, sig: '' };
        const self = it;
        wrap.addEventListener('click', (ev) => {
          if (pickRef.current) return;
          ev.stopPropagation();
          pinRef.current?.(self.pin.id);
        });
        // a finger has no hover: a tap would leave the name stuck open
        wrap.addEventListener('pointerenter', (ev) => { if (!pickRef.current && ev.pointerType === 'mouse') hoverRef.current?.(self.pin.id); });
        wrap.addEventListener('pointerleave', (ev) => { if (!pickRef.current && ev.pointerType === 'mouse') hoverRef.current?.(null); });
      }
      old.delete(key);
      it.pin = p;
      const sig = `${p.pos.lat},${p.pos.lng}|${p.color}|${p.text}|${p.label}|${p.kind}|${p.hot}|${p.dimmed}|${!!onPick}`;
      if (sig !== it.sig) {
        const { el, wrap } = it;
        el.className = `pin ${p.kind === 'base' || p.kind === 'me' ? p.kind : ''} ${p.hot ? 'hot' : ''} ${p.dimmed ? 'dim' : ''}`;
        el.style.background = p.color;
        el.style.opacity = p.dimmed ? '0.24' : '1';
        el.style.cursor = onPick ? 'crosshair' : 'pointer';
        el.textContent = p.text;
        el.title = p.label;
        if (p.hot && !it.callout) {
          const at = it;
          it.callout = document.createElement('div');
          it.callout.className = 'pin-callout';
          const name = document.createElement('span');
          const go = document.createElement('button');
          go.type = 'button';
          go.tabIndex = -1; // for a tap or a click: with the keyboard, Directions is on the stop in the list
          go.textContent = 'Directions';
          go.addEventListener('click', (ev) => { ev.stopPropagation(); dirRef.current?.(at.pin.id); });
          it.callout.append(name, go);
          wrap.appendChild(it.callout);
        }
        if (!p.hot && it.callout) { it.callout.remove(); it.callout = null; }
        if (it.callout) it.callout.firstElementChild!.textContent = p.label.replace(/^[^·]+·\s*/, '');
        wrap.style.zIndex = p.hot ? '90' : '';
        it.marker.setLngLat([p.pos.lng, p.pos.lat]);
        it.sig = sig;
      }
      next.set(key, it);
      return it.marker;
    });
    old.forEach((it) => it.marker.remove());
    pinEls.current = next;

    // Pins that would sit on top of each other (all days at country zoom) shrink to dots, so the numbers that show can
    // be read and tapped; the hot pin and the current day's pins win, zooming in brings the numbers back.
    const declutter = () => {
      const taken: { x: number; y: number }[] = [];
      const order = pins.map((_, i) => i).sort((a, b) => Number(!!pins[b].hot) - Number(!!pins[a].hot) || Number(!!pins[a].dimmed) - Number(!!pins[b].dimmed));
      for (const i of order) {
        const p = pins[i];
        const el = markersRef.current[i]?.getElement().firstElementChild as HTMLElement | null;
        if (!el) continue;
        const pt = map.project([p.pos.lng, p.pos.lat]);
        const crowded = !p.hot && taken.some((q) => Math.abs(q.x - pt.x) < 22 && Math.abs(q.y - pt.y) < 22);
        el.classList.toggle('crowd', crowded);
        if (!crowded) taken.push({ x: pt.x, y: pt.y });
      }
    };
    declutter();
    map.on('zoomend', declutter);
    // a label near an edge slides back onto the map, and drops under its pin when the day filter is above it
    const keepIn = () => {
      const m = map.getContainer().getBoundingClientRect();
      const chips = chipsBottom(map.getContainer());
      for (const it of pinEls.current.values()) {
        const c = it.callout;
        if (!c) continue;
        c.style.setProperty('--dx', '0px'); c.classList.remove('below');
        const r = c.getBoundingClientRect();
        if (r.left < m.left + 8) c.style.setProperty('--dx', `${m.left + 8 - r.left}px`);
        else if (r.right > m.right - 8) c.style.setProperty('--dx', `${m.right - 8 - r.right}px`);
        c.classList.toggle('below', r.top < m.top + chips + 8);
      }
    };
    const frame = requestAnimationFrame(keepIn);
    map.on('moveend', keepIn);
    return () => { cancelAnimationFrame(frame); map.off('zoomend', declutter); map.off('moveend', keepIn); };
  }, [pins, onPick]);

  // Bring a friend's new place into view, or fit the map when the day shown changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const spot = spotlight && spotlight !== lastSpotRef.current ? pins.find((p) => p.id === spotlight) : undefined;
    lastSpotRef.current = spotlight ?? null;
    if (spot) {
      // a friend's new place: bring it to the middle instead of refitting everything
      lastFitRef.current = fitKey;
      map.easeTo({ center: [spot.pos.lng, spot.pos.lat], zoom: Math.max(map.getZoom(), 12.5), offset: [0, 40], duration: prefersReducedMotion() ? 0 : MAP_SPOT_MS }); // a little low, clear of the toast
    } else if (lastFitRef.current !== fitKey) {
      lastFitRef.current = fitKey;
      const active = pins.filter((p) => p.kind !== 'air' && p.kind !== 'me' && !p.dimmed);
      const pts = active.length ? active : pins.filter((p) => p.kind !== 'air');
      const portraitMobile = window.innerWidth <= 820 && window.innerHeight > window.innerWidth;
      const dur = prefersReducedMotion() ? 0 : MAP_FIT_MS;
      if (pts.length > 1) {
        const bounds = new maplibregl.LngLatBounds();
        pts.forEach((p) => bounds.extend([p.pos.lng, p.pos.lat]));
        // the day's own route lines too: a train leg bends through stations past the pins, and a
        // line running off the edge looked like a stop was missing
        if (active.length) {
          for (const r of resolved) if (!r.dimmed) r.geo.points.forEach((p) => bounds.extend([p.lng, p.lat]));
        }
        map.fitBounds(bounds, {
          padding: portraitMobile
            ? { top: chipsBottom(map.getContainer()) + 16, bottom: 44, left: 28, right: 28 }
            : { top: 72, bottom: 64, left: 72, right: 72 }, // clear of the day chips, and the pins off the edges
          maxZoom: 14,
          duration: dur,
        });
      } else if (pts.length === 1) {
        map.easeTo({ center: [pts[0].pos.lng, pts[0].pos.lat], zoom: 13, duration: dur });
      }
    }
  }, [pins, fitKey, spotlight, resolved]);

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%' }}>
      <div ref={containerRef} style={{ width: '100%', height: '100%' }} />
      <div className="map-attr">{trouble === 'offline' ? 'Offline map · ' : trouble === 'retrying' ? 'Loading map… · ' : ''}© OpenFreeMap · © OpenStreetMap</div>
    </div>
  );
}

// ---- Optional Google Maps JS loader (loaded only when user saves a Google Maps key) ----
type GMap = {
  fitBounds: (b: unknown, pad?: number | Record<string, number>) => void;
  setCenter: (pos: LatLng) => void;
  setZoom: (z: number) => void;
  setMapTypeId: (t: string) => void;
  addListener: (ev: string, fn: (e: { latLng?: { lat: () => number; lng: () => number } }) => void) => { remove: () => void };
};
type GOverlay = { setMap: (m: unknown) => void };
type GoogleMapsNS = {
  maps: {
    Map: new (el: HTMLElement, opts: Record<string, unknown>) => GMap;
    LatLngBounds: new () => { extend: (pos: LatLng) => void };
    Marker: new (opts: Record<string, unknown>) => GOverlay & { addListener: (ev: string, fn: () => void) => void };
    Polyline: new (opts: Record<string, unknown>) => GOverlay;
    SymbolPath: { CIRCLE: unknown };
  };
};

/** Google's own map is busy: shop icons, every station, coloured rail lines, road numbers.
 *  The trip's routes and pins are the point, so the base map is turned down to a quiet grey,
 *  with only water, parks and area names left to find your way. */
const GOOGLE_QUIET_STYLE = [
  { elementType: 'geometry', stylers: [{ color: '#F3F3F1' }] },
  { elementType: 'labels.icon', stylers: [{ visibility: 'off' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#6B7280' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#F7F7F5' }] },
  { featureType: 'poi', stylers: [{ visibility: 'off' }] },
  { featureType: 'poi.park', elementType: 'geometry', stylers: [{ visibility: 'on' }, { color: '#E1ECDA' }] },
  { featureType: 'transit', stylers: [{ visibility: 'off' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#FFFFFF' }] },
  { featureType: 'road', elementType: 'labels', stylers: [{ visibility: 'off' }] },
  { featureType: 'road.highway', elementType: 'geometry', stylers: [{ color: '#E8E6E1' }] },
  { featureType: 'road.local', stylers: [{ visibility: 'simplified' }] },
  { featureType: 'administrative.land_parcel', stylers: [{ visibility: 'off' }] },
  { featureType: 'administrative.neighborhood', elementType: 'labels.text.fill', stylers: [{ color: '#9CA3AF' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#CFE0EC' }] },
  { featureType: 'water', elementType: 'labels.text.fill', stylers: [{ color: '#8AA4B8' }] },
];

let googlePromise: Promise<GoogleMapsNS> | null = null;
let loadedKey = '';
/** Google's script has this long to come; a lost request can otherwise hang for minutes. */
const GOOGLE_SCRIPT_MS = 15_000;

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
    setTimeout(() => reject(new Error('Google Maps took too long')), GOOGLE_SCRIPT_MS);
  });
  // a failed load is not kept, so the next map asks again
  const mine = googlePromise;
  mine.catch(() => { if (googlePromise === mine) googlePromise = null; });
  return googlePromise;
}

function GoogleMapView({ pins, resolved, onPick, onPin, onHover, fitKey, googleKey, onShown, onFallback }: {
  pins: Pin[];
  resolved: { id: string; color: string; dashed?: boolean; flight?: boolean; dimmed?: boolean; geo: ReturnType<typeof resolveLegGeometry> }[];
  onPick?: (p: LatLng) => void;
  onPin?: (id: string) => void;
  onHover?: (id: string | null) => void;
  fitKey: string;
  googleKey: string;
  /** Google's tiles fill the view. */
  onShown: () => void;
  onFallback: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [gm, setGm] = useState<GoogleMapsNS | null>(null);
  const mapRef = useRef<GMap | null>(null);
  const lineOverlays = useRef<GOverlay[]>([]);
  const pinOverlays = useRef<GOverlay[]>([]);
  const pickRef = useRef(onPick);
  const pinRef = useRef(onPin);
  const hoverRef = useRef(onHover);
  const fallbackRef = useRef(onFallback);
  const shownRef = useRef(onShown);
  pickRef.current = onPick;
  pinRef.current = onPin;
  hoverRef.current = onHover;
  fallbackRef.current = onFallback;
  shownRef.current = onShown;
  const lastFitRef = useRef('');

  useEffect(() => {
    let alive = true;
    const tiles = watchTiles({
      // the same view with fresh requests: another kind of map and straight back
      refresh: () => { mapRef.current?.setMapTypeId('terrain'); setTimeout(() => { if (alive) mapRef.current?.setMapTypeId('roadmap'); }, 50); },
      shown: () => shownRef.current(),
      lost: () => fallbackRef.current(),
      isOnline,
      isHidden: () => document.visibilityState === 'hidden',
    });
    const full = () => {
      const boxes = [...(ref.current?.querySelectorAll<HTMLImageElement>('img[src*="/maps/vt"]') ?? [])].filter((i) => i.complete && i.naturalWidth > 1).map((i) => i.getBoundingClientRect());
      // no tiles to see counts as lost, whatever Google says: the app's own map is the safe answer
      return covers(boxes, ref.current!.getBoundingClientRect());
    };
    // a refused key: Google covers the map with its own error box
    (window as unknown as { gm_authFailure?: () => void }).gm_authFailure = () => { if (alive) fallbackRef.current(); };
    loadGoogleMaps(googleKey)
      .then((ns) => {
        if (!alive || !ref.current) return;
        if (!mapRef.current) {
          mapRef.current = new ns.maps.Map(ref.current, {
            center: { lat: 35.68, lng: 139.76 },
            zoom: 12,
            styles: GOOGLE_QUIET_STYLE,
            clickableIcons: false,
            mapTypeControl: false,
            streetViewControl: false,
            fullscreenControl: false,
          });
          mapRef.current.addListener('click', (e) => {
            if (pickRef.current && e.latLng) pickRef.current({ lat: +e.latLng.lat().toFixed(5), lng: +e.latLng.lng().toFixed(5) });
          });
        }
        mapRef.current.addListener('idle', tiles.settled);
        mapRef.current.addListener('tilesloaded', () => { if (alive && ref.current) tiles.loaded(full()); });
        tiles.settled();
        setGm(ns);
      })
      .catch(() => { if (alive) fallbackRef.current(); });
    return () => { alive = false; tiles.stop(); };
  }, [googleKey]);

  // Routes. Only the days in view are drawn: another day's faded lines are noise on Google's map.
  useEffect(() => {
    const map = mapRef.current;
    if (!gm || !map) return;
    lineOverlays.current.forEach((o) => o.setMap(null));
    lineOverlays.current = [];
    const add = (o: GOverlay) => { o.setMap(map); lineOverlays.current.push(o); };
    for (const l of resolved) {
      if (l.dimmed) continue;
      const path = l.geo.points;
      if (l.flight) {
        add(new gm.maps.Polyline({ path, strokeOpacity: 0, icons: [{ icon: { path: 'M 0,-1 0,1', strokeOpacity: 0.8, strokeColor: FLIGHT_COLOR, strokeWeight: 2, scale: 4 }, offset: '0', repeat: '14px' }], clickable: false, zIndex: 1 }));
        continue;
      }
      // a white edge under every route keeps it readable over roads, rivers and other routes
      add(new gm.maps.Polyline({ path, strokeColor: '#FFFFFF', strokeOpacity: l.dashed ? 0.75 : 0.95, strokeWeight: l.dashed ? 6 : 8, clickable: false, zIndex: 1 }));
      add(new gm.maps.Polyline({
        path,
        strokeColor: l.color,
        strokeOpacity: l.dashed ? 0 : 0.95,
        strokeWeight: 4,
        icons: l.dashed ? [{ icon: { path: gm.maps.SymbolPath.CIRCLE, fillOpacity: 1, fillColor: l.color, strokeWeight: 0, scale: 2.2 }, offset: '0', repeat: '9px' }] : undefined,
        clickable: false,
        zIndex: 2,
      }));
      for (const c of l.geo.connectors) {
        add(new gm.maps.Polyline({ path: c, strokeOpacity: 0, icons: [{ icon: { path: gm.maps.SymbolPath.CIRCLE, fillOpacity: 0.85, fillColor: l.color, strokeWeight: 0, scale: 1.6 }, offset: '0', repeat: '8px' }], clickable: false, zIndex: 2 }));
      }
    }
  }, [gm, resolved]);

  // Pins: stops of the days in view on top, everything else small and faded underneath.
  useEffect(() => {
    const map = mapRef.current;
    if (!gm || !map) return;
    pinOverlays.current.forEach((o) => o.setMap(null));
    pinOverlays.current = [];
    for (const p of pins) {
      const fill = p.color.startsWith('var(') ? '#1F2A44' : p.color;
      const faded = !!p.dimmed && !p.hot;
      const marker = new gm.maps.Marker({
        position: p.pos,
        title: p.label,
        clickable: !pickRef.current,
        label: faded || !p.text ? undefined : { text: p.text, color: '#FFFFFF', fontSize: p.hot ? '12px' : '11px', fontWeight: '700' },
        icon: {
          path: gm.maps.SymbolPath.CIRCLE,
          fillColor: fill,
          fillOpacity: faded ? 0.35 : 1,
          strokeColor: '#FFFFFF',
          strokeWeight: faded ? 1.5 : 2.5,
          scale: p.hot ? 14 : faded ? 6 : p.kind === 'base' ? 12 : p.kind === 'wish' ? 9 : 11,
        },
        zIndex: p.hot ? 1000 : faded ? 1 : p.kind === 'base' ? 500 : p.kind === 'wish' ? 50 : 100,
      });
      marker.addListener('click', () => { if (!pickRef.current) pinRef.current?.(p.id); });
      marker.addListener('mouseover', () => hoverRef.current?.(p.id));
      marker.addListener('mouseout', () => hoverRef.current?.(null));
      marker.setMap(map);
      pinOverlays.current.push(marker);
    }
  }, [gm, pins]);

  useEffect(() => {
    const map = mapRef.current;
    if (!gm || !map || lastFitRef.current === fitKey) return;
    lastFitRef.current = fitKey;
    const active = pins.filter((p) => p.kind !== 'air' && !p.dimmed);
    const pts = active.length ? active : pins.filter((p) => p.kind !== 'air');
    if (pts.length > 1) {
      const b = new gm.maps.LatLngBounds();
      pts.forEach((p) => b.extend(p.pos));
      map.fitBounds(b, { top: chipsBottom(ref.current) + 16, bottom: 40, left: 40, right: 40 }); // clear of the day chips
    } else if (pts.length === 1) {
      map.setCenter(pts[0].pos);
      map.setZoom(13);
    }
  }, [gm, pins, fitKey]);

  return <div ref={ref} style={{ width: '100%', height: '100%' }} />;
}

export function MapView({ pins, lines, onPick, onPin, onDir, onBlank, onHover, fitKey, googleKey, spotlight }: Props) {
  const [walkRev, setWalkRev] = useState(0);
  const [vectorFailed, setVectorFailed] = useState(() => !hasWebGL());
  const [googleFallback, setGoogleFallback] = useState(false);
  const [googleShown, setGoogleShown] = useState(false);
  // each number is a fresh map with a fresh worker
  const [build, setBuild] = useState(0);
  const rebuildTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(rebuildTimer.current), []);
  const workerFetched = useRef(0);
  const onWorkerLost = () => {
    clearTimeout(rebuildTimer.current);
    rebuildTimer.current = setTimeout(async () => {
      // a worker lost twice although its file had just been downloaded is one this phone can't run: the plain-tiles
      // map takes over. A file that would not download is only a bad signal, so keep trying.
      if (workerFetched.current >= 2) { setVectorFailed(true); return; }
      if (await fetch(maplibreWorkerUrl).then((r) => r.ok, () => false)) workerFetched.current++;
      setBuild((n) => n + 1);
    }, retryDelay(build));
  };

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
      flight: l.flight,
      dimmed: l.dimmed,
      geo: l.flight && l.points.length >= 2 ? flightGeometry(l.points[0], l.points[l.points.length - 1]) : l.points.length >= 2 ? resolveLegGeometry(l.points[0], l.points[l.points.length - 1], !!l.dashed, l.lane ?? 0) : { points: l.points, connectors: [], stations: [] },
    })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lines, walkRev],
  );

  useEffect(() => { setGoogleFallback(false); setGoogleShown(false); }, [googleKey]);

  const google = !!googleKey && !googleFallback;
  const own = !vectorFailed
    ? <VectorMapView key={build} workerWaitMs={Math.min(60_000, WORKER_WAIT_MS * 2 ** build)} onWorkerLost={onWorkerLost} pins={pins} resolved={resolved} onPick={onPick} onPin={onPin} onDir={onDir} onBlank={onBlank} onHover={onHover} fitKey={fitKey} spotlight={spotlight} onFallback={() => setVectorFailed(true)} />
    // the plain-tiles backup for a phone without WebGL: its own file, loaded only then
    : <Suspense fallback={null}><LeafletMap pins={pins} resolved={resolved} onPick={onPick} onPin={onPin} onHover={onHover} fitKey={fitKey} /></Suspense>;

  // the app's own map stays until Google's tiles are really there, and comes back if Google loses them: never plain grey
  return (
    <>
      {google && googleShown ? null : own}
      {google && (
        <div className="google-map" data-shown={googleShown} aria-hidden={!googleShown}>
          <GoogleMapView pins={pins} resolved={resolved} onPick={onPick} onPin={onPin} onHover={onHover} fitKey={fitKey} googleKey={googleKey} onShown={() => setGoogleShown(true)} onFallback={() => setGoogleFallback(true)} />
        </div>
      )}
    </>
  );
}
