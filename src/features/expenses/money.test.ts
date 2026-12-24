import { describe, expect, it } from 'vitest';
import { balances, isRepayment, parseAmount, settle, shareOf, spent, shares, toYen, DEFAULT_RATES, type Wallet } from './money';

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

describe('paying someone back', () => {
  const people = ['Ana', 'Ben'];
  const dinner = e(100, 'AUD', 1, [0, 1]);
  const back = { ...e(50, 'AUD', 0, [1]), what: 'Paid back Ben' };
  it('settles the debt and adds nothing to what the trip cost', () => {
    const before = w([dinner], people), after = w([{ ...back, paid: true as const }, dinner], people);
    expect(settle(balances(before))).toEqual([{ from: 0, to: 1, cents: 5000 }]);
    expect(settle(balances(after))).toEqual([]);
    for (const x of [before, after]) { expect(spent(x)).toBe(10_000); expect([shareOf(x, 0), shareOf(x, 1)]).toEqual([5000, 5000]); }
  });
  it('knows repayments logged before they were marked', () => {
    expect(isRepayment(back)).toBe(true);
    expect(spent(w([back, dinner], people))).toBe(10_000);
  });
  it('still counts a real cost that only looks a little like one', () => {
    expect(isRepayment({ ...back, what: 'Taxi for Ben' })).toBe(false); // paid for one friend: that is spending
    expect(isRepayment({ ...back, split: [0, 1] })).toBe(false);
    expect(isRepayment({ ...back, paid: true, split: [0, 1] })).toBe(false); // changed by hand into a shared cost
    expect(isRepayment({ ...back, split: [0] })).toBe(false); // paid by and for the same person
    expect(isRepayment({ ...back, currency: 'JPY' })).toBe(false);
  });
});

describe('a typed amount', () => {
  it('reads commas, signs, spaces and full-width digits as written', () => {
    for (const t of ['4800', '4,800', '¥4,800', '¥ 4800', '4 800', '4800円', '￥４，８００', 'JPY 4,800']) expect(parseAmount(t, 'JPY'), t).toBe(4800);
    expect(parseAmount('1,234,567', 'JPY')).toBe(1234567);
    for (const t of ['1,250.50', '$1,250.50', 'A$1250.5', 'AUD 1,250.50']) expect(parseAmount(t, 'AUD'), t).toBe(1250.5);
    expect(parseAmount('US$45', 'USD')).toBe(45);
    expect(parseAmount('.5', 'AUD')).toBe(0.5);
  });
  it('refuses what it would have to guess, instead of saving part of it', () => {
    for (const t of ['', '4,80', '4,8000', '48,00', '1.234,50', '12abc', '4800+200', '-50', '1e5', '.', ',800', '$45', 'A$45']) expect(parseAmount(t, 'JPY'), t).toBeNull();
    expect(parseAmount('¥4800', 'AUD')).toBeNull();
    expect(parseAmount('US$45', 'AUD')).toBeNull();
    expect(parseAmount('A$45', 'USD')).toBeNull();
  });
});
