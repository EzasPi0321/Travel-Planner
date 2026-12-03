// Money in a group: a removed friend's balance, paying back, and an offline cost's rate (ship test round 9: F5, F9, F15).
import { describe, expect, it } from 'vitest';
import { applyAll, envelope, startShared, type Member } from './changes';
import { groupSettle, moneyLines } from './groupMoney';
import { seedTrip } from '../data/seed';

const member = (id: string, name: string): Member => ({ id, name, color: '#000000', joinedAt: '2026-11-28T00:00:00Z' });
const base = () => applyAll(startShared(seedTrip()), ['dan', 'mia', 'ken'].map((id, i) => envelope(id, { kind: 'join', member: member(id, ['Dan', 'Mia', 'Ken'][i]) })));
const cost = (id: string, paidBy: string, split: string[], aud: number, fx?: { aud: number; rate: number; on: string; live: boolean }) =>
  envelope(paidBy, { kind: 'addExpense', expense: { id, what: id, amount: fx ? fx.aud / fx.rate : aud, currency: fx ? 'JPY' : 'AUD', paidBy, split, date: '2027-03-23', ...(fx ? { fx } : {}) } });

describe('group money', () => {
  it('GM1 a removed friend still shows what they owe, to the admin and to themselves', () => {
    let s = applyAll(base(), [cost('dinner', 'mia', ['mia', 'ken'], 76.84)]);
    expect(moneyLines(s, 'ken', false)).toEqual(['Ken owes Mia A$38.42']);
    s = applyAll(s, [envelope('dan', { kind: 'removeMember', id: 'ken' })]);
    expect(moneyLines(s, 'ken')).toEqual(['You owe Mia A$38.42']);
  });

  it('GM2 paying back (a cost the payer covers for that one person) settles the row to zero', () => {
    let s = applyAll(base(), [cost('dinner', 'mia', ['mia', 'ken'], 76.84)]);
    const [t] = groupSettle(s);
    s = applyAll(s, [cost('payback', t.from, [t.to], t.cents / 100)]);
    expect(groupSettle(s)).toEqual([]);
  });

  it('GM3 an offline cost at the fallback rate takes the published rate once, and a published rate is never replaced', () => {
    let s = applyAll(base(), [cost('ekiben', 'dan', ['dan', 'mia'], 0, { aud: 30.61, rate: 1 / 98, on: '2027-03-23', live: false })]);
    const fixed = { aud: 28.22, rate: 1 / 106.3, on: '2027-03-23', live: true as const };
    s = applyAll(s, [envelope('mia', { kind: 'expenseFx', id: 'ekiben', fx: fixed })]);
    expect(s.expenses.find((x) => x.id === 'ekiben')!.fx).toEqual(fixed);
    const again = applyAll(s, [envelope('dan', { kind: 'expenseFx', id: 'ekiben', fx: { ...fixed, aud: 1 } })]);
    expect(again.expenses.find((x) => x.id === 'ekiben')!.fx!.aud).toBe(28.22);
  });
});
