// On an iPhone, a Google Maps web link handed to the Google Maps app ("Open in app?" in Safari or Brave) arrived with
// no destination. The app's own link (comgooglemaps://) carries the destination and stops itself, so on iOS every
// Google Maps link opens through it, and falls back to the web link when the app is not installed.

/** iPhone, iPad, or an iPad that says it is a Mac. */
export const isIOS = (nav: Pick<Navigator, 'userAgent' | 'platform' | 'maxTouchPoints'> = navigator) =>
  /iPad|iPhone|iPod/.test(nav.userAgent) || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1);

const MODES = new Set(['driving', 'transit', 'walking', 'bicycling']);

/** The Google Maps app link for a Google Maps web link, or null for a link it cannot carry. */
export function googleMapsAppUrl(web: string): string | null {
  let u: URL;
  try { u = new URL(web); } catch { return null; }
  if (!/(^|\.)google\.[a-z.]+$/.test(u.hostname) || !u.pathname.startsWith('/maps')) return null;
  const q = u.searchParams;
  if (u.pathname.startsWith('/maps/dir') && q.get('api') === '1' && q.get('destination')) {
    // stops in between, then the destination, as Google's "A+to:B" list; no origin means "from where I am"
    const to = [...(q.get('waypoints')?.split('|').filter(Boolean) ?? []), q.get('destination')!];
    const out = new URLSearchParams();
    if (q.get('origin')) out.set('saddr', q.get('origin')!);
    const mode = q.get('travelmode') ?? 'transit';
    out.set('directionsmode', MODES.has(mode) ? mode : 'transit');
    return `comgooglemaps://?${out.toString()}&daddr=${to.map(encodeURIComponent).join('+to:')}`;
  }
  // a search around a point: /maps/search/Ramen/@35.71,139.79,17z
  const m = /^\/maps\/search\/([^/]+)\/@(-?[\d.]+),(-?[\d.]+),(\d+(?:\.\d+)?)z/.exec(u.pathname);
  if (m) return `comgooglemaps://?q=${m[1]}&center=${m[2]},${m[3]}&zoom=${Math.round(+m[4])}`;
  return null;
}

/** Apple Maps directions, for the iPhone's own Maps app. */
export const appleMapsUrl = (to: { lat: number; lng: number }, from?: { lat: number; lng: number }, mode: 'transit' | 'walking' = 'transit') =>
  `https://maps.apple.com/?${from ? `saddr=${from.lat},${from.lng}&` : ''}daddr=${to.lat},${to.lng}&dirflg=${mode === 'walking' ? 'w' : 'r'}`;

/** Once, at start: on iOS, a tap on any Google Maps link opens the app with the route in it. If the page is still
 *  showing a moment later (no app), the web link opens instead. Anywhere else links work as they are. */
export function installMapsLinks() {
  if (typeof document === 'undefined' || !isIOS()) return;
  document.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
    const app = a && googleMapsAppUrl(a.href);
    if (!a || !app) return;
    e.preventDefault();
    const web = a.href;
    const fallback = window.setTimeout(() => { if (!document.hidden) window.location.assign(web); }, 1500);
    const left = () => { if (document.hidden) window.clearTimeout(fallback); };
    document.addEventListener('visibilitychange', left, { once: true });
    window.location.assign(app);
  });
}
