import { useEffect, useMemo } from 'react';
import { MapContainer, TileLayer, Marker, Polyline, Tooltip, useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import type { LatLng } from '../types';

export interface Pin { id: string; pos: LatLng; color: string; text: string; label: string; kind?: 'base' | 'wish' | 'stop' | 'air' }
export interface Line { id: string; points: LatLng[]; color: string; dashed?: boolean }

interface Props { pins: Pin[]; lines: Line[]; onPick?: (p: LatLng) => void; onPin?: (id: string) => void; fitKey: string }

const icon = (p: Pin) => L.divIcon({
  className: '',
  html: `<div class="pin ${p.kind === 'base' ? 'base' : ''}" style="background:${p.color}">${p.text}</div>`,
  iconSize: [26, 26], iconAnchor: [13, 13],
});

function Fit({ pins, fitKey }: { pins: Pin[]; fitKey: string }) {
  const map = useMap();
  useEffect(() => {
    const pts = pins.filter((p) => p.kind !== 'air').map((p) => [p.pos.lat, p.pos.lng] as [number, number]);
    if (pts.length > 1) map.fitBounds(L.latLngBounds(pts), { padding: [36, 36], maxZoom: 14 });
    else if (pts.length === 1) map.setView(pts[0], 13);
    // fit only when the set of places changes, not on every re-render
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey]);
  useEffect(() => { const t = setTimeout(() => map.invalidateSize(), 200); return () => clearTimeout(t); }, [map]);
  return null;
}

function Picker({ onPick }: { onPick?: (p: LatLng) => void }) {
  useMapEvents({ click: (e) => onPick?.({ lat: +e.latlng.lat.toFixed(5), lng: +e.latlng.lng.toFixed(5) }) });
  return null;
}

export function MapView({ pins, lines, onPick, onPin, fitKey }: Props) {
  const icons = useMemo(() => new Map(pins.map((p) => [p.id, icon(p)])), [pins]);
  return (
    <MapContainer center={[35.68, 139.76]} zoom={12} style={{ height: '100%', width: '100%' }} zoomControl={false} attributionControl>
      <TileLayer
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        maxZoom={18}
      />
      {lines.map((l) => (
        <Polyline key={l.id} positions={l.points.map((p) => [p.lat, p.lng])} pathOptions={{ color: l.color, weight: l.dashed ? 3 : 4, opacity: 0.85, dashArray: l.dashed ? '2 8' : undefined, lineCap: 'round' }} />
      ))}
      {pins.map((p) => (
        <Marker key={p.id} position={[p.pos.lat, p.pos.lng]} icon={icons.get(p.id)!} interactive={!onPick} eventHandlers={onPick ? undefined : { click: () => onPin?.(p.id) }}>
          <Tooltip direction="right" offset={[12, 0]} opacity={0.95}>{p.label}</Tooltip>
        </Marker>
      ))}
      <Fit pins={pins} fitKey={fitKey} />
      <Picker onPick={onPick} />
    </MapContainer>
  );
}
