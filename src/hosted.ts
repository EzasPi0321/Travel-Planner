/** Ports the dev and preview servers use. Anywhere else, the app is served by a trip server for a group. */
const DEV_PORTS = ['5173', '4173', '4179'];

/** True when this copy is served by a trip server (npm run friends or anywhere), not the dev server. A new browser there
 *  starts with an empty trip, never the Tokyo sample: friends and the host would take the sample for the group's trip. */
export const servedByTripServer = (loc: Pick<Location, 'port'> = window.location) => !DEV_PORTS.includes(loc.port);
