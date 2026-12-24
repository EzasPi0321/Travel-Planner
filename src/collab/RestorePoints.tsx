// Admins can put the group's trip back to how it was: the server keeps the trip as it was before a change, at most
// every ten minutes. Bringing one back is an ordinary edit, so everyone sees it and it can be undone too.
import { useState } from 'react';
import { fmtDay } from '../dates';
import type { Trip } from '../types';
import type { Group, RestorePoint } from './useGroup';

const dayOf = (t: Trip) => new Map(Object.entries(t.days).flatMap(([d, ids]) => ids.map((id) => [id, d] as const)));
const some = (names: string[], most = 4) => (names.length > most ? `${names.slice(0, most).join(', ')} and ${names.length - most} more` : names.join(', '));

/** What bringing `old` back would change in the trip as it is `now`, one line each; empty when they are the same. */
export function whatComesBack(now: Trip, old: Trip): string[] {
  const out: string[] = [];
  const inNow = new Set(now.places.map((p) => p.id)), inOld = new Set(old.places.map((p) => p.id));
  if (now.start !== old.start || now.end !== old.end) out.push(`Dates go back to ${fmtDay(old.start)} – ${fmtDay(old.end)}.`);
  const back = old.places.filter((p) => !inNow.has(p.id)).map((p) => p.name), gone = now.places.filter((p) => !inOld.has(p.id)).map((p) => p.name);
  if (back.length) out.push(`${back.length} removed ${back.length === 1 ? 'stop comes' : 'stops come'} back: ${some(back)}.`);
  if (gone.length) out.push(`${gone.length} ${gone.length === 1 ? 'stop' : 'stops'} added since then ${gone.length === 1 ? 'is' : 'are'} removed: ${some(gone)}.`);
  const a = dayOf(now), b = dayOf(old);
  const moved = old.places.filter((p) => inNow.has(p.id) && a.get(p.id) !== b.get(p.id)).map((p) => p.name);
  if (moved.length) out.push(`${moved.length} ${moved.length === 1 ? 'stop goes' : 'stops go'} back to ${moved.length === 1 ? 'its' : 'their'} old day: ${some(moved)}.`);
  const text = (x: unknown) => JSON.stringify(x);
  const was = new Map(now.places.map((p) => [p.id, text(p)]));
  const edited = old.places.filter((p) => inNow.has(p.id) && was.get(p.id) !== text(p)).map((p) => p.name);
  if (edited.length) out.push(`${edited.length} ${edited.length === 1 ? 'stop gets' : 'stops get'} ${edited.length === 1 ? 'its' : 'their'} old details back: ${some(edited)}.`);
  const nb = new Map(now.bookings.map((x) => [x.id, text(x)])), ob = new Set(old.bookings.map((x) => x.id));
  const bBack = old.bookings.filter((x) => !nb.has(x.id)).map((x) => x.title), bGone = now.bookings.filter((x) => !ob.has(x.id)).map((x) => x.title);
  const bEdit = old.bookings.filter((x) => nb.has(x.id) && nb.get(x.id) !== text(x)).map((x) => x.title);
  if (bBack.length) out.push(`${bBack.length === 1 ? 'A removed booking comes' : `${bBack.length} removed bookings come`} back: ${some(bBack)}.`);
  if (bGone.length) out.push(`${bGone.length === 1 ? 'A booking' : `${bGone.length} bookings`} added since then ${bGone.length === 1 ? 'is' : 'are'} removed: ${some(bGone)}.`);
  if (bEdit.length) out.push(`${bEdit.length === 1 ? 'A booking gets its' : `${bEdit.length} bookings get their`} old details back: ${some(bEdit)}.`);
  const days = new Set([...Object.keys(now.days), ...Object.keys(old.days)]);
  const order = [...days].filter((d) => { const x = (now.days[d] ?? []).filter((id) => b.get(id) === d), y = (old.days[d] ?? []).filter((id) => a.get(id) === d); return text(x) !== text(y); });
  if (order.length) out.push(`The order of stops changes on ${some(order.map(fmtDay))}.`);
  const notes = (t: Trip) => text([t.dayNotes ?? {}, t.dayLabels ?? {}, t.dayStarts ?? {}, t.lockedDays ?? {}].map((x) => Object.entries(x).sort()));
  if (notes(now) !== notes(old)) out.push('Day names, notes, start times and locks go back too.');
  if (now.name !== old.name) out.push(`The trip is called ${old.name} again.`);
  return out;
}

const when = (iso: string) => new Date(iso).toLocaleString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

export function RestorePoints({ group, onRestore }: { group: Group; onRestore: (old: Trip, when: string) => void }) {
  const [points, setPoints] = useState<RestorePoint[] | null>(null);
  const [picked, setPicked] = useState<{ version: number; at: string; trip: Trip } | null>(null);
  const [busy, setBusy] = useState<number | 'list' | null>(null);
  const [err, setErr] = useState('');
  const ask = async (what: number | 'list', f: () => Promise<void>) => {
    setBusy(what); setErr('');
    try { await f(); } catch (e) {
      const m = (e as Error).message;
      setErr(/fetch|network|timed? ?out|abort/i.test(m) ? "Can't reach the trip server right now. Try again in a moment." : m);
    } finally { setBusy(null); }
  };
  const show = () => ask('list', async () => setPoints(await group.history()));
  const changes = picked ? whatComesBack(group.state.trip, picked.trip) : [];
  return (
    <>
      <h2>Earlier versions</h2>
      {!points ? (
        <>
          <p className="note">If something went wrong, you can put the trip back to how it was. Only admins see this.</p>
          <button type="button" className="ghost" disabled={busy === 'list'} onClick={() => void show()}>{busy === 'list' ? 'Loading…' : 'See earlier versions'}</button>
        </>
      ) : points.length ? (
        <ul className="versions">
          {points.map((p) => (
            <li key={p.version}>
              <span><b>{when(p.at)}</b><small className="note">{fmtDay(p.start)} – {fmtDay(p.end)} · {p.planned} of {p.places} stops on days · {p.bookings} {p.bookings === 1 ? 'booking' : 'bookings'}</small></span>
              <button type="button" className="linkbtn" aria-expanded={picked?.version === p.version} disabled={busy !== null}
                onClick={() => { if (picked?.version === p.version) { setPicked(null); return; } void ask(p.version, async () => setPicked({ version: p.version, at: p.at, trip: await group.versionTrip(p.version) })); }}>
                {busy === p.version ? 'Loading…' : picked?.version === p.version ? 'Close' : 'Look'}
              </button>
              {picked?.version === p.version && (
                <div className="version-look">
                  {changes.length ? <>
                    <p className="note">Bringing this version back changes the trip for everyone:</p>
                    <ul>{changes.map((c) => <li key={c}>{c}</li>)}</ul>
                    <p className="note">Costs and comments stay as they are.</p>
                    <button type="button" className="btn" onClick={() => onRestore(picked.trip, when(p.at))}>Bring this version back</button>
                  </> : <p className="note">This version is the same as the trip now.</p>}
                </div>
              )}
            </li>
          ))}
        </ul>
      ) : <p className="empty">No earlier versions yet. The server keeps one when the trip changes.</p>}
      {err && <p className="note" role="alert" style={{ color: 'var(--err)' }}>{err}</p>}
    </>
  );
}
