import { useState } from 'react';
import { readJoinLink } from './useGroup';

/** An iPhone home-screen app keeps its own storage, apart from Safari, and its icon opens the
 *  plain address: pasting the trip link once is the only way in. Opens it like tapping it would. */
export function PasteLink() {
  const [text, setText] = useState('');
  const [bad, setBad] = useState(false);
  const open = () => {
    let u: URL | null = null;
    try { u = new URL(text.trim()); } catch { /* not a link */ }
    if (!u || u.origin !== window.location.origin || !readJoinLink(u.href)) { setBad(true); return; }
    window.location.assign(u.href);
  };
  return (
    <form className="paste-link" onSubmit={(e) => { e.preventDefault(); open(); }}>
      <div className="sharebox">
        <input
          value={text}
          onChange={(e) => { setText(e.target.value); setBad(false); }}
          placeholder="Paste your trip link"
          aria-label="Your trip link"
          inputMode="url"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
        />
        <button type="submit" className="ghost" style={{ minWidth: 84 }} disabled={!text.trim()}>Open</button>
      </div>
      {bad && <p className="note" role="alert">That isn't a link to a trip in this app. Paste the whole link, starting with https://</p>}
    </form>
  );
}
