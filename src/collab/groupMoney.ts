// Who pays whom in a group trip, by member: for the admin about to remove someone, and for the person removed.
import { balances, fmtAud, settle } from '../features/expenses/money';
import { guestName, type SharedState } from './changes';

export interface MemberTransfer { from: string; to: string; cents: number }

/** The settle-up for a group, between member ids (removed people included: their past costs still count). */
export function groupSettle(s: Pick<SharedState, 'members' | 'expenses' | 'rates' | 'guests'>): MemberTransfer[] {
  // guests (travellers not in the app) who pay or share a cost settle like anyone else
  const guests = [...new Set(s.expenses.flatMap((x) => [x.paidBy, ...x.split]).filter((id) => id.startsWith('guest-')))]
    .map((id) => ({ id, name: guestName(s, id) }));
  const people = [...s.members.filter((m) => m.id !== 'email'), ...guests];
  const ix = new Map(people.map((m, i) => [m.id, i]));
  const expenses = s.expenses.flatMap((x) => {
    const paidBy = ix.get(x.paidBy), split = x.split.map((id) => ix.get(id));
    if (paidBy === undefined || split.some((i) => i === undefined)) return [];
    return [{ id: x.id, what: x.what, amount: x.amount, currency: x.currency, date: x.date, paidBy, split: split as number[], fx: x.fx }];
  });
  return settle(balances({ people: people.map((m) => m.name), rates: s.rates, expenses }))
    .map((t) => ({ from: people[t.from].id, to: people[t.to].id, cents: t.cents }));
}

/** One person's part of the settle-up, in words: "You owe Mia A$38.42", or "Ken owes you A$12.00". */
export function moneyLines(s: Pick<SharedState, 'members' | 'expenses' | 'rates' | 'guests'>, id: string, you = true): string[] {
  const name = (x: string) => s.members.find((m) => m.id === x)?.name ?? (x.startsWith('guest-') ? guestName(s, x) : 'someone');
  const who = you ? 'You' : name(id);
  return groupSettle(s).flatMap((t) => (t.from === id ? [`${who} ${you ? 'owe' : 'owes'} ${name(t.to)} ${fmtAud(t.cents)}`]
    : t.to === id ? [`${name(t.from)} owes ${you ? 'you' : name(id)} ${fmtAud(t.cents)}`] : []));
}
