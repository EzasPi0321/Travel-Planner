// Shared expenses: who paid what, who owes whom. Splitting is in Australian dollars, kept in whole cents so
// nothing drifts in rounding. A cost in yen or US dollars is converted to AUD when it is added, at that day's rate,
// and keeps that conversion: a later change in rates never changes what anyone owes for it.
export type Currency = 'JPY' | 'AUD' | 'USD';
/** The conversion a cost was added with: its AUD amount, AUD per one unit of its currency, and the rate's date.
 *  live: from the day's published rate; otherwise from the rates set in the app (no connection). */
export interface Fx { aud: number; rate: number; on: string; live: boolean }
export interface Expense { id: string; what: string; amount: number; currency: Currency; paidBy: number; split: number[]; date: string; fx?: Fx; /** set by "Mark paid": money handed back, not money spent */ paid?: true }
export interface Wallet { people: string[]; rates: Record<Currency, number>; expenses: Expense[] }
/** yen per unit; editable in the app because rates move */
export const DEFAULT_RATES: Record<Currency, number> = { JPY: 1, AUD: 106, USD: 155 };

export const toYen = (amount: number, c: Currency, rates: Record<Currency, number>) => Math.round(amount * (rates[c] ?? 1));

/** A cost in whole AUD cents: AUD as entered, else the conversion it was added with, else the rates set in the app. */
export function toCents(e: Pick<Expense, 'amount' | 'currency' | 'fx'>, rates: Record<Currency, number>): number {
  if (e.currency === 'AUD') return Math.round(e.amount * 100);
  if (e.fx) return Math.round(e.fx.aud * 100);
  return Math.round((e.amount * (rates[e.currency] ?? 1)) / (rates.AUD || DEFAULT_RATES.AUD) * 100);
}

/** The conversion for a new cost from a rate (AUD per one unit). AUD needs none. */
export function convert(amount: number, c: Currency, rate: number, on: string, live: boolean): Fx | undefined {
  if (c === 'AUD') return undefined;
  return { aud: Math.round(amount * rate * 100) / 100, rate, on, live };
}

/** The rate to AUD (European Central Bank reference rates, via Frankfurter; no key, no personal data sent): today's,
 *  or a given day's for a cost logged offline that is being corrected. */
export async function dayRate(c: Currency, date?: string): Promise<{ rate: number; on: string } | null> {
  if (c === 'AUD') return { rate: 1, on: '' };
  try {
    const r = await fetch(`https://api.frankfurter.dev/v1/${date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : 'latest'}?base=${c}&symbols=AUD`, { signal: AbortSignal.timeout(5000) });
    const b = (await r.json()) as { date?: string; rates?: { AUD?: number } };
    const rate = b.rates?.AUD;
    return r.ok && typeof rate === 'number' && rate > 0 && typeof b.date === 'string' ? { rate, on: b.date } : null;
  } catch { return null; }
}

/** What someone typed as an amount, or null when it does not plainly read as a number in that currency. "4,800",
 *  "¥4800" and "A$1,250.50" are read as written; "4,80", or "$45" for a yen cost, is refused and never guessed: a comma
 *  once cut "4,800" down to 4 yen. Full-width digits from a Japanese keyboard count too. */
export function parseAmount(text: string, c: Currency): number | null {
  const sign = c === 'JPY' ? /^(?:¥|JPY)|(?:円|JPY)$/gi : c === 'AUD' ? /^(?:A?\$|AUD)|AUD$/gi : /^(?:(?:US)?\$|USD)|USD$/gi;
  const t = text.normalize('NFKC').replace(/\s+/g, '').replace(sign, '');
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d*)?$|^\.\d+$/.test(t)) return null;
  return Number(t.replace(/,/g, ''));
}

/** Split a whole amount (cents) across people; the leftover cents go to the first people so the parts always add up. */
export function shares(yen: number, n: number): number[] {
  if (n <= 0) return [];
  const base = Math.floor(yen / n), extra = yen - base * n;
  return Array.from({ length: n }, (_, i) => base + (i < extra ? 1 : 0));
}

/** One person paying another back. It settles a debt but buys nothing, so it stays out of what the trip cost. Ones logged
 *  before they were marked are known by what "Mark paid" always wrote: "Paid back Mia", in AUD, for one other person. */
export function isRepayment(e: { what: string; currency: Currency; paidBy: number | string; split: (number | string)[]; fx?: unknown; paid?: true }): boolean {
  if (e.split.length !== 1) return false;
  return !!e.paid || (e.what.startsWith('Paid back ') && e.currency === 'AUD' && !e.fx && e.split[0] !== e.paidBy);
}

/** What the trip has cost so far, in AUD cents, and one person's part of it. Repayments are left out of both. */
export const spent = (w: Wallet) => w.expenses.reduce((s, e) => s + (isRepayment(e) ? 0 : toCents(e, w.rates)), 0);
export const shareOf = (w: Wallet, i: number) => w.expenses.reduce((s, e) => s + (e.split.includes(i) && !isRepayment(e) ? toCents(e, w.rates) / e.split.length : 0), 0);

/** What each person is up (+) or down (-) in AUD cents. Always sums to zero. */
export function balances(w: Wallet): number[] {
  const b = w.people.map(() => 0);
  for (const e of w.expenses) {
    if (e.paidBy < 0 || e.paidBy >= w.people.length || !e.split.length || e.split.some((i) => i < 0 || i >= w.people.length)) continue;
    const cents = toCents(e, w.rates);
    b[e.paidBy] += cents;
    shares(cents, e.split.length).forEach((s, k) => { b[e.split[k]] -= s; });
  }
  return b;
}

/** cents: AUD cents */
export interface Transfer { from: number; to: number; cents: number }
/** Fewest simple payments that settle everyone: biggest debtor pays biggest creditor, repeat. */
export function settle(bal: number[]): Transfer[] {
  const debt = bal.map((v, i) => ({ i, v })).filter((x) => x.v < 0).sort((a, b) => a.v - b.v);
  const cred = bal.map((v, i) => ({ i, v })).filter((x) => x.v > 0).sort((a, b) => b.v - a.v);
  const out: Transfer[] = [];
  let d = 0, c = 0;
  while (d < debt.length && c < cred.length) {
    const pay = Math.min(-debt[d].v, cred[c].v);
    if (pay > 0) out.push({ from: debt[d].i, to: cred[c].i, cents: pay });
    debt[d].v += pay; cred[c].v -= pay;
    if (debt[d].v === 0) d++;
    if (cred[c].v === 0) c++;
  }
  return out;
}

export const fmtYen = (y: number) => `¥${Math.round(y).toLocaleString('en-AU')}`;
export const fmtAud = (cents: number) => `${cents < 0 ? '−' : ''}A$${(Math.abs(Math.round(cents)) / 100).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
