import { useEffect, useRef, useState } from 'react';
import { Sheet } from '../ui/Sheet';
import { keepDraft, readDraft } from '../ui/drafts';
import { ICopy, ICheck, ILink } from '../ui/icons';
import { moneyLines } from './groupMoney';
import { fmtAud } from '../features/expenses/money';
import { activeMembers, adminsOf, COLOR_NAMES, guestName, memberColor, MEMBER_COLORS, type Envelope, type Member, type SharedState } from './changes';
import { deviceLink, isLoopback, newProfile, pickColor, reachableLink, serverAlive, serverLanUrl, type Group, type Profile } from './useGroup';
import { copyTextFallback } from '../utils/clipboard';
import { DatePoll } from '../features';
import type { ISODate, Trip } from '../types';
import { RestorePoints } from './RestorePoints';
import { onHostedSite } from '../hosted';
import { nameMatch } from './names';
import { netText } from '../netError';

/** One line per change for the activity list, in the words of the person who made it. */
export function describe(e: Envelope, s: SharedState): string {
  const who = s.members.find((m) => m.id === e.author)?.name ?? 'Someone';
  const place = (id: string) => s.trip.places.find((p) => p.id === id)?.name ?? 'a place that was later removed';
  const c = e.change;
  switch (c.kind) {
    case 'join': return `${who} joined`;
    case 'profile': return `${who} updated their profile`;
    case 'addPlace': return `${who} added ${c.place.name}`;
    case 'updatePlace': return `${who} edited ${c.place.name}`;
    case 'patchPlace': return `${who} edited ${place(c.id)}`;
    case 'move': return c.to === 'wish' ? `${who} moved ${place(c.id)} to the wishlist` : c.to === 'unplaced' ? `${who} moved ${place(c.id)} to did not fit` : `${who} moved ${place(c.id)} to ${dayName(s, c.to)}`;
    case 'removePlace': return `${who} removed a place`;
    case 'arrange': return c.bucket === 'wish' ? `${who} moved places to the wishlist` : c.bucket === 'unplaced' ? `${who} updated the did-not-fit list` : `${who} rearranged ${new Date(c.bucket + 'T00:00:00Z').toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })}`;
    case 'setDates': return `${who} changed the dates`;
    case 'meta': return metaText(who, c.patch);
    case 'addBookings': return `${who} added ${c.bookings.length > 1 ? `${c.bookings.length} bookings` : `a booking: ${c.bookings[0]?.title ?? ''}`}`;
    case 'removeBooking': return `${who} removed a booking`;
    case 'updateBooking': return `${who} changed ${c.booking.title}`;
    case 'vote': return c.on ? `${who} voted for ${place(c.placeId)}` : `${who} took back a vote`;
    case 'comment': return `${who} commented on ${place(c.comment.placeId)}`;
    case 'removeComment': return `${who} deleted a comment`;
    case 'addExpense': return c.expense.paid ? `${who} marked ${fmtAud(c.expense.amount * 100)} from ${payer(s, c.expense.paidBy)} to ${payer(s, c.expense.split[0])} as paid` : `${who} logged ${c.expense.what}`;
    case 'updateExpense': return `${who} changed the cost ${c.expense.what}`;
    case 'removeExpense': return `${who} deleted a cost`;
    case 'rates': return `${who} changed exchange rates`;
    case 'addTodo': return c.todo.back ? `${who} put "${c.todo.text}" back on the checklist` : `${who} added "${c.todo.text}" to the checklist`;
    case 'setTodo': return c.done ? `${who} ticked off a checklist item` : `${who} unticked a checklist item`;
    case 'removeTodo': return `${who} removed a checklist item`;
    case 'datePoll': return `${who} updated their available dates`;
    case 'dayLabel': return c.label ? `${who} named ${dayName(s, c.date)} "${c.label}"` : `${who} took the name off ${dayName(s, c.date)}`;
    case 'dayNote': return c.note ? `${who} wrote a note on ${dayName(s, c.date)}` : `${who} cleared the note on ${dayName(s, c.date)}`;
    case 'dayLock': return c.on ? `${who} locked ${dayName(s, c.date)} so Auto-Plan leaves it as it is` : `${who} unlocked ${dayName(s, c.date)} for Auto-Plan`;
    case 'dayStart': return c.at ? `${who} set ${dayName(s, c.date)} to start at ${c.at}` : `${who} set ${dayName(s, c.date)} back to the usual start`;
    case 'expenseFx': return ''; // a rate correction, not news
    case 'bookingWho': return `${who} changed who is on ${s.trip.bookings.find((b) => b.id === c.id)?.title ?? 'a flight'}`;
    case 'setAdmin': return c.on ? `${who} made ${memberName(s, c.id)} an admin` : `${who} took admin rights from ${memberName(s, c.id)}`;
    case 'removeMember': return `${who} removed ${memberName(s, c.id)} from the trip`;
    case 'guestName': return c.name ? `${who} named Guest ${c.id.slice(6)} "${c.name}"` : `${who} took the name off Guest ${c.id.slice(6)}`;
    case 'claimGuest': return `${who} took over the costs of ${s.guests?.[c.id]?.name ?? `Guest ${c.id.slice(6)}`}`;
  }
}

