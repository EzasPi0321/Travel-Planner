// Tonight's hotel to show a taxi driver: its address in Japanese, in very large type, with the booking details under it.
import { useState } from 'react';
import type { Booking, LatLng } from '../types';
import { fmtDay } from '../dates';
import { copyTextFallback } from '../utils/clipboard';
import { Sheet } from './Sheet';

/** "Please take me to this address." */
const ASK_JA = 'この住所までお願いします';

export function TaxiSheet({ open, b, onSave, onDir, onClose }: { open: boolean; b: Booking; onSave: (addressJa: string) => void; onDir?: (to: LatLng & { name: string }) => void; onClose: () => void }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(b.addressJa ?? '');
  const [copied, setCopied] = useState(false);
  const ci = b.events.find((e) => e.type === 'checkin'), co = b.events.find((e) => e.type === 'checkout');
  const pos = ci?.pos ?? co?.pos;
  // many stays carry their address in the name: "Inn (1-2-3 Somewhere, City)"
  const show = b.addressJa || b.address || /\(([^)]*\d[^)]*)\)/.exec(b.title)?.[1];
  const copy = () => { void copyTextFallback(show!).then((ok) => { if (ok) { setCopied(true); window.setTimeout(() => setCopied(false), 1800); } }); };
  return (
    <Sheet open={open} title="Show the driver" onClose={onClose}
      foot={<>
        {show && <button type="button" className="btn" onClick={copy}>{copied ? 'Copied' : 'Copy address'}</button>}
        {pos && onDir && <button type="button" className="ghost" onClick={() => onDir({ ...pos, name: b.title })}>Directions</button>}
      </>}>
      <div className="pad">
        {show && <p className="taxi-ask" lang="ja">{ASK_JA}</p>}
        <p className="taxi-addr" lang={b.addressJa ? 'ja' : undefined}>{show ?? 'No address saved for this stay yet.'}</p>
        <p className="taxi-name">{b.title}</p>
        {b.addressJa && b.address && <p className="note">{b.address}</p>}
        {!b.addressJa && !editing && <p className="note">Many drivers cannot read an address in English letters. Copy the Japanese one from your booking.</p>}
        {editing ? (
          <div className="form-pane">
            <textarea className="day-note-input taxi-input" rows={3} maxLength={160} lang="ja" value={text} autoFocus aria-label="Address in Japanese" onChange={(e) => setText(e.target.value)} />
            <span className="samples">
              <button type="button" className="btn" onClick={() => { onSave(text.trim().replace(/\s*\n\s*/g, ' ')); setEditing(false); }}>Save address</button>
              <button type="button" className="ghost" onClick={() => { setText(b.addressJa ?? ''); setEditing(false); }}>Cancel</button>
            </span>
          </div>
        ) : <button type="button" className="linkbtn" onClick={() => setEditing(true)}>{b.addressJa ? 'Change the Japanese address' : 'Add the address in Japanese'}</button>}
        <dl className="taxi-facts">
          {ci && <><dt>Check in</dt><dd>{fmtDay(ci.date)}, from <span className="num">{ci.time}</span></dd></>}
          {co && <><dt>Check out</dt><dd>{fmtDay(co.date)}, by <span className="num">{co.time}</span></dd></>}
          {b.ref && <><dt>Booking</dt><dd className="num">{b.ref}</dd></>}
          {b.pin && <><dt>PIN</dt><dd className="num">{b.pin}</dd></>}
          {b.detail && <><dt>Notes</dt><dd>{b.detail}</dd></>}
        </dl>
      </div>
    </Sheet>
  );
}
