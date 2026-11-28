// Shared expenses: who paid what, who owes whom. All sums are kept in whole yen to avoid rounding drift.
export type Currency = 'JPY' | 'AUD' | 'USD';
export interface Expense { id: string; what: string; amount: number; currency: Currency; paidBy: number; split: number[]; date: string }
export interface Wallet { people: string[]; rates: Record<Currency, number>; expenses: Expense[] }
/** yen per unit; editable in the app because rates move */
export const DEFAULT_RATES: Record<Currency, number> = { JPY: 1, AUD: 98, USD: 150 };

export const toYen = (amount: number, c: Currency, rates: Record<Currency, number>) => Math.round(amount * (rates[c] ?? 1));

/** Split a whole-yen amount across people; the leftover yen go to the first people so the parts always add up. */
export function shares(yen: number, n: number): number[] {
  if (n <= 0) return [];
  const base = Math.floor(yen / n), extra = yen - base * n;
  return Array.from({ length: n }, (_, i) => base + (i < extra ? 1 : 0));
}

/** What each person is up (+) or down (-) in yen. Always sums to zero. */
export function balances(w: Wallet): number[] {
  const b = w.people.map(() => 0);
  for (const e of w.expenses) {
    const who = e.split.filter((i) => i >= 0 && i < w.people.length);
    if (!who.length || e.paidBy < 0 || e.paidBy >= w.people.length) continue;
    const yen = toYen(e.amount, e.currency, w.rates);
    b[e.paidBy] += yen;
    shares(yen, who.length).forEach((s, k) => { b[who[k]] -= s; });
  }
  return b;
}

export interface Transfer { from: number; to: number; yen: number }
/** Fewest simple payments that settle everyone: biggest debtor pays biggest creditor, repeat. */
export function settle(bal: number[]): Transfer[] {
  const debt = bal.map((v, i) => ({ i, v })).filter((x) => x.v < 0).sort((a, b) => a.v - b.v);
  const cred = bal.map((v, i) => ({ i, v })).filter((x) => x.v > 0).sort((a, b) => b.v - a.v);
  const out: Transfer[] = [];
  let d = 0, c = 0;
  while (d < debt.length && c < cred.length) {
    const pay = Math.min(-debt[d].v, cred[c].v);
    if (pay > 0) out.push({ from: debt[d].i, to: cred[c].i, yen: pay });
    debt[d].v += pay; cred[c].v -= pay;
    if (debt[d].v === 0) d++;
    if (cred[c].v === 0) c++;
  }
  return out;
}

export const fmtYen = (y: number) => `¥${Math.round(y).toLocaleString('en-AU')}`;
export const fromYen = (y: number, c: Currency, rates: Record<Currency, number>) => y / (rates[c] ?? 1);