/** What a settings change did, in words. A change that only keeps the plan's own bookkeeping (a move marks the trip
 *  as hand-edited) says nothing: '' is left out of the activity list. */
function metaText(who: string, patch: Record<string, unknown>): string {
  if (patch.planned) return `${who} ran Auto-Plan`;
  const said: string[] = [];
  if ('name' in patch) said.push('renamed the trip');
  if ('travellers' in patch) said.push('changed the number of travellers');
  if ('weight' in patch) said.push('changed the trip pace');
  if ('base' in patch || 'dayBases' in patch) said.push('changed where days start');
  if ('cities' in patch) said.push('changed the city list');
  if ('dayStart' in patch) said.push(patch.dayStart ? `set days to start at ${patch.dayStart}` : 'set days back to start at 09:00');
  if ('notInterested' in patch) said.push('marked an idea not interested');
  return said.length ? `${who} ${said.join(' and ')}` : '';
}

/** "Day 2" for a date of the trip, else the date itself. */
const dayName = (s: SharedState, d: string) => {
  const n = Math.round((Date.parse(d + 'T00:00:00Z') - Date.parse(s.trip.start + 'T00:00:00Z')) / 86_400_000) + 1;
  return n >= 1 && d <= s.trip.end ? `Day ${n}` : new Date(d + 'T00:00:00Z').toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
};

/** Activity lines, newest first. A run of moves by one person (Auto-Plan sends one per place) becomes one line. */
export function activityLines(s: SharedState, max = 12): { id: string; author: string; text: string; at: string }[] {
  const out: { id: string; author: string; text: string; at: string; moves?: Set<string>; plan?: number }[] = [];
  for (const e of [...s.recent].reverse()) {
    if (e.author === 'email' && e.change.kind !== 'addBookings') continue;
    const prev = out[out.length - 1];
    const text = describe(e, s);
    if (!text) continue;
    // the moves an Auto-Plan makes arrive with it: they are part of "ran Auto-Plan", not a second line
    if (prev?.plan !== undefined && prev.author === e.author && e.change.kind === 'move' && Math.abs(prev.plan - Date.parse(e.at)) < 3000) continue;
    if (prev && prev.author === e.author && e.change.kind === 'move' && prev.moves) {
      // count places, not changes: the same place moved twice is one place
      prev.moves.add(e.change.id);
      const who = s.members.find((m) => m.id === e.author)?.name ?? 'Someone';
      // many places moved in the same moment is a re-plan, not hands at work
      if (prev.moves.size >= 3 && Math.abs(Date.parse(prev.at) - Date.parse(e.at)) < 3000) prev.text = `${who} re-planned the days`;
      else if (prev.moves.size > 1) prev.text = `${who} moved ${prev.moves.size} places`;
      continue;
    }
    if (prev && prev.author === e.author && prev.text === text) continue;
    const ranPlan = e.change.kind === 'meta' && !!e.change.patch.planned;
    out.push({ id: e.id, author: e.author, text, at: e.at, moves: e.change.kind === 'move' ? new Set([e.change.id]) : undefined, ...(ranPlan ? { plan: Date.parse(e.at) } : {}) });
    if (out.length > max) break;
  }
  return out.slice(0, max).map(({ moves: _m, plan: _p, ...line }) => line);
}

