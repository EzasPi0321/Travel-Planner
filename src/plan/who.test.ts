import { describe, expect, it } from 'vitest';
import { whoOnFlight } from './who';

const names = { a: 'Daniel', b: 'Sami', c: 'Alex' };

describe('who is on a flight', () => {
  it('says Everyone when nobody is picked out, or all are', () => {
    expect(whoOnFlight({}, names)).toBe('Everyone');
    expect(whoOnFlight({ who: ['c', 'a', 'b'] }, names)).toBe('Everyone');
  });
  it('names the people on it, in group order', () => {
    expect(whoOnFlight({ who: ['b', 'a'] }, names)).toBe('Daniel, Sami');
  });
  it('says nothing outside a group', () => {
    expect(whoOnFlight({ who: ['a'] }, { a: 'Daniel' })).toBeNull();
    expect(whoOnFlight({}, {})).toBeNull();
  });
});
