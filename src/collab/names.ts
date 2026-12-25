// Someone who joins twice becomes two people, and every cost then splits one way too many. "Kat" and "Kate" were the
// same friend: catch a name that is nearly one already in the trip, not only the exact same one.
const words = (s: string) => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** 'same' for one name typed twice; 'close' when a first name starts the other (Kat / Kate / Kate K) */
export function nameMatch(a: string, b: string): 'same' | 'close' | null {
  const x = words(a), y = words(b);
  if (!x.length || !y.length) return null;
  if (x.join(' ') === y.join(' ')) return 'same';
  // two full names with different surnames are two people
  if (x.length > 1 && y.length > 1 && x[0] === y[0]) return null;
  const [s, l] = x[0].length <= y[0].length ? [x[0], y[0]] : [y[0], x[0]];
  return s.length >= 3 && l.startsWith(s) && l.length - s.length <= 3 ? 'close' : null;
}
