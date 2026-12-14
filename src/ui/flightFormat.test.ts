import { describe, expect, it } from 'vitest';
import { cityTitle, codesNamed, fmtPrice, legRows } from './flightFormat';
import { dur } from '../dates';

describe('flight card formatting', () => {
  it('writes prices one way', () => {
    expect(fmtPrice('AUD 934.02')).toBe('A$934.02');
    expect(fmtPrice('1234.5 AUD')).toBe('A$1,234.50');
    expect(fmtPrice('USD 80')).toBe('US$80.00');
    expect(fmtPrice('JPY 12000')).toBe('¥12,000');
    expect(fmtPrice('about 900 dollars')).toBe('about 900 dollars');
  });
  it('names cities in the title and keeps unknown codes', () => {
    expect(cityTitle('SYD ⇄ HND')).toBe('Sydney ⇄ Tokyo');
    expect(cityTitle('ZZZ ⇄ KIX')).toBe('ZZZ ⇄ Osaka');
  });
  it('makes one row per flight with a next-day mark', () => {
    const rows = legRows([
      { type: 'depart', date: '2027-03-10', time: '22:05', where: 'CZ302 from Sydney (SYD)' },
      { type: 'arrive', date: '2027-03-11', time: '05:05', where: 'CZ302 lands at CAN' },
      { type: 'depart', date: '2027-03-11', time: '08:10', where: 'CZ385 from CAN' },
      { type: 'arrive', date: '2027-03-11', time: '13:30', where: 'CZ385 lands at Tokyo Haneda (HND)' },
    ]);
    expect(rows.map((r) => `${r.no} ${r.from} ${r.leaves} ${r.to} ${r.lands} ${r.nextDay}`)).toEqual(['CZ302 SYD 22:05 CAN 05:05 true', 'CZ385 CAN 08:10 HND 13:30 false']);
    expect(codesNamed(rows)).toContain('CAN Guangzhou');
  });
  it('writes lengths of time one way', () => {
    expect([dur(14), dur(60), dur(75), dur(125)]).toEqual(['14 min', '1h', '1h 15m', '2h 05m']);
  });
});
