import { describe, expect, it } from 'vitest';
import { moveTargets } from './moveTargets';

const days = Array.from({ length: 25 }, (_, i) => `2027-03-${String(10 + i).padStart(2, '0')}`.replace('2027-03-32', '2027-04-01'));
const cityOf = (d: string) => (days.indexOf(d) < 7 ? 'Tokyo' : days.indexOf(d) < 12 ? 'Kyoto' : 'Osaka');

describe('moveTargets', () => {
  it('MT1 a short trip lists every day', () => {
    const r = moveTargets(days.slice(0, 5), days[1], cityOf, 'Tokyo');
    expect(r.near).toEqual(days.slice(0, 5));
    expect(r.rest).toEqual([]);
  });

  it('MT2 lists the neighbouring days and same-city days first, at most six', () => {
    const r = moveTargets(days, days[8], cityOf, 'Kyoto');
    expect(r.near).toEqual([days[7], days[9], days[10], days[11]]);
    expect(r.near).not.toContain(days[8]);
    expect(r.rest).toHaveLength(25 - 1 - r.near.length);
    expect(r.rest).not.toContain(days[8]);
  });

  it('MT3 caps a long city stay at the six nearest days', () => {
    const r = moveTargets(days, days[20], cityOf, 'Osaka');
    expect(r.near).toHaveLength(6);
    expect(r.near).toEqual([days[17], days[18], days[19], days[21], days[22], days[23]]);
  });

  it('MT4 a wishlist stop gets its city days, or the first days when none match', () => {
    expect(moveTargets(days, 'wish', cityOf, 'Kyoto').near).toEqual(days.slice(7, 12));
    expect(moveTargets(days, 'wish', cityOf, 'Nara').near).toEqual(days.slice(0, 6));
  });
});
