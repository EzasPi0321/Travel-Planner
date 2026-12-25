// Feature: shared expenses. Cut by deleting src/features/expenses and its line in src/features/index.ts.
// Stored under its own browser key, so the trip model knows nothing about it.
import { IPen, IX } from '../../ui/icons';
import { UndoLine, withUndoLine, type Removed } from '../../ui/UndoLine';
import { useContext, useEffect, useRef, useState } from 'react';
import { balances, convert, dayRate, DEFAULT_RATES, fmtAud, fmtYen, isRepayment, parseAmount, settle, shareOf, spent, toCents, type Currency, type Expense, type Wallet } from './money';
import { Expander, RollingNumber, useShake } from '../../ui/motion';
import { fmtDay, isISO } from '../../dates';
import { todayISO } from '../../ui/NextUp';
import { activeMembers, guestIds as roomFor, guestName } from '../../collab/changes';
import { GroupContext } from '../talk/PlaceTalk';

const KEY = 'travel-planner.wallet.v1';
/** A new cost half typed when the phone closes the app: kept on this device for a few hours, by who and which currency. */
const DRAFT_KEY = 'travel-planner.cost-draft.v1', DRAFT_MS = 6 * 3600_000;
interface CostDraft { at: number; what: string; amount: string; currency: Currency; date: string; paidBy?: string; split?: string[] }
function readCostDraft(): CostDraft | null {
  try {
    const d = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? 'null') as CostDraft | null;
    return d && Date.now() - d.at < DRAFT_MS && typeof d.what === 'string' && typeof d.amount === 'string' && ['JPY', 'AUD', 'USD'].includes(d.currency) ? d : null;
  } catch { return null; }
}
/** Called when the user starts a fresh trip, so old costs do not carry over. */
export function clearWallet() { try { localStorage.removeItem(KEY); localStorage.removeItem(DRAFT_KEY); } catch { /* storage blocked */ } }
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
    expenses: [...g.state.expenses].reverse().map((x) => ({ id: x.id, what: x.what, amount: x.amount, currency: x.currency, date: x.date, paidBy: indexOf(x.paidBy), split: x.split.map(indexOf), fx: x.fx, paid: x.paid })),
  } : own;
  const setW = (next: Wallet | ((cur: Wallet) => Wallet)) => {
    const n = typeof next === 'function' ? next(w) : next;
    if (!g) { setOwn(n); return; }
    const before = new Map(w.expenses.map((e) => [e.id, e])), after = new Set(n.expenses.map((e) => e.id));
    for (const e of n.expenses) {
      const was = before.get(e.id);
      if (was === e || (was && JSON.stringify(was) === JSON.stringify(e))) continue;
      g.act({ kind: was ? 'updateExpense' : 'addExpense', expense: { id: e.id, what: e.what, amount: e.amount, currency: e.currency, date: e.date, paidBy: members[e.paidBy]?.id ?? g.me.id, split: e.split.map((i) => members[i]?.id).filter((x): x is string => !!x), ...(e.fx ? { fx: e.fx } : {}), ...(e.paid ? { paid: e.paid } : {}) } });
    }
    for (const e of w.expenses) if (!after.has(e.id)) g.act({ kind: 'removeExpense', id: e.id });
    if (n.rates.AUD !== w.rates.AUD || n.rates.USD !== w.rates.USD) g.act({ kind: 'rates', rates: { AUD: n.rates.AUD, USD: n.rates.USD } });
  };
  // Undo is pressed later than the delete it belongs to: it must change the costs as they are then
  const setWNow = useRef(setW); setWNow.current = setW;
  /** date '' means today; id is set while changing a cost already in the list */
  const blank = { what: '', amount: '', currency: 'JPY' as Currency, paidBy: 0, split: [] as number[], date: '', id: '' };
  const [kept] = useState(readCostDraft);
  const [draft, setDraft] = useState(() => {
    if (!kept) return blank;
    const at = (id?: string) => (g ? members.findIndex((m) => m.id === id) : Number(id));
    const ok = (i: number) => i >= 0 && i < w.people.length;
    const by = at(kept.paidBy);
    return { ...blank, what: kept.what, amount: kept.amount, currency: kept.currency, date: kept.date, ...(ok(by) ? { paidBy: by } : {}), split: (kept.split ?? []).map(at).filter(ok) };
  });
  // a cost being changed is safe in the list already; only a new one is kept
  useEffect(() => {
    const idOf = (i: number) => (g ? members[i]?.id : String(i));
    try {
      if (draft.id || !(draft.what.trim() || draft.amount.trim())) localStorage.removeItem(DRAFT_KEY);
      else localStorage.setItem(DRAFT_KEY, JSON.stringify({ at: Date.now(), what: draft.what, amount: draft.amount, currency: draft.currency, date: draft.date, paidBy: idOf(draft.paidBy), split: draft.split.map(idOf) }));
    } catch { /* storage blocked */ }
  }, [draft]); // eslint-disable-line react-hooks/exhaustive-deps
  // people are picked by their place in the list; when someone joins mid-form, follow the person, not the place
  const idsKey = members.map((m) => m.id).join(',');
  const idsWere = useRef(idsKey);
  useEffect(() => {
    if (!idsKey || idsWere.current === idsKey) return;
    const old = idsWere.current.split(','), now = idsKey.split(',');
    idsWere.current = idsKey;
    setDraft((d) => ({ ...d, paidBy: Math.max(0, now.indexOf(old[d.paidBy])), split: d.split.map((i) => now.indexOf(old[i])).filter((i) => i >= 0) }));
  }, [idsKey]);
  const [deleted, setDeleted] = useState<Removed | null>(null);
  const [shaking, triggerShake] = useShake();
  const whatRef = useRef<HTMLInputElement>(null);
  const amountRef = useRef<HTMLInputElement>(null);

  const everyone = w.people.map((_, i) => i).filter((i) => !activeIds || activeIds.has(members[i].id));
  const editing = draft.id ? w.expenses.find((e) => e.id === draft.id) : undefined;
  // someone who left can still be the one who paid, or shared, the cost being changed
  const choices = w.people.map((_, i) => i).filter((i) => everyone.includes(i) || (!!editing && (editing.paidBy === i || editing.split.includes(i))));
  const paidBy = choices.includes(draft.paidBy) ? draft.paidBy : choices[0] ?? 0;
  const rawSplit = draft.split.filter((i) => choices.includes(i));
  const split = rawSplit.length ? rawSplit : everyone;
  const date = draft.date || today;
  const dateOk = isISO(date) && date >= '2000-01-01' && date <= '2100-01-01';
  const typedAmount = parseAmount(draft.amount, draft.currency);
  const amount = typedAmount ?? 0;
  const amountOk = amount > 0 && amount < 10_000_000;
  /** a problem shows once the user leaves the box, not while "4,800" is still half typed */
  const [amountLeft, setAmountLeft] = useState(false);
  /** Add was pressed with something missing: each field then says what it needs, until the cost is added */
  const [tried, setTried] = useState(false);
  const dateRef = useRef<HTMLInputElement>(null);
  const amountProblem = !draft.amount.trim() || amountOk ? ''
    : typedAmount === null ? `“${draft.amount.trim()}” does not read as an amount in ${draft.currency}. Write it like ${draft.currency === 'JPY' ? '4,800' : '48.50'}, or change the currency.`
      : amount <= 0 ? 'The amount must be more than 0.' : 'The amount must be under 10,000,000.';
  const ok = !!draft.what.trim() && amountOk && dateOk;
  const bal = balances(w);
  const [adding, setAdding] = useState(false);
  const [rateNote, setRateNote] = useState('');
  // costs that involve a traveller no longer in the trip are not settled; say so instead of hiding them
  const orphans = w.expenses.filter((e) => e.paidBy >= w.people.length || e.split.some((i) => i >= w.people.length));

  const myIndex = g ? members.findIndex((m) => m.id === g.me.id) : -1;
  const keptPayer = useRef(!!kept?.paidBy);
  useEffect(() => { if (keptPayer.current) { keptPayer.current = false; return; } if (myIndex >= 0) setDraft((d) => (d.id ? d : { ...d, paidBy: myIndex })); }, [myIndex]);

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
      triggerShake(); setAmountLeft(true); setTried(true);
      (!draft.what.trim() ? whatRef : !amountOk ? amountRef : dateRef).current?.focus();
      return;
    }
    setTried(false);
    const c = draft.currency, id = draft.id;
    const back = { ...blank, currency: c, paidBy: myIndex >= 0 ? myIndex : paidBy };
    // the same currency and day: the rate the cost was logged with still holds
    if (editing && editing.currency === c && editing.date === date && (c === 'AUD' || editing.fx)) {
      const fx = editing.amount === amount ? editing.fx : editing.fx && convert(amount, c, editing.fx.rate, editing.fx.on, editing.fx.live);
      save({ ...editing, what: draft.what.trim(), amount, paidBy, split, ...(fx ? { fx } : {}) });
      setDraft(back); setRateNote('');
      return;
    }
    // convert to AUD now, at that day's rate, and keep it with the cost; a day still to come uses the latest rate
    setAdding(true); setRateNote('');
    const live = c === 'AUD' ? null : await dayRate(c, date <= todayISO() ? date : undefined);
    setAdding(false);
    const rate = live?.rate ?? (w.rates[c] ?? 1) / (w.rates.AUD || DEFAULT_RATES.AUD);
    if (c !== 'AUD' && !live) setRateNote(`Could not get that day's ${c} rate, so this cost used the rate set below (1 ${c} = A$${rate.toFixed(c === 'JPY' ? 5 : 4)}).`);
    const ex: Expense = { id: id || `x-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, what: draft.what.trim(), amount, currency: c, paidBy, split, date,
      fx: convert(amount, c, rate, live?.on ?? date, !!live), ...(editing?.paid ? { paid: true } : {}) };
    save(ex);
    // the next cost is often on the same day, paid by the same person
    setDraft(id ? back : { ...draft, what: '', amount: '', paidBy });
  };
  /** put a new cost at the top, or a changed one back in its place */
  const save = (ex: Expense) => setW((cur) => ({ ...cur, expenses: cur.expenses.some((x) => x.id === ex.id) ? cur.expenses.map((x) => (x.id === ex.id ? ex : x)) : [ex, ...cur.expenses] }));
  const formRef = useRef<HTMLHeadingElement>(null);
  const edit = (e: Expense) => {
    setRateNote(''); setMarked(null); setTried(false);
    setDraft({ what: e.what, amount: String(e.amount), currency: e.currency, paidBy: e.paidBy, date: e.date, id: e.id,
      split: e.split.length === everyone.length && e.split.every((x) => everyone.includes(x)) ? [] : e.split });
    formRef.current?.focus({ preventScroll: true });
    formRef.current?.closest('.pane')?.scrollTo?.({ top: Math.max(0, formRef.current.offsetTop - 12) });
  };
  // the cost being changed was deleted, here or by a friend: what was typed stays, as a new cost
  const lostEdit = !!draft.id && !editing;
  useEffect(() => { if (lostEdit) { setDraft((d) => ({ ...d, id: '' })); setRateNote('That cost was deleted. Add it again here if you still want it.'); } }, [lostEdit]);

  const removeExpense = (e: Expense, index: number) => {
    setW({ ...w, expenses: w.expenses.filter((x) => x.id !== e.id) });
    setDeleted({ id: e.id, index, text: e.what, undo: () => setWNow.current((cur) => {
      if (cur.expenses.some((x) => x.id === e.id)) return cur;
      const next = [...cur.expenses];
      next.splice(Math.min(index, next.length), 0, e);
      return { ...cur, expenses: next };
    }) });
  };

  /** the repayment just marked, so it can be taken back; gone once it is no longer in the list */
  const [marked, setMarked] = useState<{ id: string; text: string } | null>(null);
  const [shownMarked, setShownMarked] = useState<typeof marked>(null);
  const undoMarkRef = useRef<HTMLButtonElement>(null);
  const markedOpen = !!marked && w.expenses.some((e) => e.id === marked.id);
  // the row's own button has just gone: keep keyboard users in place, on Undo
  useEffect(() => { if (marked) undoMarkRef.current?.focus({ preventScroll: true }); }, [marked]);
  const markPaid = (t: { from: number; to: number; cents: number }) => {
    const ex: Expense = { id: `x-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, what: `Paid back ${w.people[t.to]}`.slice(0, 120),
      amount: t.cents / 100, currency: 'AUD', paidBy: t.from, split: [t.to], date: today, paid: true };
    save(ex);
    const m = { id: ex.id, text: `Marked ${fmtAud(t.cents)} from ${w.people[t.from]} to ${w.people[t.to]} as paid` };
    setShownMarked(m); setMarked(m);
  };
  const undoMark = () => { if (marked) setW((cur) => ({ ...cur, expenses: cur.expenses.filter((x) => x.id !== marked.id) })); setMarked(null); };

  return (
    <div className="pad">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, paddingBottom: 12, borderBottom: '1px solid var(--line)' }}>
        <div>
          <div className="note">Total spent</div>
          <b className="money-total num"><RollingNumber value={spent(w)} format={fmtAud} /></b>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div className="note">{g ? `${everyone.length} ${everyone.length === 1 ? 'traveller' : 'travellers'}${guestCount ? ` (${guestCount} guests)` : ''}` : `${w.people.length} traveller${w.people.length > 1 ? 's' : ''}`}</div>
          {g && myIndex >= 0
            ? <div className="note">Your share <b className="num">{fmtAud(shareOf(w, myIndex))}</b></div>
            : w.people.length <= 4 && w.expenses.length > 0 && <div className="note">{w.people.map((p, i) => <span key={i}>{i ? ' · ' : ''}{p} <b className="num">{fmtAud(shareOf(w, i))}</b></span>)}</div>}
        </div>
      </div>

      <h2>Settle up</h2>
      <Expander open={markedOpen}>
        {shownMarked && (
          <div className="banner" role="status" style={{ marginTop: 0, marginBottom: 8 }}>
            <span>{shownMarked.text} · <button ref={undoMarkRef} className="linkbtn" onClick={undoMark}>Undo</button></span>
            <button className="xbtn" onClick={() => setMarked(null)} aria-label="Dismiss"><IX /></button>
          </div>
        )}
      </Expander>
      {orphans.length > 0 && <div className="notes" style={{ marginBottom: 8 }}><p>{orphans.length} cost{orphans.length > 1 ? 's' : ''} ({orphans.map((e) => e.what).join(', ')}) involve a traveller no longer in this trip and {orphans.length > 1 ? 'are' : 'is'} left out of settling. Raise the number of travellers in Settings to include {orphans.length > 1 ? 'them' : 'it'}.</p></div>}
      {settle(bal).length ? settle(bal).map((t, i) => (
        <div key={i} className="stop" style={{ gridTemplateColumns: '1fr auto auto' }}>
          <div className="n">{w.people[t.from]} pays {w.people[t.to]}</div>
          <div style={{ textAlign: 'right' }}><b>{fmtAud(t.cents)}</b></div>
          {/* paying someone back is kept as a cost the payer covers for that one person, marked as a repayment: it zeroes
              the row and shows in the list, and is not counted as spending */}
          <button type="button" className="chip" aria-label={`Mark ${w.people[t.from]} to ${w.people[t.to]}, ${fmtAud(t.cents)}, as paid`} onClick={() => markPaid(t)}>Mark paid</button>
        </div>
      )) : <div className="empty">{w.expenses.length ? 'Everyone is even' : 'Nothing to settle yet'}</div>}

      <h2 ref={formRef} tabIndex={-1} style={{ outline: 'none' }}>{editing ? `Change ${editing.what}` : 'Add a cost'}</h2>
      <div className={shaking ? 'shake' : ''}>
        <label className="fr"><span>What</span><input ref={whatRef} value={draft.what} maxLength={120} aria-invalid={tried && !draft.what.trim()} aria-describedby="cost-what-note" placeholder="Dinner in Omoide Yokocho" onChange={(e) => setDraft({ ...draft, what: e.target.value })} />
          <span id="cost-what-note" className="amount-note">{tried && !draft.what.trim() && <span className="note amount-problem" role="alert">Say what the cost was, like “Dinner”.</span>}</span></label>
        <div className="fr"><span>Amount</span><div className="two">
          <input ref={amountRef} inputMode="decimal" aria-label="Amount" value={draft.amount} placeholder="e.g. 4,800" aria-invalid={(amountLeft && !!amountProblem) || (tried && !amountOk)} aria-describedby="cost-amount-note"
            onChange={(e) => { setAmountLeft(false); setDraft({ ...draft, amount: e.target.value }); }} onBlur={() => setAmountLeft(true)} onKeyDown={(e) => { if (e.key === 'Enter') void add(); }} />
          <select aria-label="Currency" value={draft.currency} onChange={(e) => setDraft({ ...draft, currency: e.target.value as Currency })}><option>JPY</option><option>AUD</option><option>USD</option></select>
        </div>
          {/* the amount as the app reads it, so a slip shows before it is saved */}
          <div id="cost-amount-note" className="amount-note">
            {amountOk ? <span className="note"><b className="num">{draft.currency === 'JPY' ? fmtYen(amount) : draft.currency === 'AUD' ? fmtAud(amount * 100) : `US$${amount.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}</b>
              {draft.currency !== 'AUD' && <> · about <b className="num">{fmtAud(Math.round(amount * ((w.rates[draft.currency] ?? 1) / (w.rates.AUD || DEFAULT_RATES.AUD)) * 100))}</b></>}</span>
              : amountLeft && amountProblem ? <span className="note amount-problem" role="alert">{amountProblem}</span>
              : tried && !draft.amount.trim() ? <span className="note amount-problem" role="alert">Enter the amount.</span> : null}
          </div>
        </div>
      </div>
      <label className="fr"><span>Date</span><input ref={dateRef} type="date" value={date} aria-invalid={tried && !dateOk} aria-describedby="cost-date-note" onChange={(e) => setDraft({ ...draft, date: e.target.value })} />
        <span id="cost-date-note" className="amount-note">{tried && !dateOk && <span className="note amount-problem" role="alert">Pick a date.</span>}</span></label>
      <label className="fr"><span>Paid by</span><select value={paidBy} onChange={(e) => setDraft({ ...draft, paidBy: +e.target.value })}>{choices.map((i) => <option key={i} value={i}>{w.people[i]}</option>)}</select></label>
      <div className="fr"><span>Split with</span><div className="samples" style={{ margin: 0 }}>
        {choices.map((i) => { const p = w.people[i]; const on = split.includes(i); return (
          <button key={i} className="chip" aria-pressed={on} style={on ? { background: 'var(--ink)', color: '#fff', borderColor: 'var(--ink)' } : undefined}
            onClick={() => { const next = on ? split.filter((x) => x !== i) : [...split, i].sort(); setDraft({ ...draft, split: next.length === everyone.length && next.every((x) => everyone.includes(x)) ? [] : next }); }}>{p}</button>); })}
      </div></div>
      <button className="btn wide" data-wide="true" style={{ marginTop: 12 }} disabled={adding} onClick={() => void add()}>{adding ? 'Fetching rate…' : editing ? 'Save cost' : 'Add cost'}</button>
      {editing && <button type="button" className="ghost wide" style={{ marginTop: 8 }} onClick={() => { setDraft({ ...blank, paidBy: myIndex >= 0 ? myIndex : 0 }); setRateNote(''); }}>Cancel</button>}
      {rateNote && <p className="note" role="status">{rateNote}</p>}

      <h2>Costs</h2>
      {w.expenses.length || deleted ? withUndoLine(w.expenses, deleted, (e, i) => (
        <div key={e.id} className="stop" style={{ gridTemplateColumns: '1fr auto auto auto' }}>
          <div className="n">{e.what}<small>{fmtDay(e.date)} · {w.people[e.paidBy] ?? '?'} paid{isRepayment(e) ? <> {w.people[e.split[0]] ?? '?'} · repayment, not spending</> : <> · split {e.split.length === everyone.length && e.split.every((x) => everyone.includes(x)) ? 'between everyone' : e.split.map((x) => w.people[x]).join(', ')}</>}</small></div>
          <div style={{ textAlign: 'right' }}><b>{fmtAud(toCents(e, w.rates))}</b>{e.currency !== 'AUD' && <div className="note" title={e.fx ? `1 ${e.currency} = A$${e.fx.rate} (${e.fx.live ? 'published rate' : 'rate set in the app'}, ${e.fx.on})` : 'Converted at the rates set below'}>{e.currency === 'JPY' ? fmtYen(e.amount) : `US$${e.amount.toFixed(2)}`}</div>}</div>
          <button className="xbtn" aria-label={`Change ${e.what}`} title="Change" aria-pressed={draft.id === e.id} onClick={() => edit(e)}><IPen /></button>
          <button className="xbtn" aria-label={`Delete ${e.what}`} title="Delete" data-removes={e.id} onClick={() => removeExpense(e, i)}><IX /></button>
          {e.fx && e.currency !== 'AUD' && <div className="note cost-rate">{e.fx.live ? `Rate of ${fmtDay(e.fx.on.slice(0, 10)).replace(/^\w+,?\s*/, '')}` : 'Fallback rate for now. It updates when you are online.'}</div>}
        </div>
      ), (r) => <UndoLine key="undo" removed={r} onClose={() => setDeleted(null)} />) : <div className="empty">No costs logged</div>}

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
    <label className="fr"><span>1 {c} =</span><div className="rate-in">
      <input type="number" aria-label={`Yen for 1 ${c}`} min={0.01} step={0.1} value={text} onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur(); }} /><span>yen</span></div>
    </label>
  );
}
