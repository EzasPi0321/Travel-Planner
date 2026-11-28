import type { StyleSpecification } from 'maplibre-gl';

/** Custom "Shinkansen Telemetry" vector map style using free OpenFreeMap OpenMapTiles. */
export const TELEMETRY_STYLE: StyleSpecification = {
  version: 8,
  name: 'Shinkansen Telemetry',
  sources: {
    openmaptiles: {
      type: 'vector',
      url: 'https://tiles.openfreemap.org/planet',
    },
  },
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  layers: [
    { id: 'bg', type: 'background', paint: { 'background-color': '#F3F4F6' } },
    { id: 'park', type: 'fill', source: 'openmaptiles', 'source-layer': 'park', paint: { 'fill-color': '#E5EFE8', 'fill-opacity': 0.85 } },
    { id: 'landuse-green', type: 'fill', source: 'openmaptiles', 'source-layer': 'landuse', filter: ['in', ['get', 'class'], ['literal', ['park', 'cemetery', 'wood', 'grass']]], paint: { 'fill-color': '#E5EFE8', 'fill-opacity': 0.7 } },
    { id: 'water', type: 'fill', source: 'openmaptiles', 'source-layer': 'water', paint: { 'fill-color': '#DCE6F2' } },
    { id: 'waterway', type: 'line', source: 'openmaptiles', 'source-layer': 'waterway', paint: { 'line-color': '#D2DFEE', 'line-width': 1.2 } },
    { id: 'building', type: 'fill', source: 'openmaptiles', 'source-layer': 'building', minzoom: 13.5, paint: { 'fill-color': '#EAECEF', 'fill-outline-color': '#E2E5EA' } },
    {
      id: 'road-minor',
      type: 'line',
      source: 'openmaptiles',
      'source-layer': 'transportation',
      filter: ['in', ['get', 'class'], ['literal', ['minor', 'service', 'path']]],
      paint: { 'line-color': '#FFFFFF', 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 0.5, 15, 2.2], 'line-opacity': 0.85 },
    },
    {
      id: 'road-major-case',
      type: 'line',
      source: 'openmaptiles',
      'source-layer': 'transportation',
      filter: ['in', ['get', 'class'], ['literal', ['primary', 'secondary', 'tertiary', 'trunk', 'motorway']]],
      paint: { 'line-color': '#DDE2EA', 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 1.5, 14, 5.5] },
    },
    {
      id: 'road-major',
      type: 'line',
      source: 'openmaptiles',
      'source-layer': 'transportation',
      filter: ['in', ['get', 'class'], ['literal', ['primary', 'secondary', 'tertiary', 'trunk', 'motorway']]],
      paint: { 'line-color': '#FFFFFF', 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 0.8, 14, 3.8] },
    },
    {
      id: 'rail-base',
      type: 'line',
      source: 'openmaptiles',
      'source-layer': 'transportation',
      filter: ['in', ['get', 'class'], ['literal', ['rail', 'transit']]],
      paint: { 'line-color': '#94A3B8', 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 1.0, 14, 2.2], 'line-opacity': 0.72 },
    },
    {
      id: 'rail-ties',
      type: 'line',
      source: 'openmaptiles',
      'source-layer': 'transportation',
      filter: ['in', ['get', 'class'], ['literal', ['rail', 'transit']]],
      paint: { 'line-color': '#F3F4F6', 'line-width': 1.2, 'line-dasharray': [2, 3], 'line-opacity': 0.8 },
    },
    {
      id: 'place-label',
      type: 'symbol',
      source: 'openmaptiles',
      'source-layer': 'place',
      filter: ['in', ['get', 'class'], ['literal', ['city', 'town', 'suburb', 'quarter', 'neighbourhood']]],
      layout: {
        'text-field': ['coalesce', ['get', 'name:en'], ['get', 'name']],
        'text-font': ['Noto Sans Regular'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 9, 11, 13, 13],
      },
      paint: { 'text-color': '#4B5563', 'text-halo-color': '#F3F4F6', 'text-halo-width': 1.5 },
    },
  ],
};
