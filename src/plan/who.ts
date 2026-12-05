import type { Booking } from '../types';

/** Who is on a flight, as a line to show: "Everyone", or the names of the people on it; nothing when nobody was picked out. Null outside a group of
 *  two or more, where there is nobody to tell apart. `names` maps each group member's id to their name. */
export function whoOnFlight(b: Pick<Booking, 'who'>, names: Record<string, string>): string | null {
  const ids = Object.keys(names);
  if (ids.length < 2) return null;
  // a flight saved before people were picked out claims nobody: "Everyone" would put each new friend on it
  if (!b.who) return null;
  if (ids.every((id) => b.who!.includes(id))) return 'Everyone';
  const on = ids.filter((id) => b.who!.includes(id)).map((id) => names[id]);
  return on.length ? on.join(', ') : null;
}
