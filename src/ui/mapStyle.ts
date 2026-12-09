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
    { id: 'bg', type: 'background', paint: { 'background-color': '#F2EFE8' } },
    { id: 'park', type: 'fill', source: 'openmaptiles', 'source-layer': 'park', paint: { 'fill-color': '#DCE6D5', 'fill-opacity': 0.9 } },
    { id: 'landuse-green', type: 'fill', source: 'openmaptiles', 'source-layer': 'landuse', filter: ['in', ['get', 'class'], ['literal', ['park', 'cemetery', 'wood', 'grass']]], paint: { 'fill-color': '#DCE6D5', 'fill-opacity': 0.78 } },
    { id: 'water', type: 'fill', source: 'openmaptiles', 'source-layer': 'water', paint: { 'fill-color': '#C9DCEB' } },
    { id: 'waterway', type: 'line', source: 'openmaptiles', 'source-layer': 'waterway', paint: { 'line-color': '#B3CCE0', 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1, 14, 2.5] } },
    { id: 'building', type: 'fill', source: 'openmaptiles', 'source-layer': 'building', minzoom: 13.5, paint: { 'fill-color': '#E8E3D8', 'fill-outline-color': '#DDD7CA' } },
    {
      id: 'road-minor',
      type: 'line',
      source: 'openmaptiles',
      'source-layer': 'transportation',
      filter: ['in', ['get', 'class'], ['literal', ['minor', 'service', 'path']]],
      paint: { 'line-color': '#FDFBF7', 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 0.5, 15, 2.0], 'line-opacity': 0.88 },
    },
    {
      id: 'road-major-case',
      type: 'line',
      source: 'openmaptiles',
      'source-layer': 'transportation',
      filter: ['in', ['get', 'class'], ['literal', ['primary', 'secondary', 'tertiary', 'trunk', 'motorway']]],
      paint: { 'line-color': '#DAD4C7', 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 1.4, 14, 5.2] },
    },
    {
      id: 'road-major',
      type: 'line',
      source: 'openmaptiles',
      'source-layer': 'transportation',
      filter: ['in', ['get', 'class'], ['literal', ['primary', 'secondary', 'tertiary', 'trunk', 'motorway']]],
      paint: { 'line-color': '#FDFBF7', 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 0.8, 14, 3.6] },
    },
    {
      id: 'rail-base',
      type: 'line',
      source: 'openmaptiles',
      'source-layer': 'transportation',
      filter: ['in', ['get', 'class'], ['literal', ['rail', 'transit']]],
      paint: { 'line-color': '#736E65', 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 1.1, 14, 2.4], 'line-opacity': 0.52 },
    },
    {
      id: 'rail-ties',
      type: 'line',
      source: 'openmaptiles',
      'source-layer': 'transportation',
      filter: ['in', ['get', 'class'], ['literal', ['rail', 'transit']]],
      paint: { 'line-color': '#F2EFE8', 'line-width': 1.2, 'line-dasharray': [2, 3], 'line-opacity': 0.75 },
    },
    {
      id: 'place-label',
      type: 'symbol',
      source: 'openmaptiles',
      'source-layer': 'place',
      filter: ['in', ['get', 'class'], ['literal', ['city', 'town', 'suburb']]],
      minzoom: 11.5,
      layout: {
        'text-field': ['coalesce', ['get', 'name:en'], ['get', 'name']],
        'text-font': ['Noto Sans Regular'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 11, 10, 14, 12],
        'text-padding': 16,
        'text-optional': true,
        'text-allow-overlap': false,
      },
      paint: { 'text-color': '#555963', 'text-opacity': 0.82, 'text-halo-color': '#F5F2EC', 'text-halo-width': 2.2 },
    },
  ],
};
