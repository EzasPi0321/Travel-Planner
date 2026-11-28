import { useEffect, useState } from 'react';
import { Sheet } from '../ui/Sheet';
import { ICopy, ICheck, ILink } from '../ui/icons';
import { MEMBER_COLORS, type Envelope, type Member, type SharedState } from './changes';
import { newProfile, pickColor, serverAlive, shareLink, type Group, type Profile } from './useGroup';
import { DatePoll } from '../features';
import type { ISODate } from '../types';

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
    case 'move': return c.to === 'wish' ? `${who} moved places to the wishlist` : c.to === 'unplaced' ? `${who} updated the did-not-fit list` : `${who} rearranged the days`;
    case 'removePlace': return `${who} removed a place`;
    case 'arrange': return c.bucket === 'wish' ? `${who} moved places to the wishlist` : c.bucket === 'unplaced' ? `${who} updated the did-not-fit list` : `${who} rearranged ${new Date(c.bucket + 'T00:00:00Z').toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })}`;
    case 'setDates': return `${who} changed the dates`;
    case 'meta': return c.patch.planned ? `${who} ran Auto-Plan` : `${who} changed trip settings`;
    case 'addBookings': return `${who} added ${c.bookings.length > 1 ? `${c.bookings.length} bookings` : `a booking: ${c.bookings[0]?.title ?? ''}`}`;
    case 'removeBooking': return `${who} removed a booking`;
    case 'vote': return c.on ? `${who} voted for ${place(c.placeId)}` : `${who} took back a vote`;
    case 'comment': return `${who} commented on ${place(c.comment.placeId)}`;
    case 'removeComment': return `${who} deleted a comment`;
    case 'addExpense': return `${who} logged ${c.expense.what}`;
    case 'removeExpense': return `${who} deleted a cost`;
    case 'rates': return `${who} changed exchange rates`;
    case 'addTodo': return `${who} added "${c.todo.text}" to the checklist`;
    case 'setTodo': return c.done ? `${who} ticked off a checklist item` : `${who} unticked a checklist item`;
    case 'removeTodo': return `${who} removed a checklist item`;
    case 'datePoll': return `${who} updated their available dates`;
  }
}

