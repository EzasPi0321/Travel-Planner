// Guests: travellers who have not joined in the app. They keep their name when friends join, the group can rename
// them, and the friend who was a guest takes over that guest's costs.
import { describe, expect, it } from 'vitest';
import { applyAll, envelope, guestIds, guestName, startShared, type Member } from './changes';
import { groupSettle, moneyLines } from './groupMoney';
import { seedTrip } from '../data/seed';

const member = (id: string, name: string): Member => ({ id, name, color: '#000000', joinedAt: '2026-11-28T00:00:00Z' });
const join = (id: string, name: string) => envelope(id, { kind: 'join', member: member(id, name) });
const base = () => applyAll(startShared(seedTrip()), [join('dan', 'Dan'), join('mia', 'Mia')]);
const cost = (id: string, by: string, paidBy: string, split: string[], aud: number) =>
  envelope(by, { kind: 'addExpense', expense: { id, what: id, amount: aud, currency: 'AUD', paidBy, split, date: '2027-03-23' } });

describe('guests', () => {
  it('GU1 a trip of 4 with 2 members has Guest 1 and Guest 2, and the group can rename them', () => {
    let s = base();
    expect(guestIds(s, 4)).toEqual(['guest-1', 'guest-2']);
    expect(guestName(s, 'guest-2')).toBe('Guest 2');
    s = applyAll(s, [envelope('mia', { kind: 'guestName', id: 'guest-2', name: 'Ken' })]);
    expect(guestName(s, 'guest-2')).toBe('Ken');
    s = applyAll(s, [envelope('dan', { kind: 'guestName', id: 'guest-2', name: null })]);
    expect(guestName(s, 'guest-2')).toBe('Guest 2');
  });

  it('GU2 the friend who was a guest takes over their costs, and the other guest keeps its name and costs', () => {
    let s = applyAll(base(), [
      envelope('dan', { kind: 'guestName', id: 'guest-1', name: 'Ken' }),
      envelope('dan', { kind: 'guestName', id: 'guest-2', name: 'Aya' }),
      cost('taxi', 'dan', 'guest-1', ['dan', 'guest-1'], 40),
      cost('dinner', 'dan', 'dan', ['dan', 'guest-1', 'guest-2'], 90),
    ]);
    s = applyAll(s, [join('ken', 'Ken'), envelope('ken', { kind: 'claimGuest', id: 'guest-1' })]);
    expect(s.expenses.find((x) => x.id === 'taxi')).toMatchObject({ paidBy: 'ken', split: ['dan', 'ken'] });
    expect(s.expenses.find((x) => x.id === 'dinner')!.split).toEqual(['dan', 'ken', 'guest-2']);
    // three members now, so one guest is left, and it is still Aya
    expect(guestIds(s, 4)).toEqual(['guest-2']);
    expect(guestName(s, 'guest-2')).toBe('Aya');
    // a guest is claimed once; a second claim, or renaming a claimed guest, changes nothing
    const again = applyAll(s, [envelope('mia', { kind: 'claimGuest', id: 'guest-1' }), envelope('mia', { kind: 'guestName', id: 'guest-1', name: 'X' })]);
    expect(again.expenses).toEqual(s.expenses);
    expect(again.guests).toEqual(s.guests);
  });

  it('GU3 a guest who owes money shows in the settle-up by name', () => {
    const s = applyAll(base(), [envelope('dan', { kind: 'guestName', id: 'guest-1', name: 'Ken' }), cost('hotel', 'dan', 'dan', ['dan', 'guest-1'], 100)]);
    expect(groupSettle(s)).toEqual([{ from: 'guest-1', to: 'dan', cents: 5000 }]);
    expect(moneyLines(s, 'dan')).toEqual(['Ken owes you A$50.00']);
  });

  it('GU4 bad guest changes are refused', () => {
    const s = base();
    expect(applyAll(s, [envelope('dan', { kind: 'guestName', id: 'dan', name: 'X' } as never)])).toEqual(s);
    expect(applyAll(s, [envelope('dan', { kind: 'guestName', id: 'guest-1', name: 'x'.repeat(21) })])).toEqual(s);
    expect(applyAll(s, [envelope('stranger', { kind: 'claimGuest', id: 'guest-1' })])).toEqual(s);
  });
});