/** who paid or was paid: a member, or a traveller not in the app */
const payer = (s: SharedState, id: string) => (id.startsWith('guest-') ? guestName(s, id) : memberName(s, id));
const memberName = (s: SharedState, id: string) => s.members.find((m) => m.id === id)?.name ?? 'someone';

const ago = (iso: string) => {
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  return s < 60 ? 'just now' : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} d ago`;
};

export function Avatar({ m, size = 26, me = false }: { m: Pick<Member, 'name' | 'color'>; size?: number; me?: boolean }) {
  const initials = m.name.trim().split(/\s+/).map((w) => w[0]).join('').slice(0, size < 22 ? 1 : 2).toUpperCase() || '?';
  return <span className="avatar" title={me ? `${m.name} (you)` : m.name} style={{ width: size, height: size, background: memberColor(m.color), fontSize: Math.max(11, size * 0.4) }}>{initials}</span>;
}

export function ProfileFields({ name, color, taken, onName, onColor }: { name: string; color: string; taken: string[]; onName: (v: string) => void; onColor: (c: string) => void }) {
  const mine = memberColor(color), used = taken.map(memberColor);
  return (
    <>
      <label className="fr"><span>Your name</span><input value={name} maxLength={40} autoComplete="nickname" placeholder="What friends call you" onChange={(e) => onName(e.target.value)} /></label>
      <div className="fr"><span>Colour</span>
        <div className="swatches" role="radiogroup" aria-label="Your colour">
          {MEMBER_COLORS.map((c) => (
            <button key={c} type="button" role="radio" aria-checked={mine === c} aria-label={`${COLOR_NAMES[c] ?? 'Colour'}${used.includes(c) ? ', taken by a friend' : ''}`}
              className={`swatch ${mine === c ? 'on' : ''} ${used.includes(c) ? 'taken' : ''}`} style={{ background: c }} onClick={() => onColor(c)} />
          ))}
        </div>
      </div>
    </>
  );
}

interface Props {
  open?: boolean; onClose: () => void;
  group: Group | null; me: Profile | null;
  appUrl: string; defaultServer: string;
  onStart: (serverUrl: string, p: Profile) => Promise<void>;
  onRename: (p: Profile) => void;
  onApplyDates?: (start: ISODate, end: ISODate) => void;
  /** put the trip back to an earlier version; `when` names it */
  onRestore?: (old: Trip, when: string) => void;
}

export function GroupSheet({ open = true, onClose, group, me, appUrl, defaultServer, onStart, onRename, onApplyDates, onRestore }: Props) {
  const [name, setName] = useState(me?.name || (group ? '' : readDraft<string>('group-name') ?? ''));
  const [color, setColor] = useState(me?.color ?? MEMBER_COLORS[0]);
  const [server, setServer] = useState(group?.session.serverUrl ?? defaultServer);
  const [alive, setAlive] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  /** yes: copied. manual: this browser would not copy, so the link is selected for the user to copy. */
  const [copied, setCopied] = useState<'' | 'yes' | 'manual'>('');
  const [deviceCopied, setDeviceCopied] = useState<'' | 'yes' | 'manual'>('');
  const [leaving, setLeaving] = useState(false);
  /** the member an admin is about to remove: asked once before it happens */
  const [removing, setRemoving] = useState<string | null>(null);
  /** an admin making a new link: asked once, then busy, then done (the old link no longer works) */
  const [relink, setRelink] = useState<'' | 'ask' | 'busy' | 'done'>('');
  const [relinkErr, setRelinkErr] = useState('');
  const linkRef = useRef<HTMLInputElement>(null);
  const hosted = onHostedSite();
  /** the trip server's Wi-Fi address, for links made on this computer's own address */
  const [lanUrl, setLanUrl] = useState('');
  // before a group exists, ask the server being offered; after, the group's own server
  const groupServer = group?.session.serverUrl ?? '';
  const deviceRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (group) return;
    let live = true; setAlive(null);
    const t = setTimeout(() => serverAlive(server).then((a) => live && setAlive(a)), 300);
    return () => { live = false; clearTimeout(t); };
  }, [server, group]);
  useEffect(() => {
    const ask = groupServer || (alive ? server : '');
    if (!ask) return;
    let live = true;
    serverLanUrl(ask).then((u) => { if (live) setLanUrl(u); });
    return () => { live = false; };
  }, [groupServer, appUrl, alive, server]);

  if (!group) {
    return (
      <Sheet open={open} title="Plan with friends" onClose={onClose}
        foot={<button className="btn" disabled={!name.trim() || busy || alive === false} onClick={async () => {
          setBusy(true); setErr('');
          try { await onStart(server, me && me.name === name.trim() && me.color === color ? me : { ...(me ?? newProfile(name, color)), name: name.trim(), color }); }
          catch (e) { setErr(netText(e)); } finally { setBusy(false); }
        }}>{busy ? 'Starting…' : 'Start and get a link'}</button>}>
        <div className="pad">
          <ProfileFields name={name} color={color} taken={[]} onName={(n) => { setName(n); keepDraft('group-name', n || undefined); }} onColor={setColor} />
          {hosted ? alive === false && <p className="note" role="status" style={{ color: 'var(--err)' }}>Can't reach the site right now. Try again in a moment.</p> : <>
          {/* someone running the app at home sees whether friends can reach it; the address itself is under Advanced */}
          <p className={`note ${alive && (lanUrl || !isLoopback(server)) ? 'ok-note' : ''}`} role="status">
            {alive === null ? 'Checking the connection…'
              : !alive ? 'The trip server is not answering. Start it on the computer that hosts the trip.'
              : isLoopback(server)
                ? (lanUrl ? `Ready. Friends get a link that works ${lanUrl.startsWith('https:') ? 'anywhere' : 'on the same Wi-Fi'}.` : 'For now the link only opens on this computer. How to share it with friends is under Advanced.')
                : 'Ready.'}
          </p>
          <details className="advanced" open={alive === false || undefined}>
            <summary>Advanced</summary>
            <label className="fr"><span>Server</span><input value={server} spellCheck={false} onChange={(e) => setServer(e.target.value)} /></label>
            {isLoopback(server) && !lanUrl && <p className="note">Start the server with npm run friends (same Wi-Fi) or npm run anywhere (any connection) so friends can open your link.</p>}
          </details>
          </>}
          {err && <div className="notes"><p>{err}</p></div>}
          <p className="note" style={{ marginTop: 10 }}>Anyone with the link can edit this trip.</p>
        </div>
      </Sheet>
    );
  }

  const link = reachableLink(appUrl, group.session, lanUrl);
  const localOnly = isLoopback(link);
  const people = activeMembers(group.state);
  const admins = adminsOf(group.state);
  const iAmAdmin = admins.includes(group.me.id);
  const recent = activityLines(group.state);
  const myDeviceLink = group.session.token ? deviceLink(appUrl, group.session, group.me.id, group.session.token, lanUrl) : '';
  /** Share on a phone's share sheet when there is one; else copy. Plain http (a Wi-Fi address) has neither
   *  navigator.share nor navigator.clipboard, so copy falls back to the old copy command, and if even that
   *  is refused the link is selected and the user is told to copy it. */
  const shareOrCopy = async (url: string, title: string, input: HTMLInputElement | null, set: (v: '' | 'yes' | 'manual') => void, mayShare: boolean) => {
    if (mayShare && navigator.share && matchMedia('(pointer: coarse)').matches) {
      try { await navigator.share({ title, url }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; }
    }
    if (await copyTextFallback(url)) { set('yes'); setTimeout(() => set(''), 1800); return; }
    set('manual'); input?.focus(); input?.select();
  };
  return (
    <Sheet open={open} eyebrow={(group?.state.trip.travellers ?? 0) > people.length ? `${people.length} of ${group!.state.trip.travellers} travellers have joined` : `${people.length} ${people.length === 1 ? 'person' : 'people'} in this trip`} title="Plan with friends" onClose={onClose}>
      <div className="pad">
        <div className="sharebox">
          <ILink />
          <input ref={linkRef} readOnly value={link} aria-label="Share link" onFocus={(e) => e.currentTarget.select()} />
          <button className="ghost" style={{ minWidth: 84 }} onClick={() => shareOrCopy(link, `Join our trip: ${group.state.trip.name}`, linkRef.current, setCopied, true)}>
            <span className={`swap ${copied === 'yes' ? 'done' : ''}`}><span className="swap-a"><ICopy /></span><span className="swap-b"><ICheck /></span></span>
            <span>{copied === 'yes' ? 'Copied' : 'Share'}</span>
          </button>
        </div>
        {copied === 'manual' && <p className="note" role="status" style={{ color: 'var(--err)' }}>This browser would not copy the link. Press and hold the link above, then choose Copy.</p>}
        <p className="note">{localOnly
          ? 'For now this link only opens on this computer. How to share it with friends is under Advanced.'
          : `Anyone with this link can see and edit the trip.${hosted ? '' : ' Keep the trip server running while you plan.'}`}</p>
        {localOnly && <details className="advanced"><summary>Advanced</summary><p className="note">Start the app with npm run friends (same Wi-Fi) or npm run anywhere (any connection), then open Plan with friends again.</p></details>}
        {!group.online && <div className="notes"><p>Can't reach {hosted ? 'the site' : 'the trip server'}. Your changes are kept on this device and sent when it is back{group.pending ? ` (${group.pending} waiting)` : ''}.</p></div>}

        <h2>People</h2>
        <ul className="members">
          {people.map((m) => {
            const isAdmin = admins.includes(m.id), isMe = m.id === group.me.id;
            return (
              <li key={m.id}>
                <Avatar m={m} me={isMe} />
                <span>{m.name}{isMe && <span className="note"> (you)</span>}{isAdmin && <span className="role-badge">Admin</span>}</span>
                {iAmAdmin && !isMe ? (
                  <span className="member-acts">
                    {isAdmin
                      ? <button type="button" className="linkbtn" onClick={() => group.act({ kind: 'setAdmin', id: m.id, on: false })}>Remove admin</button>
                      : <button type="button" className="linkbtn" onClick={() => group.act({ kind: 'setAdmin', id: m.id, on: true })}>Make admin</button>}
                    {removing === m.id
                      ? <>{moneyLines(group.state, m.id, false).map((l) => <span key={l} className="note" style={{ color: 'var(--err)' }}>{l}. Settle up first?</span>)}
                          <button type="button" className="linkbtn" style={{ color: 'var(--err)' }} onClick={() => { group.act({ kind: 'removeMember', id: m.id }); setRemoving(null); }}>Remove {m.name}?</button>
                          <button type="button" className="linkbtn" onClick={() => setRemoving(null)}>Keep</button></>
                      : <button type="button" className="linkbtn" style={{ color: 'var(--err)' }} onClick={() => setRemoving(m.id)}>Remove</button>}
                  </span>
                ) : <span className="note">joined {ago(m.joinedAt)}</span>}
              </li>
            );
          })}
        </ul>
        {iAmAdmin && people.length > 1 && <p className="note">As an admin you can make others admins, or remove someone from the trip. Removed people keep nothing but their past costs, which still count when settling up. To keep someone out for good, remove them, then make a new link.</p>}
        {iAmAdmin && (
          <div className="relink">
            {relink === 'ask' || relink === 'busy' ? (
              <>
                <p className="note">The link above will stop working. Everyone in the trip moves to the new link on their own. People you removed, and anyone else with the old link, can't open the trip with it. Send the new link to anyone who hasn't joined yet.</p>
                <button type="button" className="linkbtn" style={{ color: 'var(--err)' }} disabled={relink === 'busy'} onClick={async () => {
                  setRelink('busy'); setRelinkErr('');
                  try { await group.newLink(); setRelink('done'); } catch (e) { setRelinkErr(netText(e)); setRelink('ask'); }
                }}>{relink === 'busy' ? 'Making a new link…' : 'Make a new link'}</button>
                <button type="button" className="linkbtn" disabled={relink === 'busy'} onClick={() => { setRelink(''); setRelinkErr(''); }}>Keep this link</button>
              </>
            ) : (
              <button type="button" className="linkbtn" onClick={() => setRelink('ask')}>Make a new link…</button>
            )}
            {relink === 'done' && <p className="note ok-note" role="status">New link made. The old one no longer opens this trip.</p>}
            {relinkErr && <p className="note" role="alert" style={{ color: 'var(--err)' }}>{relinkErr}</p>}
          </div>
        )}

        {DatePoll && (
          <DatePoll
            start={group.state.trip.start}
            end={group.state.trip.end}
            meId={group.me.id}
            members={people}
            trip={group.state.trip}
            poll={group.state.datePoll ?? {}}
            onVote={(dates) => group.act({ kind: 'datePoll', dates })}
            onApplyDates={(start, end) => { onApplyDates?.(start, end); }}
          />
        )}

        <h2>You</h2>
        <ProfileFields name={name || group.me.name} color={color} taken={people.filter((m) => m.id !== group.me.id).map((m) => m.color)} onName={setName} onColor={setColor} />
        {(name.trim() && (name.trim() !== group.me.name || color !== group.me.color)) && <button className="ghost" onClick={() => onRename({ ...group.me, name: name.trim(), color })}>Save my profile</button>}
        {myDeviceLink && (
          <>
            <p className="note" style={{ marginTop: 12 }}>On your phone and your laptop? Open this link on your other device to be the same person there, so your comments and costs stay yours. It works like a key: keep it to yourself.</p>
            <div className="sharebox">
              <ILink />
              <input ref={deviceRef} readOnly value={myDeviceLink} aria-label="Your link for another device" onFocus={(e) => e.currentTarget.select()} />
              <button className="ghost" style={{ minWidth: 84 }} onClick={() => shareOrCopy(myDeviceLink, `${group.state.trip.name}: me on another device`, deviceRef.current, setDeviceCopied, false)}>
                <span className={`swap ${deviceCopied === 'yes' ? 'done' : ''}`}><span className="swap-a"><ICopy /></span><span className="swap-b"><ICheck /></span></span>
                <span>{deviceCopied === 'yes' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            {deviceCopied === 'manual' && <p className="note" role="status" style={{ color: 'var(--err)' }}>This browser would not copy the link. Press and hold it, then choose Copy.</p>}
          </>
        )}

        <h2>Recent changes</h2>
        {recent.length ? (
          <ul className="activity">
            {recent.map((e) => { const m = group.state.members.find((x) => x.id === e.author); return (
              <li key={e.id}><span className="dot" style={{ background: m ? memberColor(m.color) : '#999' }} /><span>{e.text}</span><span className="note">{ago(e.at)}</span></li>
            ); })}
          </ul>
        ) : <p className="empty">Nothing yet.</p>}

        {iAmAdmin && onRestore && <RestorePoints group={group} onRestore={onRestore} />}

        <h2>Leave</h2>
        {leaving ? (
          <div className="samples"><span className="note">Stop syncing on this device? Your own trip from before you joined comes back. Friends keep the group trip.</span>
            <button className="ghost" onClick={() => setLeaving(false)}>Cancel</button>
            <button className="btn" style={{ background: 'var(--err)' }} onClick={() => { if (group.leave()) onClose(); }}>Leave the group</button></div>
        ) : <button className="ghost" onClick={() => setLeaving(true)}>Leave this group trip</button>}
      </div>
    </Sheet>
  );
}

/** Opened from a share link: make a profile and join. A link that cannot open says why, in place of the form.
 *  A device link (#me=…) joins as that person, with no form at all. */
export function JoinSheet({ open = true, preview, me, onJoin, onClose, onRetry, error, asMember }: {
  open?: boolean; preview: SharedState | null; me: Profile | null; onJoin: (p: Profile) => Promise<void>; onClose: () => void;
  onRetry?: () => void; error: string; asMember?: string;
}) {
  const people = preview ? activeMembers(preview) : [];
  const taken = people.map((m) => memberColor(m.color));
  const removedSelf = !!(asMember && preview?.removed?.includes(asMember));
  const canReuseMe = !!(me && !preview?.removed?.includes(me.id));
  const [name, setName] = useState(me?.name ?? '');
  const [color, setColor] = useState(me?.color && !taken.includes(memberColor(me.color)) ? me.color : pickColor(taken));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => {
    if (!preview) return;
    const activeColors = activeMembers(preview).map((m) => memberColor(m.color));
    if (!me || preview.removed?.includes(me.id)) setColor((cur) => (activeColors.includes(memberColor(cur)) ? pickColor(activeColors) : cur));
  }, [preview, me]);
  // "Not you?" on a personal link: show the normal join form instead
  const [notMe, setNotMe] = useState(false);
  const self = asMember && !notMe ? people.find((m) => m.id === asMember) : undefined;
  const others = !self && name.trim() ? people.filter((m) => !canReuseMe || m.id !== me?.id) : [];
  const twin = others.find((m) => nameMatch(m.name, name) === 'same');
  /** "Kat" when Kate is already here: probably the same person on a second phone */
  const near = twin ? undefined : others.find((m) => nameMatch(m.name, name) === 'close');

  if (!preview && error) {
    return (
      <Sheet open={open} eyebrow="Trip link" title="This trip can't open" onClose={onClose}
        foot={<>{onRetry && <button className="ghost" onClick={onRetry}>Try again</button>}<button className="btn" onClick={onClose}>Open my own trip</button></>}>
        <div className="pad"><p style={{ marginTop: 0 }}>{error}</p></div>
      </Sheet>
    );
  }
  const go = async (p: Profile) => {
    setBusy(true); setErr('');
    try { await onJoin(p); onClose(); } catch (e) { setErr(netText(e, "you haven't joined yet")); } finally { setBusy(false); }
  };
  if (self) {
    return (
      // Escape or a stray tap must not throw the link away: on a phone it is the only way back into the trip
      <Sheet open={open} eyebrow="Your personal link" title={`Continue as ${self.name}`} onClose={onClose} dismissable={false}
        foot={<><button className="ghost" disabled={busy} onClick={() => setNotMe(true)}>Not you? Join as someone else</button><button className="btn" disabled={busy} onClick={() => go({ id: self.id, name: self.name, color: self.color })}>{busy ? 'Opening…' : `Continue as ${self.name}`}</button></>}>
        <div className="pad">
          <div className="invite"><Avatar m={self} size={32} /><p style={{ margin: 0 }}>This device joins <b>{preview!.trip.name}</b> as you, {self.name}. Your comments and costs stay as one person.</p></div>
          {(error || err) && <div className="notes"><p>{error || err}</p></div>}
        </div>
      </Sheet>
    );
  }
  return (
    <Sheet open={open} eyebrow="You're invited" title={preview ? `Join ${preview.trip.name}` : 'Opening the trip…'} onClose={onClose} dismissable={false}
      foot={<><button className="ghost" disabled={busy} onClick={onClose}>Not now, open my own trip</button><button className="btn" disabled={!preview || !name.trim() || busy} onClick={() => go(canReuseMe ? { ...me!, name: name.trim(), color } : newProfile(name, color))}>{busy ? 'Joining…' : twin ? `Join as a second ${name.trim()}` : near ? `I'm not ${near.name}: join` : 'Join the trip'}</button></>}>
      <div className="pad">
        {preview && (
          <div className="invite">
            <div className="stack">{people.slice(0, 5).map((m) => <Avatar key={m.id} m={m} size={32} />)}</div>
            <p style={{ margin: 0 }}>{people.map((m) => m.name).join(', ')} {people.length === 1 ? 'is' : 'are'} planning <b>{preview.trip.name}</b>, {preview.trip.places.length} places.</p>
          </div>
        )}
        {removedSelf && <div className="notes"><p>This personal link belonged to a member who was removed from this trip. You can still join below as someone new.</p></div>}
        {(error || err) && <div className="notes"><p>{error || err}</p></div>}
        <ProfileFields name={name} color={color} taken={taken} onName={setName} onColor={setColor} />
        {(twin || near) && <div className="notes" role="status"><p><b>{near ? `Are you ${near.name}? ${near.name}` : twin!.name} is already in this trip.</b> If that's you, don't join again: you'd become two people, and costs and comments would split between you. On the phone or computer you joined from, open Plan with friends and copy your link for another device, then open it here. If you're someone else, use a name friends can tell apart.</p></div>}
        <p className="note">Your name and colour show next to the places you add, your comments and your costs. The app keeps nothing else about you. Your own trip on this device is kept and comes back if you leave.</p>
      </div>
    </Sheet>
  );
}
