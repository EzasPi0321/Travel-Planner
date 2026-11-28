// Feature: votes and comments on places in a group trip. Cut with `talk: false` in src/features/index.ts.
import { createContext, useContext, useState } from 'react';
import type { Place } from '../../types';
import { Sheet } from '../../ui/Sheet';
import { IChat, IHeart } from '../../ui/icons';
import { Avatar } from '../../collab/GroupSheet';
import { changeId, type Member } from '../../collab/changes';
import type { Group } from '../../collab/useGroup';

export const GroupContext = createContext<{ group: Group; openTalk: (placeId: string) => void; talk: boolean } | null>(null);

const memberOf = (g: Group, id: string | undefined): Member | undefined => g.state.members.find((m) => m.id === id);

/** Under a place: who added it, a vote button with the count, and the number of comments. Shows nothing outside a group. */
export function PlaceSocial({ placeId }: { placeId: string }) {
  const ctx = useContext(GroupContext);
  if (!ctx) return null;
  const { group: g, openTalk, talk } = ctx;
  const by = memberOf(g, g.state.addedBy[placeId]);
  const voters = g.state.votes[placeId] ?? [];
  const mine = voters.includes(g.me.id);
  const comments = g.state.comments.filter((c) => c.placeId === placeId).length;
  return (
    <div className="social">
      {by && by.id !== 'email' && <span className="by"><Avatar m={by} size={16} />{by.id === g.me.id ? 'you' : by.name}</span>}
      {talk && (
        <>
          <button className={`vote ${mine ? 'on' : ''}`} aria-pressed={mine} aria-label={`${mine ? 'Remove your vote for' : 'Vote for'} this place, ${voters.length} vote${voters.length === 1 ? '' : 's'}`}
            onClick={() => g.act({ kind: 'vote', placeId, on: !mine })}>
            <IHeart filled={mine} />{voters.length > 0 && <span>{voters.length}</span>}
          </button>
          <button className="vote" aria-label={`Comments, ${comments}`} onClick={() => openTalk(placeId)}><IChat />{comments > 0 && <span>{comments}</span>}</button>
        </>
      )}
    </div>
  );
}

/** Votes and the comment thread for one place. */
export function TalkSheet({ open = true, place, group: g, onClose }: { open?: boolean; place: Place; group: Group; onClose: () => void }) {
  const [text, setText] = useState('');
  const voters = (g.state.votes[place.id] ?? []).map((id) => memberOf(g, id)).filter((m): m is Member => !!m);
  const thread = g.state.comments.filter((c) => c.placeId === place.id);
  const send = () => {
    const t = text.trim();
    if (!t) return;
    g.act({ kind: 'comment', comment: { id: changeId(), placeId: place.id, author: g.me.id, text: t, at: new Date().toISOString() } });
    setText('');
  };
  return (
    <Sheet open={open} eyebrow="Votes and comments" title={place.name} onClose={onClose}
      foot={<>
        <input className="talk-input" value={text} maxLength={500} placeholder="Add a comment" aria-label="Comment" onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') send(); }} />
        <button className="btn" disabled={!text.trim()} onClick={send}>Send</button>
      </>}>
      <div className="pad">
        <p className="note" style={{ marginTop: 0 }}>{voters.length ? <>{voters.map((m) => m.name).join(', ')} {voters.length === 1 ? 'wants' : 'want'} to go.</> : 'No votes yet.'}</p>
        {thread.length ? (
          <ul className="thread">
            {thread.map((c) => { const m = memberOf(g, c.author); return (
              <li key={c.id}>
                {m && <Avatar m={m} size={24} />}
                <div><b>{m?.name ?? 'Someone'}</b> <span className="note">{new Date(c.at).toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span><p>{c.text}</p></div>
                {c.author === g.me.id && <button className="linkbtn" onClick={() => g.act({ kind: 'removeComment', id: c.id })}>Delete</button>}
              </li>
            ); })}
          </ul>
        ) : <p className="empty">No comments yet. Ask the group what they think.</p>}
      </div>
    </Sheet>
  );
}
