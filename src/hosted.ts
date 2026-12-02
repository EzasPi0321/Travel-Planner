/** Ports the dev and preview servers use. Anywhere else, the app is served by a trip server for a group. */
const DEV_PORTS = ['5173', '4173', '4179'];

/** True when this copy is served by a trip server (npm run friends or anywhere), not the dev server. A new browser there
 *  starts with an empty trip, never the Tokyo sample: friends and the host would take the sample for the group's trip. */
export const servedByTripServer = (loc: Pick<Location, 'port'> = window.location) => !DEV_PORTS.includes(loc.port);

/** What a group member sees when the trip server can't be reached: why, and that their changes are safe. */
export function offlineText(pending: number, noSignal: boolean): string {
  const why = noSignal ? "You're offline." : "Can't reach the trip server (the host's computer may be off).";
  const kept = pending ? ` ${pending} change${pending === 1 ? '' : 's'} saved on this device, sent when it's back.` : ' Your changes are saved on this device and sent when it\'s back.';
  return why + kept;
}
