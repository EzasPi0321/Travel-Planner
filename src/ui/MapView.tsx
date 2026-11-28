import { useEffect, useMemo, useRef, useState } from 'react';
import { MapContainer, TileLayer, Marker, Polyline, Tooltip, useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import type { LatLng } from '../types';

export interface Pin { id: string; pos: LatLng; color: string; text: string; label: string; kind?: 'base' | 'wish' | 'stop' | 'air'; dimmed?: boolean; hot?: boolean }
export interface Line { id: string; points: LatLng[]; color: string; dashed?: boolean; dimmed?: boolean }

interface Props { pins: Pin[]; lines: Line[]; onPick?: (p: LatLng) => void; onPin?: (id: string) => void; onHover?: (id: string | null) => void; fitKey: string; googleKey?: string }

const icon = (p: Pin) => L.divIcon({
  className: '',
  html: `<div class="pin ${p.kind === 'base' ? 'base' : ''} ${p.hot ? 'hot' : ''} ${p.dimmed ? 'dim' : ''}" style="background:${p.color}">${p.text}</div>`,
  iconSize: [26, 26], iconAnchor: [13, 13],
});

/** Smooth quadratic Bezier arc between two points so outbound and return routes separate cleanly. */
function arcPoints(a: LatLng, b: LatLng, curve = 0.14): [number, number][] {
  const dx = b.lng - a.lng;
  const dy = b.lat - a.lat;
  const dist = Math.hypot(dx, dy);
  if (dist < 0.002) return [[a.lat, a.lng], [b.lat, b.lng]];
  const mx = (a.lng + b.lng) / 2;
  const my = (a.lat + b.lat) / 2;
  const cx = mx - dy * curve;
  const cy = my + dx * curve;
  const pts: [number, number][] = [];
  const steps = 14;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    pts.push([u * u * a.lat + 2 * u * t * cy + t * t * b.lat, u * u * a.lng + 2 * u * t * cx + t * t * b.lng]);
  }
  return pts;
}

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
    // fit only when the set of places or focused day changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey]);
  useEffect(() => { const t = setTimeout(() => map.invalidateSize(), 200); return () => clearTimeout(t); }, [map]);
  return null;
}

function Picker({ onPick }: { onPick?: (p: LatLng) => void }) {
  useMapEvents({ click: (e) => onPick?.({ lat: +e.latlng.lat.toFixed(5), lng: +e.latlng.lng.toFixed(5) }) });
  return null;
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

function GoogleMapView({ pins, lines, onPick, onPin, fitKey, googleKey, onFallback }: Props & { googleKey: string; onFallback: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const mapRef = useRef<InstanceType<GoogleMapsNS['maps']['Map']> | null>(null);
  const gmRef = useRef<GoogleMapsNS | null>(null);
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
        gmRef.current = gm;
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

        for (const l of lines) {
          const poly = new gm.maps.Polyline({
            path: l.points,
            strokeColor: l.color,
            strokeOpacity: l.dashed ? 0 : 0.85,
            strokeWeight: l.dashed ? 3 : 4,
            icons: l.dashed
              ? [{ icon: { path: gm.maps.SymbolPath.CIRCLE, fillOpacity: 0.9, fillColor: l.color, strokeWeight: 0, scale: 2.2 }, offset: '0', repeat: '10px' }]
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
              fillOpacity: 1,
              strokeColor: '#ffffff',
              strokeWeight: 2,
              scale: p.kind === 'base' ? 12 : 11,
            },
          });
          marker.addListener('click', () => { if (!pickRef.current) pinRef.current?.(p.id); });
          marker.setMap(map);
          overlaysRef.current.push(marker);
        }

        if (lastFitRef.current !== fitKey) {
          lastFitRef.current = fitKey;
          const pts = pins.filter((p) => p.kind !== 'air');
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
  }, [googleKey, pins, lines, fitKey, onFallback]);

  return <div ref={ref} style={{ width: '100%', height: '100%' }} />;
}

export function MapView({ pins, lines, onPick, onPin, onHover, fitKey, googleKey }: Props) {
  const icons = useMemo(() => new Map(pins.map((p) => [p.id, icon(p)])), [pins]);
  const [fallback, setFallback] = useState(false);

  useEffect(() => { setFallback(false); }, [googleKey]);

  if (googleKey && !fallback) {
    return <GoogleMapView pins={pins} lines={lines} onPick={onPick} onPin={onPin} fitKey={fitKey} googleKey={googleKey} onFallback={() => setFallback(true)} />;
  }

  return (
    <MapContainer center={[35.68, 139.76]} zoom={12} style={{ height: '100%', width: '100%' }} zoomControl={false} attributionControl>
      <TileLayer
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        maxZoom={18}
      />
      {lines.filter((l) => !l.dimmed).map((l) => (
        <Polyline key={`${l.id}-halo`} positions={l.points.length === 2 ? arcPoints(l.points[0], l.points[1]) : l.points.map((p) => [p.lat, p.lng])} pathOptions={{ color: '#FFFFFF', weight: l.dashed ? 5 : 6.5, opacity: 0.9, dashArray: l.dashed ? '2 8' : undefined, lineCap: 'round' }} interactive={false} />
      ))}
      {lines.map((l) => (
        <Polyline key={l.id} positions={l.points.length === 2 ? arcPoints(l.points[0], l.points[1]) : l.points.map((p) => [p.lat, p.lng])} pathOptions={{ color: l.color, weight: l.dimmed ? 2.5 : (l.dashed ? 3 : 4), opacity: l.dimmed ? 0.16 : 0.92, dashArray: l.dashed ? '2 8' : undefined, lineCap: 'round' }} interactive={false} />
      ))}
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
      <Fit pins={pins} fitKey={fitKey} />
      <Picker onPick={onPick} />
    </MapContainer>
  );
}
