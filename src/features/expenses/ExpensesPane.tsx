// Feature: shared expenses. Cut by deleting src/features/expenses and its line in src/features/index.ts.
// Stored under its own browser key, so the trip model knows nothing about it.
import { IX } from '../../ui/icons';
import { useContext, useEffect, useRef, useState } from 'react';
import { balances, convert, dayRate, DEFAULT_RATES, fmtAud, fmtYen, settle, toCents, type Currency, type Expense, type Wallet } from './money';
import { Expander, RollingNumber, useShake } from '../../ui/motion';
import { fmtDay } from '../../dates';
import { activeMembers, guestIds as roomFor, guestName } from '../../collab/changes';
import { GroupContext } from '../talk/PlaceTalk';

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
  const [own, setOwn] = useState<Wallet>(() => load(travellers));
  useEffect(() => { setOwn((x) => fit(x, travellers)); }, [travellers]);
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(own)); } catch { /* storage blocked */ } }, [own]);
  // In a group trip the costs are the group's: shared through the change log and credited to members by id.
  // Removed members only stay in the list when an existing cost names them, so past costs still settle.
  const g = useContext(GroupContext)?.group ?? null;
  // Travellers who have not joined in the app still pay and share costs, as "Guest 1", "Guest 2" (the group can rename
  // them), with ids guest-1, guest-2 that every device works out the same way. A friend who joins later says which guest
  // they were, and that guest's costs become theirs.
  const guestIds = new Set(g ? roomFor(g.state, travellers) : []);
  const guestCount = guestIds.size;
  const members: { id: string; name: string }[] = g ? (() => {
    const active = new Set(activeMembers(g.state).map((m) => m.id));
    const inCost = new Set(g.state.expenses.flatMap((x) => [x.paidBy, ...x.split]));
    const real = g.state.members.filter((m) => m.id !== 'email' && (active.has(m.id) || inCost.has(m.id)));
    const guests = [...new Set([...guestIds, ...[...inCost].filter((id) => id.startsWith('guest-'))])]
      .sort((a, b) => +a.slice(6) - +b.slice(6))
      .map((id) => ({ id, name: guestName(g.state, id) }));
    return [...real, ...guests];
  })() : [];
  const indexOf = (id: string) => { const i = members.findIndex((m) => m.id === id); return i < 0 ? members.length : i; };
  /** who is still in the group: only they can pay or share a new cost. People who left keep their old costs, marked (left) */
  const activeIds = g ? new Set([...activeMembers(g.state).map((m) => m.id), ...guestIds]) : null;
  const w: Wallet = g ? {
    people: members.map((m) => (activeIds!.has(m.id) ? m.name : m.id.startsWith('guest-') ? `${m.name} (no longer in the trip)` : `${m.name} (left)`)),
    rates: g.state.rates,
    expenses: [...g.state.expenses].reverse().map((x) => ({ id: x.id, what: x.what, amount: x.amount, currency: x.currency, date: x.date, paidBy: indexOf(x.paidBy), split: x.split.map(indexOf), fx: x.fx })),
  } : own;
  const setW = (next: Wallet | ((cur: Wallet) => Wallet)) => {
    const n = typeof next === 'function' ? next(w) : next;
    if (!g) { setOwn(n); return; }
    const before = new Set(w.expenses.map((e) => e.id)), after = new Set(n.expenses.map((e) => e.id));
    for (const e of n.expenses) if (!before.has(e.id)) {
      g.act({ kind: 'addExpense', expense: { id: e.id, what: e.what, amount: e.amount, currency: e.currency, date: e.date, paidBy: members[e.paidBy]?.id ?? g.me.id, split: e.split.map((i) => members[i]?.id).filter((x): x is string => !!x), ...(e.fx ? { fx: e.fx } : {}) } });
    }
    for (const e of w.expenses) if (!after.has(e.id)) g.act({ kind: 'removeExpense', id: e.id });
    if (n.rates.AUD !== w.rates.AUD || n.rates.USD !== w.rates.USD) g.act({ kind: 'rates', rates: { AUD: n.rates.AUD, USD: n.rates.USD } });
  };
  const [draft, setDraft] = useState({ what: '', amount: '', currency: 'JPY' as Currency, paidBy: 0, split: [] as number[] });
  const [deleted, setDeleted] = useState<{ item: Expense; index: number } | null>(null);
  const [shownDeleted, setShownDeleted] = useState<{ item: Expense; index: number } | null>(null);
  const undoTimer = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (deleted) { setShownDeleted(deleted); return; }
    const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const t = window.setTimeout(() => setShownDeleted(null), reduced ? 0 : 190);
    return () => window.clearTimeout(t);
  }, [deleted]);
  const [shaking, triggerShake] = useShake();
  const whatRef = useRef<HTMLInputElement>(null);
  const amountRef = useRef<HTMLInputElement>(null);

  const everyone = w.people.map((_, i) => i).filter((i) => !activeIds || activeIds.has(members[i].id));
  const paidBy = everyone.includes(draft.paidBy) ? draft.paidBy : everyone[0] ?? 0;
  const rawSplit = draft.split.filter((i) => everyone.includes(i));
  const split = rawSplit.length ? rawSplit : everyone;
  const amount = parseFloat(draft.amount);
  const ok = !!draft.what.trim() && Number.isFinite(amount) && amount > 0 && amount < 10_000_000;
  const bal = balances(w);
  /** everything in AUD cents */
  const total = w.expenses.reduce((s, e) => s + toCents(e, w.rates), 0);
  /** what one person's part of the costs comes to: each cost they share, divided by the people sharing it */
  const shareOf = (i: number) => w.expenses.reduce((sum, e) => sum + (e.split.includes(i) ? toCents(e, w.rates) / e.split.length : 0), 0);
  const [adding, setAdding] = useState(false);
  const [rateNote, setRateNote] = useState('');
  // costs that involve a traveller no longer in the trip are not settled; say so instead of hiding them
  const orphans = w.expenses.filter((e) => e.paidBy >= w.people.length || e.split.some((i) => i >= w.people.length));

  useEffect(() => () => window.clearTimeout(undoTimer.current), []);
  const myIndex = g ? members.findIndex((m) => m.id === g.me.id) : -1;
  useEffect(() => { if (myIndex >= 0) setDraft((d) => ({ ...d, paidBy: myIndex })); }, [myIndex]);

  // A cost logged with no signal used the fallback rate. Once the device is online, fetch that day's published rate
  // and correct it (in a group, for everyone), so settling up is never quietly 8% off.
  const pendingFx = w.expenses.filter((e) => e.fx && !e.fx.live && e.currency !== 'AUD');
  const pendingKey = pendingFx.map((e) => e.id).join(',');
  useEffect(() => {
    if (!pendingFx.length) return;
    let alive = true;
    const fix = async () => {
      for (const e of pendingFx) {
        const r = await dayRate(e.currency, e.date);
        if (!alive || !r) return;
        const fx = convert(e.amount, e.currency, r.rate, r.on, true)!;
        if (g) g.act({ kind: 'expenseFx', id: e.id, fx: { ...fx, live: true } });
        else setOwn((o) => ({ ...o, expenses: o.expenses.map((x) => (x.id === e.id ? { ...x, fx } : x)) }));
      }
    };
    void fix();
    window.addEventListener('online', fix);
    return () => { alive = false; window.removeEventListener('online', fix); };
  }, [pendingKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const add = async () => {
    if (adding) return;
    if (!ok || !split.length) {
      triggerShake();
      if (!draft.what.trim()) whatRef.current?.focus();
      else amountRef.current?.focus();
      return;
    }
    // convert to AUD now, at the day's rate, and keep it with the cost
    const c = draft.currency;
    setAdding(true); setRateNote('');
    const live = c === 'AUD' ? null : await dayRate(c);
    setAdding(false);
    const rate = live?.rate ?? (w.rates[c] ?? 1) / (w.rates.AUD || DEFAULT_RATES.AUD);
    if (c !== 'AUD' && !live) setRateNote(`Could not get today's ${c} rate, so this cost used the rate set below (1 ${c} = A$${rate.toFixed(c === 'JPY' ? 5 : 4)}).`);
    const ex: Expense = { id: `x-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, what: draft.what.trim(), amount, currency: c, paidBy, split, date: today,
      fx: convert(amount, c, rate, live?.on ?? new Date().toISOString().slice(0, 10), !!live) };
    setW((cur) => ({ ...cur, expenses: [ex, ...cur.expenses] }));
    setDraft((d) => ({ ...d, what: '', amount: '', paidBy }));
  };

  const removeExpense = (e: Expense, index: number) => {
    setW({ ...w, expenses: w.expenses.filter((x) => x.id !== e.id) });
    setDeleted({ item: e, index });
    window.clearTimeout(undoTimer.current);
    undoTimer.current = window.setTimeout(() => setDeleted(null), 6000);
  };

  const undoDelete = () => {
    if (!deleted) return;
    window.clearTimeout(undoTimer.current);
    setW((cur) => {
      const next = [...cur.expenses];
      next.splice(Math.min(deleted.index, next.length), 0, deleted.item);
      return { ...cur, expenses: next };
    });
    setDeleted(null);
  };

  return (
    <div className="pad">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, paddingBottom: 12, borderBottom: '1px solid var(--line)' }}>
        <div>
          <div className="note">Total spent</div>
          <b className="money-total num"><RollingNumber value={total} format={fmtAud} /></b>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div className="note">{g ? `${everyone.length} ${everyone.length === 1 ? 'traveller' : 'travellers'}${guestCount ? ` (${guestCount} guests)` : ''}` : `${w.people.length} traveller${w.people.length > 1 ? 's' : ''}`}</div>
          {g && myIndex >= 0
            ? <div className="note">Your share <b className="num">{fmtAud(shareOf(myIndex))}</b></div>
            : w.people.length <= 4 && w.expenses.length > 0 && <div className="note">{w.people.map((p, i) => <span key={i}>{i ? ' · ' : ''}{p} <b className="num">{fmtAud(shareOf(i))}</b></span>)}</div>}
        </div>
      </div>

      <h2>Add a cost</h2>
      <div className={shaking ? 'shake' : ''}>
        <label className="fr"><span>What</span><input ref={whatRef} value={draft.what} maxLength={120} placeholder="Dinner in Omoide Yokocho" onChange={(e) => setDraft({ ...draft, what: e.target.value })} /></label>
        <div className="fr"><span>Amount</span><div className="two">
          <input ref={amountRef} inputMode="decimal" aria-label="Amount" value={draft.amount} placeholder="e.g. 4800" onChange={(e) => setDraft({ ...draft, amount: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') void add(); }} />
          <select aria-label="Currency" value={draft.currency} onChange={(e) => setDraft({ ...draft, currency: e.target.value as Currency })}><option>JPY</option><option>AUD</option><option>USD</option></select>
        </div></div>
      </div>
      <label className="fr"><span>Paid by</span><select value={paidBy} onChange={(e) => setDraft({ ...draft, paidBy: +e.target.value })}>{everyone.map((i) => <option key={i} value={i}>{w.people[i]}</option>)}</select></label>
      <div className="fr"><span>Split with</span><div className="samples" style={{ margin: 0 }}>
        {everyone.map((i) => { const p = w.people[i]; const on = split.includes(i); return (
          <button key={i} className="chip" aria-pressed={on} style={on ? { background: 'var(--ink)', color: '#fff', borderColor: 'var(--ink)' } : undefined}
            onClick={() => { const next = on ? split.filter((x) => x !== i) : [...split, i].sort(); setDraft({ ...draft, split: next.length === everyone.length ? [] : next }); }}>{p}</button>); })}
      </div></div>
      <button className="btn wide" data-wide="true" style={{ marginTop: 12 }} disabled={!ok || !split.length || adding} onClick={() => void add()}>{adding ? 'Fetching rate…' : 'Add cost'}</button>
      {draft.currency !== 'AUD' && !rateNote && ok && <p className="note">~<b className="num">{fmtAud(Math.round(amount * ((w.rates[draft.currency] ?? 1) / (w.rates.AUD || DEFAULT_RATES.AUD)) * 100))}</b> at current rate</p>}
      {rateNote && <p className="note" role="status">{rateNote}</p>}

      <h2>Settle up</h2>
      {orphans.length > 0 && <div className="notes" style={{ marginBottom: 8 }}><p>{orphans.length} cost{orphans.length > 1 ? 's' : ''} ({orphans.map((e) => e.what).join(', ')}) involve a traveller no longer in this trip and {orphans.length > 1 ? 'are' : 'is'} left out of settling. Raise the number of travellers in Settings to include {orphans.length > 1 ? 'them' : 'it'}.</p></div>}
      {settle(bal).length ? settle(bal).map((t, i) => (
        <div key={i} className="stop" style={{ gridTemplateColumns: '1fr auto auto' }}>
          <div className="n">{w.people[t.from]} pays {w.people[t.to]}</div>
          <div style={{ textAlign: 'right' }}><b>{fmtAud(t.cents)}</b></div>
          {/* paying someone back is a cost the payer covers for that one person: it zeroes the row and shows in the list */}
          <button type="button" className="chip" onClick={() => setW((cur) => ({ ...cur, expenses: [{
            id: `x-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, what: `Paid back ${w.people[t.to]}`.slice(0, 120),
            amount: t.cents / 100, currency: 'AUD', paidBy: t.from, split: [t.to], date: today }, ...cur.expenses] }))}>Mark paid</button>
        </div>
      )) : <div className="empty">{w.expenses.length ? 'Everyone is even' : 'Nothing to settle yet'}</div>}

      <h2>Costs</h2>
      <Expander open={!!deleted}>
        {shownDeleted && (
          <div className="banner" style={{ marginTop: 0, marginBottom: 8 }}>
            <span>Removed “{shownDeleted.item.what}” · <button className="linkbtn" onClick={undoDelete}>Undo</button></span>
            <button className="xbtn" onClick={() => setDeleted(null)} aria-label="Dismiss"><IX /></button>
          </div>
        )}
      </Expander>
      {w.expenses.length ? w.expenses.map((e, i) => (
        <div key={e.id} className="stop" style={{ gridTemplateColumns: '1fr auto auto' }}>
          <div className="n">{e.what}<small>{w.people[e.paidBy] ?? '?'} paid · split {e.split.length === everyone.length && e.split.every((x) => everyone.includes(x)) ? 'between everyone' : e.split.map((x) => w.people[x]).join(', ')}</small></div>
          <div style={{ textAlign: 'right' }}><b>{fmtAud(toCents(e, w.rates))}</b>{e.currency !== 'AUD' && <div className="note" title={e.fx ? `1 ${e.currency} = A$${e.fx.rate} (${e.fx.live ? 'published rate' : 'rate set in the app'}, ${e.fx.on})` : 'Converted at the rates set below'}>{e.currency === 'JPY' ? fmtYen(e.amount) : `US$${e.amount.toFixed(2)}`}{e.fx ? (e.fx.live ? ` · rate of ${fmtDay(e.fx.on.slice(0, 10)).replace(/^\w+,?\s*/, '')}` : ' · fallback rate, updates when online') : ''}</div>}</div>
          <button className="xbtn" aria-label={`Delete ${e.what}`} onClick={() => removeExpense(e, i)}><IX /></button>
        </div>
      )) : <div className="empty">No costs logged</div>}

      <h2>Names and rates</h2>
      {g ? <>
        <p className="note">Names come from each person's profile in the group.{guestCount ? ' Travellers who have not joined yet are guests: give them a name here, and share the trip link so they can join.' : ''}</p>
        {members.filter((m) => m.id.startsWith('guest-')).map((m) => {
          const costs = g.state.expenses.filter((x) => x.paidBy === m.id || x.split.includes(m.id)).length;
          return (
            <div key={m.id} className="fr"><span>{`Guest ${m.id.slice(6)}`}{guestIds.has(m.id) ? '' : ' (no longer in the trip)'}</span><div className="two">
              <GuestNameInput key={`${m.id}-${m.name}`} value={m.name} fallback={`Guest ${m.id.slice(6)}`} onSet={(v) => g.act({ kind: 'guestName', id: m.id, name: v })} />
              {costs > 0 && <button type="button" className="chip" title={`Move ${m.name}'s ${costs} cost${costs > 1 ? 's' : ''} to you`}
                onClick={() => { if (window.confirm(`Were you ${m.name}? Their ${costs} cost${costs > 1 ? 's' : ''} become yours, for everyone. This cannot be undone.`)) g.act({ kind: 'claimGuest', id: m.id }); }}>These are mine</button>}
            </div></div>
          );
        })}
      </> : <>{w.people.map((p, i) => <label key={i} className="fr"><span>Traveller {i + 1}</span><input value={p} maxLength={20} onChange={(e) => setW({ ...w, people: w.people.map((x, j) => (j === i ? e.target.value : x)) })} /></label>)}</>}
      {(['AUD', 'USD'] as Currency[]).map((c) => (
        <RateInput key={`${c}-${w.rates[c]}`} c={c} value={w.rates[c]} onSet={(v) => { if (v !== w.rates[c]) setW({ ...w, rates: { ...w.rates, [c]: v } }); }} />
      ))}
      <p className="note">These rates are used only when you're offline. Online, each cost uses that day's published rate.</p>
    </div>
  );
}

/** A guest's name is sent when the user leaves the field, like a rate; an empty name goes back to "Guest 1". */
function GuestNameInput({ value, fallback, onSet }: { value: string; fallback: string; onSet: (v: string | null) => void }) {
  const [text, setText] = useState(value);
  const commit = () => { const v = text.trim().slice(0, 20); if (v === value) return; onSet(!v || v === fallback ? null : v); if (!v) setText(fallback); };
  return <input aria-label={`Name for ${value}`} value={text} maxLength={20} onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur(); }} />;
}

/** A rate is sent when the user leaves the field or presses Enter, not per keystroke: in a group each send is a change
 *  for everyone. An empty or bad entry goes back to the rate in use instead of sending the default. */
function RateInput({ c, value, onSet }: { c: Currency; value: number; onSet: (v: number) => void }) {
  const [text, setText] = useState(String(value));
  const commit = () => { const v = +text; if (Number.isFinite(v) && v > 0 && v <= 100_000) onSet(v); else setText(String(value)); };
  return (
    <label className="fr"><span>1 {c} =</span>
      <input type="number" min={0.01} step={0.1} value={text} onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur(); }} />
    </label>
  );
}
