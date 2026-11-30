// Costs are split in Australian dollars: converted when added, at the day's rate, and kept that way.
import { describe, expect, it } from 'vitest';
import { balances, convert, DEFAULT_RATES, fmtAud, settle, toCents, type Expense, type Wallet } from './money';
import { applyAll, envelope, startShared } from '../../collab/changes';
import { checkChange } from '../../collab/schema';
import { seedTrip } from '../../data/seed';

const ex = (over: Partial<Expense>): Expense => ({ id: String(Math.random()), what: 'Ramen', amount: 4800, currency: 'JPY', paidBy: 0, split: [0, 1], date: '2026-12-07', ...over });

describe('costs in Australian dollars', () => {
  it('A1 a yen cost converts at the day\'s rate to whole cents, and AUD needs no conversion', () => {
    expect(convert(4800, 'JPY', 0.0093993, '2026-11-27', true)).toEqual({ aud: 45.12, rate: 0.0093993, on: '2026-11-27', live: true });
    expect(convert(25, 'AUD', 1, '', true)).toBeUndefined();
    expect(toCents(ex({ fx: convert(4800, 'JPY', 0.0093993, '2026-11-27', true) }), DEFAULT_RATES)).toBe(4512);
    expect(toCents(ex({ amount: 12.34, currency: 'AUD' }), DEFAULT_RATES)).toBe(1234);
    expect(fmtAud(4512)).toBe('A$45.12');
    expect(fmtAud(123456)).toBe('A$1,234.56');
  });

  it('A2 a cost keeps the rate it was added with: changing the rates later changes no one\'s share', () => {
    const costs = [
      ex({ paidBy: 0, split: [0, 1, 2], fx: convert(9000, 'JPY', 0.0094, '2026-11-27', true) }),
      ex({ amount: 30, currency: 'USD', paidBy: 1, split: [1, 2], fx: convert(30, 'USD', 1.53, '2026-11-27', true) }),
      ex({ amount: 20, currency: 'AUD', paidBy: 2, split: [0, 2] }),
    ];
    const w = (rates: Wallet['rates']): Wallet => ({ people: ['Alex', 'Sam', 'Kai'], rates, expenses: costs });
    const before = balances(w({ ...DEFAULT_RATES }));
    const after = balances(w({ JPY: 1, AUD: 60, USD: 300 }));
    expect(after).toEqual(before);
    // A$84.60 dinner for three, US$30 = A$45.90 taxi for two, A$20 for two
    expect(before).toEqual([8460 - 2820 - 1000, 4590 - 2820 - 2295, 2000 - 2820 - 2295 - 1000]);
    expect(before.reduce((s, x) => s + x, 0)).toBe(0);
    const left = [...before];
    for (const t of settle(before)) { left[t.from] += t.cents; left[t.to] -= t.cents; }
    expect(left.every((x) => x === 0)).toBe(true);
  });

  it('A3 in a group, a cost travels with its conversion and the server rules accept it', () => {
    const fx = convert(4800, 'JPY', 0.0093993, '2026-11-27', true)!;
    const c = { kind: 'addExpense' as const, expense: { id: 'x1', what: 'Ramen', amount: 4800, currency: 'JPY' as const, paidBy: 'aki', split: ['aki', 'ben'], date: '2026-12-07', fx } };
    expect(checkChange(c)).toBeTruthy();
    const s = applyAll(startShared(seedTrip()), [envelope('aki', { kind: 'join', member: { id: 'aki', name: 'Aki', color: '#000000', joinedAt: '' } }), envelope('aki', c)]);
    expect(s.expenses[0].fx).toEqual(fx);
  });
});
