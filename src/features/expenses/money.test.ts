import { describe, expect, it } from 'vitest';
import { balances, settle, shares, toYen, DEFAULT_RATES, type Wallet } from './money';

const w = (expenses: Wallet['expenses'], people = ['Alex', 'Sam', 'Kai']): Wallet => ({ people, rates: { ...DEFAULT_RATES, AUD: 100 }, expenses });
const e = (amount: number, currency: 'JPY' | 'AUD', paidBy: number, split: number[]) => ({ id: String(Math.random()), what: 'x', amount, currency, paidBy, split, date: '2026-12-07' });

describe('expenses, worked by hand', () => {
  it('splits 1,000 yen three ways as 334 + 333 + 333', () => { expect(shares(1000, 3)).toEqual([334, 333, 333]); });
  it('converts AUD at the set rate: A$12.34 at 100 yen is 1,234 yen', () => { expect(toYen(12.34, 'AUD', { ...DEFAULT_RATES, AUD: 100 })).toBe(1234); });
  it('Alex pays 9,000 yen dinner for three, Sam pays A$30 taxi for Sam and Kai', () => {
    // Alex: +9000 - 3000 = +6000. Sam: -3000 + 3000 - 1500 = -1500. Kai: -3000 - 1500 = -4500.
    const b = balances(w([e(9000, 'JPY', 0, [0, 1, 2]), e(30, 'AUD', 1, [1, 2])]));
    expect(b).toEqual([6000, -1500, -4500]);
    expect(settle(b)).toEqual([{ from: 2, to: 0, cents: 4500 }, { from: 1, to: 0, cents: 1500 }]);
  });
  it('balances always sum to zero and settling clears them', () => {
    let seed = 7; const r = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
    for (let n = 0; n < 300; n++) {
      const people = ['a', 'b', 'c', 'd'].slice(0, 1 + Math.floor(r() * 4));
      const ex = Array.from({ length: Math.floor(r() * 8) }, () => e(Math.round(r() * 20000) / (r() < 0.5 ? 1 : 100), r() < 0.5 ? 'JPY' : 'AUD', Math.floor(r() * people.length), people.map((_, i) => i).filter(() => r() < 0.7)));
      const b = balances(w(ex, people));
      expect(b.reduce((s, x) => s + x, 0)).toBe(0);
      const after = [...b];
      for (const t of settle(b)) { after[t.from] += t.cents; after[t.to] -= t.cents; }
      expect(after.every((x) => x === 0)).toBe(true);
    }
  });
  it('ignores an expense nobody shares instead of losing money', () => {
    expect(balances(w([e(500, 'JPY', 0, [])]))).toEqual([0, 0, 0]);
  });
  it('ignores an expense involving a removed traveller instead of shifting their share', () => {
    expect(balances(w([e(1000, 'JPY', 0, [0, 2])], ['Alex', 'Sam']))).toEqual([0, 0]);
  });
});
