import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
// Astryx: reset, then component styles, then the theme (imported by ./astryx-themes). Order matters.
import '@astryxdesign/core/reset.css';
import '@astryxdesign/core/astryx.css';
import { Theme } from '@astryxdesign/core/theme';
import { themes, defaultThemeSlug } from './astryx-themes';
// the app's own styles come last so they win where they set the same thing
import 'leaflet/dist/leaflet.css';
import './styles.css';
import { App } from './App';

// offline support in the built app only (the dev server must always serve fresh code)
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('./sw.js').catch(() => { /* offline support is a bonus */ }); });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Theme theme={themes[defaultThemeSlug]}>
      <App />
    </Theme>
  </StrictMode>,
);
