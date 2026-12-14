import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
// Astryx: reset, then component styles, then the theme (imported by ./astryx-themes). Order matters.
import '@astryxdesign/core/reset.css';
import '@astryxdesign/core/astryx.css';
import { Theme } from '@astryxdesign/core/theme';
import { themes, defaultThemeSlug, themeModes } from './astryx-themes';
// the app's own styles come last so they win where they set the same thing
import './styles.css';
import { App } from './App';
import { installMapsLinks } from './ui/openMaps';
import { installKeyboardInset } from './ui/keyboardInset';

// When the trip server rebuilds the app (npm run friends), an open page still points at the old files, so a part
// loaded later (Claude hotel ideas, a sheet) is missing and fails with "Failed to fetch dynamically imported module".
// Reload once to pick up the new version. The flag stops a reload loop if the file is missing for another reason,
// and is cleared once the page has run for a while, so a later rebuild in the same session reloads again.
const RELOADED = 'travel-planner.reloaded-for-update';
window.addEventListener('vite:preloadError', (e) => {
  // with no signal a reload can't fetch the new files either: the sheet's own error message says so instead
  if (!navigator.onLine) return;
  try { if (sessionStorage.getItem(RELOADED)) return; sessionStorage.setItem(RELOADED, '1'); } catch { return; }
  e.preventDefault();
  window.location.reload();
});
window.setTimeout(() => { try { sessionStorage.removeItem(RELOADED); } catch { /* storage blocked */ } }, 15_000);

// offline support in the built app only (the dev server must always serve fresh code)
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('./sw.js').catch(() => { /* offline support is a bonus */ }); });
}

// on an iPhone, Google Maps links open the app with the route in it
installMapsLinks();
installKeyboardInset();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Theme theme={themes[defaultThemeSlug]} mode={themeModes[defaultThemeSlug] ?? 'system'}>
      <App />
    </Theme>
  </StrictMode>,
);
