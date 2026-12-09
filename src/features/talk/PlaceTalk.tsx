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
const TOUCH = typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;

export function PlaceSocial({ placeId }: { placeId: string }) {
  const ctx = useContext(GroupContext);
  if (!ctx) return null;
  const { group: g, openTalk, talk } = ctx;
  const by = memberOf(g, g.state.addedBy[placeId]);
  const voters = g.state.votes[placeId] ?? [];
  const mine = voters.includes(g.me.id);
  const comments = g.state.comments.filter((c) => c.placeId === placeId).length;
  // only what someone did: who added it (when it was not you), votes and comments once there are any.
  // Voting and commenting themselves are in the stop's ⋮ menu.
  const other = by && by.id !== 'email' && by.id !== g.me.id;
  const votes = talk && voters.length > 0, said = talk && comments > 0;
  if (!other && !votes && !said) return null;
  return (
    <div className="social">
      {other && <span className="by"><Avatar m={by} size={16} />{by.name}</span>}
      {votes && TOUCH && (
        // on a touch screen the count is only shown: a thumb tapping the stop would toggle the vote for the whole group
        // (voting is in the stop's ⋮ menu)
        <span className={`vote ${mine ? 'on' : ''}`} aria-label={`${voters.length} vote${voters.length === 1 ? '' : 's'}${mine ? ', including yours' : ''}`}>
          <IHeart filled={mine} /><span>{voters.length}</span>
        </span>
      )}
      {votes && !TOUCH && (
        <button className={`vote ${mine ? 'on' : ''}`} aria-pressed={mine} aria-label={`${voters.length} vote${voters.length === 1 ? '' : 's'}${mine ? ', including yours. Remove your vote' : '. Add your vote'}`}
          onClick={() => g.act({ kind: 'vote', placeId, on: !mine })}>
          <IHeart filled={mine} /><span>{voters.length}</span>
        </button>
      )}
      {said && <button className="vote" aria-label={`${comments} comment${comments === 1 ? '' : 's'}. Open`} onClick={() => openTalk(placeId)}><IChat /><span>{comments}</span></button>}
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
