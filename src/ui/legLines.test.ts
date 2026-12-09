import { describe, expect, it } from 'vitest';
import { legLines } from './FlightsPane';

describe('flight legs', () => {
  it('LL1 puts each take-off and its landing on one line, the flight number once', () => {
    const lines = legLines([
      { type: 'depart', date: '2027-03-10', time: '22:05', where: 'CZ302 from Sydney (SYD)' },
      { type: 'arrive', date: '2027-03-11', time: '05:05', where: 'CZ302 lands at CAN' },
      { type: 'depart', date: '2027-03-11', time: '08:00', where: 'CZ3085 from CAN' },
      { type: 'arrive', date: '2027-03-11', time: '12:40', where: 'CZ3085 lands at NRT' },
    ]);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(/^CZ302 · .*22:05 Sydney \(SYD\) → .*05:05 CAN$/);
    expect(lines[1]).toMatch(/^CZ3085 · .*08:00 CAN → 12:40 NRT$/);
  });

  it('LL2 a landing with no take-off before it still shows', () => {
    expect(legLines([{ type: 'arrive', date: '2027-03-11', time: '05:05', where: 'Haneda' }])[0]).toMatch(/^Lands .*05:05 · Haneda$/);
  });
});
