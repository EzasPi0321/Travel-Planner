// The plain-tiles map for a phone without WebGL. Its own file, so Leaflet is downloaded only on such a phone.
import { useEffect, useMemo } from 'react';
import { MapContainer, TileLayer, Marker, Polyline, CircleMarker, Tooltip, useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { LatLng } from '../types';
import { chipsBottom } from './mapRoom';
import type { Pin } from './MapView';
import type { resolveLegGeometry } from '../plan/routeGeo';

const icon = (p: Pin) => L.divIcon({
  className: '',
  html: `<div class="pin ${p.kind === 'base' || p.kind === 'me' ? p.kind : ''} ${p.hot ? 'hot' : ''} ${p.dimmed ? 'dim' : ''}" style="background:${p.color}">${p.text}</div>`,
  iconSize: [26, 26], iconAnchor: [13, 13],
});

function Fit({ pins, fitKey }: { pins: Pin[]; fitKey: string }) {
  const map = useMap();
  useEffect(() => {
    const active = pins.filter((p) => p.kind !== 'air' && p.kind !== 'me' && !p.dimmed);
    const pts = (active.length ? active : pins.filter((p) => p.kind !== 'air')).map((p) => [p.pos.lat, p.pos.lng] as [number, number]);
    const portraitMobile = typeof window !== 'undefined' && window.innerWidth <= 820 && window.innerHeight > window.innerWidth;
    if (pts.length > 1) {
      map.fitBounds(L.latLngBounds(pts), portraitMobile
        ? { paddingTopLeft: [32, chipsBottom(map.getContainer()) + 44], paddingBottomRight: [32, 56], maxZoom: 14 }
        : { padding: [52, 52], maxZoom: 14 });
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

export default function LeafletMap({ pins, resolved, onPick, onPin, onHover, fitKey }: {
  pins: Pin[];
  resolved: { id: string; color: string; dashed?: boolean; flight?: boolean; dimmed?: boolean; geo: ReturnType<typeof resolveLegGeometry> }[];
  onPick?: (p: LatLng) => void;
  onPin?: (id: string) => void;
  onHover?: (id: string | null) => void;
  fitKey: string;
}) {
  const icons = useMemo(() => new Map(pins.map((p) => [p.id, icon(p)])), [pins]);
  return (
    <MapContainer center={[35.68, 139.76]} zoom={12} style={{ height: '100%', width: '100%' }} zoomControl={false} attributionControl>
      <TileLayer
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        maxZoom={18}
      />
      {resolved.filter((l) => !l.dimmed && !l.flight).map((l) => (
        <Polyline key={`${l.id}-halo`} positions={l.geo.points.map((p) => [p.lat, p.lng])} pathOptions={{ color: '#FFFFFF', weight: l.dashed ? 5 : 6.5, opacity: 0.9, dashArray: l.dashed ? '2 8' : undefined, lineCap: 'round' }} interactive={false} />
      ))}
      {resolved.map((l) => (
        <Polyline key={l.id} positions={l.geo.points.map((p) => [p.lat, p.lng])} pathOptions={{ color: l.flight ? '#5B6270' : l.color, weight: l.flight ? 2 : l.dimmed ? 2.5 : (l.dashed ? 3 : 4), opacity: l.dimmed ? 0.16 : 0.92, dashArray: l.flight ? '10 6' : l.dashed ? '2 8' : undefined, lineCap: 'round' }} interactive={false} />
      ))}
      {resolved.flatMap((l) => l.geo.connectors.map((c, idx) => (
        <Polyline key={`${l.id}-conn-${idx}`} positions={c.map((p) => [p.lat, p.lng])} pathOptions={{ color: l.color, weight: 2.5, opacity: l.dimmed ? 0.16 : 0.78, dashArray: '2 6', lineCap: 'round' }} interactive={false} />
      )))}
      {resolved.flatMap((l) => l.geo.stations.slice(1, -1).map((st) => (
        <CircleMarker key={`${l.id}-st-${st.id}`} center={[st.lat, st.lng]} radius={3.5} pathOptions={{ color: l.color, weight: 2, fillColor: '#FFFFFF', fillOpacity: 1, opacity: l.dimmed ? 0.2 : 1 }} interactive={false} />
      )))}
      {pins.map((p) => (
        <Marker key={p.id} position={[p.pos.lat, p.pos.lng]} icon={icons.get(p.id)!} zIndexOffset={p.hot ? 900 : p.dimmed ? -100 : 0} interactive={!onPick} keyboard={false} alt=""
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
