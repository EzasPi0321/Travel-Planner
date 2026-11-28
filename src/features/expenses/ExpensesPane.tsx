// Feature: shared expenses. Cut by deleting src/features/expenses and its line in src/features/index.ts.
// Stored under its own browser key, so the trip model knows nothing about it.
import { useEffect, useState } from 'react';
import { balances, DEFAULT_RATES, fmtYen, fromYen, settle, toYen, type Currency, type Expense, type Wallet } from './money';

const KEY = 'travel-planner.wallet.v1';
/** Called when the user starts a fresh trip, so old costs do not carry over. */
export function clearWallet() { try { localStorage.removeItem(KEY); } catch { /* storage blocked */ } }
function load(n: number): Wallet {
  try {
    const w = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Wallet | null;
    if (w && Array.isArray(w.expenses) && Array.isArray(w.people)) return fit(w, n);
  } catch { /* fall through */ }
  return fit({ people: [], rates: { ...DEFAULT_RATES }, expenses: [] }, n);
}
/** Keep one name per traveller in the trip. */
function fit(w: Wallet, n: number): Wallet {
  const people = Array.from({ length: n }, (_, i) => w.people[i] || `Traveller ${i + 1}`);
  return { ...w, people };
}

export function ExpensesPane({ travellers, today }: { travellers: number; today: string }) {
  const [w, setW] = useState<Wallet>(() => load(travellers));
  useEffect(() => { setW((x) => fit(x, travellers)); }, [travellers]);
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(w)); } catch { /* storage blocked */ } }, [w]);
  const [draft, setDraft] = useState({ what: '', amount: '', currency: 'JPY' as Currency, paidBy: 0, split: [] as number[] });
  const everyone = w.people.map((_, i) => i);
  const paidBy = draft.paidBy < w.people.length ? draft.paidBy : 0;
  const rawSplit = draft.split.filter((i) => i < w.people.length);
  const split = rawSplit.length ? rawSplit : everyone;
  const amount = parseFloat(draft.amount);
  const ok = draft.what.trim() && Number.isFinite(amount) && amount > 0 && amount < 10_000_000;
  const bal = balances(w);
  const total = w.expenses.reduce((s, e) => s + toYen(e.amount, e.currency, w.rates), 0);
  // costs that involve a traveller no longer in the trip are not settled; say so instead of hiding them
  const orphans = w.expenses.filter((e) => e.paidBy >= w.people.length || e.split.some((i) => i >= w.people.length));
  const row = { opacity: 1, animation: 'none' } as const;

  const add = () => {
    if (!ok) return;
    const ex: Expense = { id: `x-${Date.now().toString(36)}`, what: draft.what.trim(), amount, currency: draft.currency, paidBy, split, date: today };
    setW({ ...w, expenses: [ex, ...w.expenses] });
    setDraft({ ...draft, what: '', amount: '', paidBy });
  };

  return (
    <div className="pad">
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
        <div className="card-b" style={{ margin: 0 }}><div className="eyebrow">Spent so far</div><b style={{ fontFamily: 'var(--mono)', fontSize: 20 }}>{fmtYen(total)}</b><div className="note">about A${fromYen(total, 'AUD', w.rates).toFixed(2)}</div></div>
        <div className="card-b" style={{ margin: 0 }}><div className="eyebrow">Each, if even</div><b style={{ fontFamily: 'var(--mono)', fontSize: 20 }}>{fmtYen(total / Math.max(1, w.people.length))}</b><div className="note">{w.people.length} traveller{w.people.length > 1 ? 's' : ''}</div></div>
      </div>

      <h2>Add a cost</h2>
      <label className="fr" style={row}><span>What</span><input value={draft.what} placeholder="Dinner in Omoide Yokocho" onChange={(e) => setDraft({ ...draft, what: e.target.value })} /></label>
      <div className="fr" style={row}><span>Amount</span><div className="two">
        <input inputMode="decimal" aria-label="Amount" value={draft.amount} placeholder="4800" onChange={(e) => setDraft({ ...draft, amount: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && add()} />
        <select aria-label="Currency" value={draft.currency} onChange={(e) => setDraft({ ...draft, currency: e.target.value as Currency })}><option>JPY</option><option>AUD</option><option>USD</option></select>
      </div></div>
      <label className="fr" style={row}><span>Paid by</span><select value={paidBy} onChange={(e) => setDraft({ ...draft, paidBy: +e.target.value })}>{w.people.map((p, i) => <option key={i} value={i}>{p}</option>)}</select></label>
      <div className="fr" style={row}><span>Split with</span><div className="samples" style={{ margin: 0 }}>
        {w.people.map((p, i) => { const on = split.includes(i); return (
          <button key={i} className="chip" aria-pressed={on} style={on ? { background: 'var(--ink)', color: '#fff', borderColor: 'var(--ink)' } : undefined}
            onClick={() => { const next = on ? split.filter((x) => x !== i) : [...split, i].sort(); setDraft({ ...draft, split: next.length === w.people.length ? [] : next }); }}>{p}</button>); })}
      </div></div>
      <button className="btn wide" style={{ marginTop: 8 }} disabled={!ok || !split.length} onClick={add}>Add cost</button>

      <h2>Settle up</h2>
      {orphans.length > 0 && <div className="notes" style={{ marginBottom: 8 }}><p>{orphans.length} cost{orphans.length > 1 ? 's' : ''} ({orphans.map((e) => e.what).join(', ')}) involve a traveller no longer in this trip and {orphans.length > 1 ? 'are' : 'is'} left out of settling. Raise the number of travellers in Settings to include {orphans.length > 1 ? 'them' : 'it'}.</p></div>}
      {settle(bal).length ? settle(bal).map((t, i) => (
        <div key={i} className="stop" style={{ gridTemplateColumns: '1fr auto' }}>
          <div className="n">{w.people[t.from]} pays {w.people[t.to]}</div>
          <div style={{ fontFamily: 'var(--mono)', textAlign: 'right' }}><b>{fmtYen(t.yen)}</b><div className="note">A${fromYen(t.yen, 'AUD', w.rates).toFixed(2)}</div></div>
        </div>
      )) : <div className="empty">{w.expenses.length ? 'Everyone is even.' : 'Nothing to settle yet.'}</div>}

      <h2>Costs</h2>
      {w.expenses.length ? w.expenses.map((e) => (
        <div key={e.id} className="stop" style={{ gridTemplateColumns: '1fr auto auto' }}>
          <div className="n">{e.what}<small>{w.people[e.paidBy] ?? '?'} paid · split {e.split.length === w.people.length ? 'between everyone' : e.split.map((i) => w.people[i]).join(', ')}</small></div>
          <div style={{ fontFamily: 'var(--mono)', textAlign: 'right' }}>{e.currency === 'JPY' ? fmtYen(e.amount) : `${e.currency} ${e.amount.toFixed(2)}`}{e.currency !== 'JPY' && <div className="note">{fmtYen(toYen(e.amount, e.currency, w.rates))}</div>}</div>
          <button className="xbtn" aria-label={`Delete ${e.what}`} onClick={() => setW({ ...w, expenses: w.expenses.filter((x) => x.id !== e.id) })}>×</button>
        </div>
      )) : <div className="empty">No costs yet.</div>}

      <h2>Names and rates</h2>
      {w.people.map((p, i) => <label key={i} className="fr" style={row}><span>Traveller {i + 1}</span><input value={p} maxLength={20} onChange={(e) => setW({ ...w, people: w.people.map((x, j) => (j === i ? e.target.value : x)) })} /></label>)}
      {(['AUD', 'USD'] as Currency[]).map((c) => (
        <label key={c} className="fr" style={row}><span>1 {c} =</span><input type="number" min={1} step={0.1} value={w.rates[c]} onChange={(e) => setW({ ...w, rates: { ...w.rates, [c]: Math.max(0.01, +e.target.value || DEFAULT_RATES[c]) } })} /></label>
      ))}
      <p className="note">Rates are yours to set (yen per unit); the defaults are rough. Splits are in whole yen and always add up.</p>
    </div>
  );
}