const ago = (iso: string) => {
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  return s < 60 ? 'just now' : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} d ago`;
};

export function Avatar({ m, size = 26, me = false }: { m: Pick<Member, 'name' | 'color'>; size?: number; me?: boolean }) {
  const initials = m.name.trim().split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase() || '?';
  return <span className="avatar" title={me ? `${m.name} (you)` : m.name} style={{ width: size, height: size, background: m.color, fontSize: size * 0.4 }}>{initials}</span>;
}

export function ProfileFields({ name, color, taken, onName, onColor }: { name: string; color: string; taken: string[]; onName: (v: string) => void; onColor: (c: string) => void }) {
  return (
    <>
      <label className="fr"><span>Your name</span><input value={name} maxLength={40} autoComplete="nickname" placeholder="What friends call you" onChange={(e) => onName(e.target.value)} /></label>
      <div className="fr"><span>Colour</span>
        <div className="swatches" role="radiogroup" aria-label="Your colour">
          {MEMBER_COLORS.map((c) => (
            <button key={c} type="button" role="radio" aria-checked={color === c} aria-label={`Colour ${c}${taken.includes(c) ? ', taken by a friend' : ''}`}
              className={`swatch ${color === c ? 'on' : ''} ${taken.includes(c) ? 'taken' : ''}`} style={{ background: c }} onClick={() => onColor(c)} />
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
}

export function GroupSheet({ open = true, onClose, group, me, appUrl, defaultServer, onStart, onRename, onApplyDates }: Props) {
  const [name, setName] = useState(me?.name ?? '');
  const [color, setColor] = useState(me?.color ?? MEMBER_COLORS[0]);
  const [server, setServer] = useState(group?.session.serverUrl ?? defaultServer);
  const [alive, setAlive] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [copied, setCopied] = useState(false);
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    if (group) return;
    let live = true; setAlive(null);
    const t = setTimeout(() => serverAlive(server).then((a) => live && setAlive(a)), 300);
    return () => { live = false; clearTimeout(t); };
  }, [server, group]);

  if (!group) {
    return (
      <Sheet open={open} eyebrow="Plan with friends" title="Start a group trip" onClose={onClose}
        foot={<button className="btn" disabled={!name.trim() || busy || alive === false} onClick={async () => {
          setBusy(true); setErr('');
          try { await onStart(server, me && me.name === name.trim() && me.color === color ? me : { ...(me ?? newProfile(name, color)), name: name.trim(), color }); }
          catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
        }}>{busy ? 'Starting…' : 'Start and get a link'}</button>}>
        <div className="pad">
          <p className="note" style={{ marginTop: 0 }}>Friends who open your link see this trip, add places, vote and log costs. Every change shows who made it.</p>
          <ProfileFields name={name} color={color} taken={[]} onName={setName} onColor={setColor} />
          <label className="fr"><span>Server</span><input value={server} spellCheck={false} onChange={(e) => setServer(e.target.value)} /></label>
          <p className={`note ${alive && !/^https?:\/\/(localhost|127\.|\[::1\])/i.test(server) ? 'ok-note' : ''}`} role="status">
            {alive === null ? 'Checking the server…'
              : !alive ? 'No server answers at this address. Start the trip server on the computer that hosts the trip.'
              : /^https?:\/\/(localhost|127\.|\[::1\])/i.test(server) ? 'Server found, but this address only reaches this computer. Friends need its Wi-Fi address.'
              : 'Server found.'}
          </p>
          {err && <div className="notes"><p>{err}</p></div>}
          <p className="note" style={{ marginTop: 12 }}>Anyone with the link can see and edit this trip. Share it only with your travel group. The app keeps only your name and colour.</p>
        </div>
      </Sheet>
    );
  }

  const link = shareLink(appUrl, group.session);
  const localOnly = /^https?:\/\/(localhost|127\.|\[::1\])/i.test(link);
  const people = group.state.members.filter((m) => m.id !== 'email');
  // one line for a run of the same thing by the same person (Auto-Plan sends a move per place)
  const recent = [...group.state.recent].reverse().filter((e) => e.author !== 'email' || e.change.kind === 'addBookings')
    .filter((e, i, xs) => i === 0 || xs[i - 1].author !== e.author || describe(xs[i - 1], group.state) !== describe(e, group.state)).slice(0, 12);
  return (
    <Sheet open={open} eyebrow={`${people.length} ${people.length === 1 ? 'person' : 'people'} in this trip`} title="Plan with friends" onClose={onClose}>
      <div className="pad">
        <div className="sharebox">
          <ILink />
          <input readOnly value={link} aria-label="Share link" onFocus={(e) => e.currentTarget.select()} />
          <button className="ghost" onClick={async () => {
            try {
              if (navigator.share && matchMedia('(pointer: coarse)').matches) await navigator.share({ title: `Join our trip: ${group.state.trip.name}`, url: link });
              else { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 1800); }
            } catch { /* share cancelled */ }
          }}>{copied ? <><ICheck />Copied</> : <><ICopy />Share</>}</button>
        </div>
        <p className="note">{localOnly
          ? 'This link only opens on this computer. To invite friends, open the app at its Wi-Fi address and share from there.'
          : 'Anyone with this link can see and edit the trip. Keep the trip server running while you plan.'}</p>
        {!group.online && <div className="notes"><p>Can't reach the server. Your changes are kept on this device and sent when it is back{group.pending ? ` (${group.pending} waiting)` : ''}.</p></div>}

        <h2>People</h2>
        <ul className="members">
          {people.map((m) => (
            <li key={m.id}><Avatar m={m} me={m.id === group.me.id} /><span>{m.name}{m.id === group.me.id && <span className="note"> (you)</span>}</span><span className="note">joined {ago(m.joinedAt)}</span></li>
          ))}
        </ul>

        {DatePoll && (
          <DatePoll
            start={group.state.trip.start}
            end={group.state.trip.end}
            meId={group.me.id}
            members={people}
            places={group.state.trip.places}
            poll={group.state.datePoll ?? {}}
            onVote={(dates) => group.act({ kind: 'datePoll', dates })}
            onApplyDates={(start, end) => { onApplyDates?.(start, end); }}
          />
        )}

        <h2>You</h2>
        <ProfileFields name={name || group.me.name} color={color} taken={people.filter((m) => m.id !== group.me.id).map((m) => m.color)} onName={setName} onColor={setColor} />
        {(name.trim() && (name.trim() !== group.me.name || color !== group.me.color)) && <button className="ghost" onClick={() => onRename({ ...group.me, name: name.trim(), color })}>Save my profile</button>}

        <h2>Recent changes</h2>
        {recent.length ? (
          <ul className="activity">
            {recent.map((e) => { const m = group.state.members.find((x) => x.id === e.author); return (
              <li key={e.id}><span className="dot" style={{ background: m?.color ?? '#999' }} /><span>{describe(e, group.state)}</span><span className="note">{ago(e.at)}</span></li>
            ); })}
          </ul>
        ) : <p className="empty">Nothing yet.</p>}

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

/** Opened from a share link: make a profile and join. */
export function JoinSheet({ open = true, preview, me, onJoin, onClose, error }: { open?: boolean; preview: SharedState | null; me: Profile | null; onJoin: (p: Profile) => Promise<void>; onClose: () => void; error: string }) {
  const taken = (preview?.members ?? []).filter((m) => m.id !== 'email').map((m) => m.color);
  const [name, setName] = useState(me?.name ?? '');
  const [color, setColor] = useState(me?.color && !taken.includes(me.color) ? me.color : pickColor(taken));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => { if (!me && preview) setColor(pickColor(preview.members.filter((m) => m.id !== 'email').map((m) => m.color))); }, [preview, me]);
  const people = (preview?.members ?? []).filter((m) => m.id !== 'email');
  return (
    <Sheet open={open} eyebrow="You're invited" title={preview ? `Join ${preview.trip.name}` : 'Opening the trip…'} onClose={onClose}
      foot={<button className="btn" disabled={!preview || !name.trim() || busy} onClick={async () => {
        setBusy(true); setErr('');
        try { await onJoin(me ? { ...me, name: name.trim(), color } : newProfile(name, color)); onClose(); }
        catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
      }}>{busy ? 'Joining…' : 'Join the trip'}</button>}>
      <div className="pad">
        {preview && (
          <div className="invite">
            <div className="stack">{people.slice(0, 5).map((m) => <Avatar key={m.id} m={m} size={32} />)}</div>
            <p style={{ margin: 0 }}>{people.map((m) => m.name).join(', ')} {people.length === 1 ? 'is' : 'are'} planning <b>{preview.trip.name}</b>, {preview.trip.places.length} places.</p>
          </div>
        )}
        {(error || err) && <div className="notes"><p>{error || err}</p></div>}
        <ProfileFields name={name} color={color} taken={taken} onName={setName} onColor={setColor} />
        <p className="note">Your name and colour show next to the places you add, your votes and your costs. The app keeps nothing else about you. Your own trip on this device is kept and comes back if you leave.</p>
      </div>
    </Sheet>
  );
}
