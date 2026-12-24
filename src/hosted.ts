/** Ports the dev and preview servers use. Anywhere else, the app is served by a trip server for a group. */
const DEV_PORTS = ['5173', '4173', '4179'];

/** True when this copy is served by a trip server (npm run friends or anywhere), not the dev server. A new browser there
 *  starts with an empty trip, never the Tokyo sample: friends and the host would take the sample for the group's trip. */
export const servedByTripServer = (loc: Pick<Location, 'port'> = window.location) => !DEV_PORTS.includes(loc.port);
/** Opened on the trip server's own computer (localhost): that is the host, not a friend looking for a link. */
export const onHostComputer = (loc: Pick<Location, 'hostname'> = window.location) => /^(localhost|127\.|\[?::1\]?$)/i.test(loc.hostname);

/** A public site, not someone's own computer: nobody using it runs a server, so the words for one never show there. */
export const onHostedSite = (loc: Pick<Location, 'port' | 'hostname'> = window.location) =>
  servedByTripServer(loc) && !onHostComputer(loc) && !/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[?f[cde])|\.local$/i.test(loc.hostname) && loc.hostname.includes('.');

/** What a group member sees when the trip server can't be reached: why, and that their changes are safe. */
export function offlineText(pending: number, noSignal: boolean, hosted = false): string {
  const why = noSignal ? "You're offline." : hosted ? "Can't reach the trip right now." : "Can't reach the trip server (the host's computer may be off).";
  const kept = pending ? ` ${pending} change${pending === 1 ? '' : 's'} saved on this device, sent when it's back.` : ' Your changes are saved on this device and sent when it\'s back.';
  return why + kept;
}
