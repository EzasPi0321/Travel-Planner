// "From a post or screenshot" in the Add place sheet: give it a picture or the caption, tick the places it names, add
// them together. The steps' title, body and buttons are handed to AddPlaceSheet, so it stays one sheet throughout.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Place, Trip } from '../types';
import { fromPost } from '../features';
import type { Found } from '../features/suggest/fromPost';
import { isGroupClaude } from '../import/claudeClient';
import { keepDraft, readDraft } from './drafts';
import { IPicture, IX, Spinner } from './icons';
import { shrinkPicture } from './shrinkPicture';

interface Kept { pictures: string[]; text: string; found: Found[] | null; on: string[]; note?: string }
const KEY = 'post';
export const postInHand = () => !!readDraft<Kept>(KEY);

interface Props { trip?: Trip; apiKey?: string; googleKey?: string; addTo: ReactNode; onBack: () => void; onLookUp: (name: string) => void; onAdd: (places: Place[]) => void }

export function usePost({ trip, apiKey, googleKey, addTo, onBack, onLookUp, onAdd }: Props) {
  const [kept] = useState(() => readDraft<Kept>(KEY));
  const [pictures, setPictures] = useState<string[]>(kept?.pictures ?? []);
  const [text, setText] = useState(kept?.text ?? '');
  const [found, setFound] = useState<Found[] | null>(kept?.found ?? null);
  const [on, setOn] = useState<Set<string>>(() => new Set(kept?.on));
  const [note, setNote] = useState(kept?.note);
  const [busy, setBusy] = useState('');
  const [opening, setOpening] = useState(false);
  const [err, setErr] = useState('');
  const stop = useRef<AbortController | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const summary = useRef<HTMLParagraphElement>(null);
  const inHand = pictures.length > 0 || !!text.trim();
  useEffect(() => keepDraft(KEY, inHand ? { pictures, text, found, on: [...on], note } satisfies Kept : undefined), [inHand, pictures, text, found, on, note]);
  // the sheet is gone: stop reading
  useEffect(() => () => stop.current?.abort(), []);
  // the button that was pressed is gone with its step: carry on from the result
  useEffect(() => { if (found && !busy) summary.current?.focus({ preventScroll: true }); }, [found, busy]);
  if (!fromPost) return null;
  const { alreadyIn, MAX_PICTURES, onlyLinks, placeOnMap, readPost, toPlace } = fromPost;

  const addPictures = async (files: Iterable<File>) => {
    const pics = [...files].filter((f) => f.type.startsWith('image/') || !f.type);
    if (!pics.length) return;
    setErr(''); setOpening(true);
    const room = MAX_PICTURES - pictures.length;
    const next: string[] = [];
    try { for (const f of pics.slice(0, room)) next.push(await shrinkPicture(f)); } catch (e) { setErr((e as Error).message); }
    setPictures((p) => [...p, ...next].slice(0, MAX_PICTURES));
    if (pics.length > room) setErr(`Up to ${MAX_PICTURES} pictures at a time. The rest were left out.`);
    setOpening(false);
  };

  const find = async () => {
    if (!apiKey || !trip) return;
    if (!pictures.length && onlyLinks(text)) { setErr("A link can't be opened from here. Add a screenshot of the post, or paste its caption."); return; }
    const ctl = new AbortController();
    stop.current = ctl;
    setErr(''); setNote(undefined);
    setBusy(pictures.length ? (pictures.length === 1 ? 'Reading your screenshot…' : 'Reading your screenshots…') : 'Reading the text…');
    try {
      const named = await readPost(apiKey, pictures, text, ctl.signal);
      if (ctl.signal.aborted) return;
      const at = (n: number) => `Finding them on the map… ${n} of ${named.length}`;
      if (named.length) setBusy(at(0));
      const r = await placeOnMap(named, googleKey, (n) => { if (!ctl.signal.aborted) setBusy(at(n)); }, ctl.signal);
      if (ctl.signal.aborted) return;
      setFound(r.found);
      setNote(r.note);
      setOn(new Set(r.found.filter((f) => f.hit && !alreadyIn(trip, f)).map((f) => f.id)));
    } catch (e) {
      if (!ctl.signal.aborted) setErr((e as Error).message);
    } finally {
      if (stop.current === ctl) { stop.current = null; setBusy(''); }
    }
  };
  const cancel = () => { stop.current?.abort(); stop.current = null; setBusy(''); };
  const again = () => { setFound(null); setOn(new Set()); setErr(''); setNote(undefined); };
  const clear = () => { again(); setPictures([]); setText(''); };

  const tick = (f: Found, v: boolean) => setOn((s) => { const n = new Set(s); if (v) n.add(f.id); else n.delete(f.id); return n; });
  const choose = (f: Found, id: string) => {
    const hit = f.options?.find((h) => h.id === id);
    setFound((all) => all && all.map((x) => (x.id === f.id ? { ...x, hit } : x)));
    tick(f, !!hit);
  };
  const chosen = (found ?? []).filter((f) => on.has(f.id)).map(toPlace).filter((p): p is Place => !!p);

  if (busy) return {
    inHand, title: 'From a post or screenshot',
    foot: <button className="ghost" onClick={cancel}>Stop</button>,
    body: <div className="pad post-wait"><Spinner /><p role="status">{busy}</p></div>,
  };

  if (found) return {
    inHand,
    title: found.length ? `${found.length} place${found.length === 1 ? '' : 's'} found` : 'No places found',
    foot: found.length ? <>
      <button className="btn" disabled={!chosen.length} onClick={() => { keepDraft(KEY, undefined); onAdd(chosen); window.setTimeout(clear, 400); /* once the sheet has slid away */ }}>{chosen.length ? `Add ${chosen.length} place${chosen.length === 1 ? '' : 's'}` : 'Tick a place to add'}</button>
      <button className="ghost" onClick={again}>Back</button>
    </> : <button className="btn" onClick={again}>Try again</button>,
    body: <div className="pad">
      <div className="post-top">
        {pictures[0] && <img src={`data:image/jpeg;base64,${pictures[0]}`} alt="" />}
        <p ref={summary} tabIndex={-1}>{found.length ? 'Tick the ones you want.' : 'This post doesn’t name any places in Japan.'}
          <small>{found.length ? 'Check the names: posts are often vague.' : 'The names are often in the caption or the comments. Try a picture that shows them, or paste the text.'}</small></p>
      </div>
      {!!found.length && addTo}
      {note && <p className="note">{note}</p>}
      <ul className="post-found">
        {found.map((f) => {
          const have = trip && alreadyIn(trip, f), pick = `post-pick-${f.id}`, where = [f.area, f.city].filter(Boolean).join(', ');
          return (
            <li key={f.id}>
              <input type="checkbox" id={`post-${f.id}`} checked={on.has(f.id)} disabled={!f.hit && !f.options}
                onChange={(e) => { if (f.hit) tick(f, e.target.checked); else document.getElementById(pick)?.focus(); }} />
              <div>
                <label htmlFor={`post-${f.id}`}><b>{f.name}</b>{where && <small>{where}</small>}</label>
                {f.said && <small className="post-said">“{f.said}”</small>}
                {f.hit && !f.options && !fromPost!.sameName(f.hit.name, f.name) && <small>On the map as {f.hit.name}</small>}
                {have && <span className="tag">In your trip · {have.where}{have.name !== f.name ? `: ${have.name}` : ''}</span>}
                {f.options && <>
                  {!f.hit && <span className="tag warn">Which one?</span>}
                  <select id={pick} aria-label={`Which ${f.name}?`} value={f.hit?.id ?? ''} onChange={(e) => choose(f, e.target.value)}>
                    <option value="">Choose the right one</option>
                    {f.options.map((h) => <option key={h.id} value={h.id}>{h.name} · {h.subtitle}</option>)}
                  </select>
                </>}
                {!f.hit && !f.options && <p className="note">Not found on the map. <button type="button" className="linkbtn" onClick={() => onLookUp(f.name)}>Search for it</button></p>}
              </div>
            </li>
          );
        })}
      </ul>
    </div>,
  };

  return {
    inHand, title: 'From a post or screenshot',
    foot: <>
      <button className="btn" disabled={!inHand || opening || !apiKey} onClick={find}>Find places</button>
      <button className="ghost" onClick={onBack}>Back to search</button>
    </>,
    body: <div className="pad" onPaste={(e) => { const f = [...e.clipboardData.files]; if (f.length) { e.preventDefault(); void addPictures(f); } }}>
      <div className="post-pics">
        {pictures.map((p, i) => (
          <div key={i} className="post-pic">
            <img src={`data:image/jpeg;base64,${p}`} alt={`Picture ${i + 1}`} />
            <button type="button" aria-label={`Remove picture ${i + 1}`} onClick={() => setPictures((all) => all.filter((_, k) => k !== i))}><span><IX /></span></button>
          </div>
        ))}
        {pictures.length < MAX_PICTURES && (
          <button type="button" className="post-more" data-wide={!pictures.length || undefined} disabled={opening} onClick={() => file.current?.click()}>
            {opening ? <Spinner /> : <IPicture />}{opening ? 'Opening…' : pictures.length ? 'Add another' : 'Choose a screenshot'}
          </button>
        )}
        <input ref={file} type="file" accept="image/*" multiple hidden onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ''; void addPictures(f); }} />
      </div>
      <label className="post-text"><span>{pictures.length ? 'Add the caption too, if it names places' : 'Or paste the caption or a list'}</span>
        <textarea className="note-sheet-input" value={text} onChange={(e) => { setText(e.target.value); setErr(''); }} placeholder="Text from Instagram, TikTok, a blog or a friend’s message" />
      </label>
      {err && <p className="note" role="alert" style={{ color: 'var(--err)' }}>{err}</p>}
      <p className="note">{apiKey ? `Your pictures and text are sent ${isGroupClaude(apiKey) ? 'through the trip server ' : ''}to Anthropic, which keeps them for 30 days. Nothing is added until you choose.` : 'This needs a Claude key. Add one in Settings → API keys.'}</p>
      {inHand && <button type="button" className="linkbtn" style={{ fontSize: 'var(--text-2)' }} onClick={() => { clear(); }}>Clear and start again</button>}
    </div>,
  };
}
