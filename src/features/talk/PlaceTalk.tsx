// Feature: comments on places in a group trip. Cut with `talk: false` in src/features/index.ts.
import { createContext, useContext, useEffect, useState } from 'react';
import type { Place } from '../../types';
import { Sheet } from '../../ui/Sheet';
import { keepDraft, readDraft } from '../../ui/drafts';
import { UndoLine, withUndoLine, type Removed } from '../../ui/UndoLine';
import { IChat } from '../../ui/icons';
import { Avatar } from '../../collab/GroupSheet';
import { changeId, type Member } from '../../collab/changes';
import type { Group } from '../../collab/useGroup';

export const GroupContext = createContext<{ group: Group; openTalk: (placeId: string) => void; talk: boolean } | null>(null);

const memberOf = (g: Group, id: string | undefined): Member | undefined => g.state.members.find((m) => m.id === id);

/** Under a place: who added it and the number of comments. Shows nothing outside a group. */
export function PlaceSocial({ placeId }: { placeId: string }) {
  const ctx = useContext(GroupContext);
  if (!ctx) return null;
  const { group: g, openTalk, talk } = ctx;
  const by = memberOf(g, g.state.addedBy[placeId]);
  const comments = g.state.comments.filter((c) => c.placeId === placeId).length;
  // only what someone did: who added it (when it was not you), and comments once there are any.
  // Commenting itself is in the stop's ⋮ menu.
  const other = by && by.id !== 'email' && by.id !== g.me.id;
  const said = talk && comments > 0;
  if (!other && !said) return null;
  return (
    <div className="social">
      {other && <span className="by"><Avatar m={by} size={16} />{by.name}</span>}
      {said && <button className="vote" aria-label={`${comments} comment${comments === 1 ? '' : 's'}. Open`} onClick={() => openTalk(placeId)}><IChat /><span>{comments}</span></button>}
    </div>
  );
}

/** The comment thread for one place. */
export function TalkSheet({ open = true, place, group: g, onClose }: { open?: boolean; place: Place; group: Group; /** unsaved: a comment was typed but not sent; it is kept */ onClose: (unsaved?: boolean) => void }) {
  const draftKey = `talk:${g.session.code}:${place.id}`;
  const [text, setText] = useState(() => readDraft<string>(draftKey) ?? '');
  useEffect(() => keepDraft(draftKey, text.trim() ? text : undefined), [draftKey, text]);
  // by the time they were written: one put back with Undo returns to its place
  const thread = g.state.comments.filter((c) => c.placeId === place.id).sort((a, b) => a.at.localeCompare(b.at));
  const [removed, setRemoved] = useState<Removed | null>(null);
  const send = () => {
    const t = text.trim();
    if (!t) return;
    g.act({ kind: 'comment', comment: { id: changeId(), placeId: place.id, author: g.me.id, text: t, at: new Date().toISOString() } });
    setText('');
  };
  return (
    <Sheet open={open} eyebrow="Comments" title={place.name} onClose={() => onClose(!!text.trim())}
      foot={<>
        <input className="talk-input" value={text} maxLength={500} placeholder="Add a comment" aria-label="Comment" onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') send(); }} />
        <button className="btn" disabled={!text.trim()} onClick={send}>Send</button>
      </>}>
      <div className="pad">
        {thread.length || removed ? (
          <ul className="thread">
            {withUndoLine(thread, removed, (c, i) => { const m = memberOf(g, c.author); return (
              <li key={c.id}>
                {m && <Avatar m={m} size={24} />}
                <div><b>{m?.name ?? 'Someone'}</b> <span className="note">{new Date(c.at).toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}</span><p>{c.text}</p></div>
                {c.author === g.me.id && <button className="linkbtn" data-removes={c.id} onClick={() => { g.act({ kind: 'removeComment', id: c.id }); setRemoved({ id: c.id, index: i, text: c.text, undo: () => g.act({ kind: 'comment', comment: c }) }); }}>Delete</button>}
              </li>
            ); }, (r) => <li key="undo" className="undo-row"><UndoLine removed={r} onClose={() => setRemoved(null)} /></li>)}
          </ul>
        ) : <p className="empty">No comments yet. Ask the group what they think.</p>}
      </div>
    </Sheet>
  );
}
