import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/** Parts a phone downloads only for a rare case: Claude's client (needs your own key and a signal anyway) and the
 *  plain-tiles map for a phone without WebGL. Everything else is saved for offline use when the app is installed. */
const ON_DEMAND = /@anthropic-ai[\\/]|[\\/]leaflet[\\/]|react-leaflet|LeafletMap/;

/** Writes this build's file list and version into the offline worker (public/sw.js), so a phone that opens the app
 *  once has every screen and the map with no signal, and a new version replaces the old files instead of piling up. */
function swPrecache(): Plugin {
  return {
    name: 'sw-precache',
    apply: 'build',
    writeBundle(opts, bundle) {
      const sw = join(opts.dir ?? 'dist', 'sw.js');
      if (!existsSync(sw)) return;
      const files = Object.values(bundle)
        .filter((f) => f.fileName !== 'index.html' && !f.fileName.endsWith('.map'))
        .filter((f) => !(f.type === 'chunk' ? Object.keys(f.modules).some((id) => ON_DEMAND.test(id)) : ON_DEMAND.test(f.fileName)))
        .map((f) => `./${f.fileName}`)
        .sort();
      const build = createHash('sha256').update(files.join('\n')).digest('hex').slice(0, 12);
      const src = readFileSync(sw, 'utf8');
      const out = src.replace(/const BUILD = '[^']*';/, `const BUILD = '${build}';`).replace(/const PRECACHE = \[\];/, `const PRECACHE = ${JSON.stringify(files)};`);
      if (out === src) this.error('sw.js no longer has the BUILD and PRECACHE lines swPrecache fills in');
      writeFileSync(sw, out);
    },
  };
}

export default defineConfig({
  plugins: [react(), swPrecache()],
  // the Auto-Plan property tests plan hundreds of random trips and take 6 to 13 seconds each
  test: { environment: 'node', include: ['src/**/*.test.ts', 'server/**/*.test.ts'], testTimeout: 30_000 },
  build: { chunkSizeWarningLimit: 600 },
} as never);
