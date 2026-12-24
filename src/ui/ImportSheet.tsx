import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { parseEmail, type Field, type Parsed, type ParseResult, type Span, type When } from '../import/parse';
import { resolveHotelPos, toBooking } from '../import/toBookings';
import type { Booking } from '../types';
import * as SAMPLES from '../import/fixtures/emails';
import { IBed, IPlane, Spinner } from './icons';
import { Sheet } from './Sheet';
import { TimeBox } from './TimeField';
import { keepDraft, KeptNote, readDraft } from './drafts';
import { useDelayedBusy, useShake } from './motion';
import { isISO } from '../dates';
import { searchJapanPlaces } from '../search/placesSearch';

const SAMPLE_LIST: [string, string][] = [
  ['Flight, AU style', SAMPLES.FLIGHT_SOUTHERN_CROSS],
  ['Flight, US style', SAMPLES.FLIGHT_US_STYLE],
  ['Ticket receipt', SAMPLES.FLIGHT_GDS_STYLE],
  ['Hotel', SAMPLES.HOTEL_KIRI],
  ['Ryokan', SAMPLES.HOTEL_BOOKING_SITE],
];

/** nothing can be dropped on a touch screen, so its words do not say so */
const TOUCH = typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;
const ON_DEVICE = 'travel-planner.import-on-device';
function readsOnDevice() { try { return localStorage.getItem(ON_DEVICE) === '1'; } catch { return false; } }

export type Reader = (text: string) => Promise<ParseResult>;
interface Props { open?: boolean; /** offer the sample emails: only for a trip with nothing in it yet */ samples?: boolean; /** unsaved: closed with an email in it; it is kept for next time */ onClose: (unsaved?: boolean) => void; onAdd: (b: Booking[]) => void; aiReader?: Reader; /** the reader uses the group's Claude key, through the trip server */ viaGroup?: boolean; googleKey?: string }

export function ImportSheet({ open = true, onClose, onAdd, aiReader, viaGroup, googleKey, samples = false }: Props) {
  // someone who would rather not send their emails to Claude says so once; it is remembered on this device
  const [onDevice, setOnDevice] = useState(readsOnDevice);
  const claude = onDevice ? undefined : aiReader;
  const choose = (v: boolean) => { setOnDevice(v); try { if (v) localStorage.setItem(ON_DEVICE, '1'); else localStorage.removeItem(ON_DEVICE); } catch { /* storage blocked: this time only */ } };
  const [kept] = useState(() => readDraft<{ text: string; res: ParseResult | null; items: Parsed[]; via: 'local' | 'ai' }>('import'));
  const [showKept, setShowKept] = useState(!!kept);
  const [text, setText] = useState(kept?.text ?? '');
  const [res, setRes] = useState<ParseResult | null>(kept?.res ?? null);
  const [items, setItems] = useState<Parsed[]>(kept?.items ?? []);
  const [busy, setBusy] = useState(false);
  const [via, setVia] = useState<'local' | 'ai'>(kept?.via ?? 'local');
  const [err, setErr] = useState('');
  const showSpinner = useDelayedBusy(busy);
  const [shaking, triggerShake] = useShake();
  const pasteRef = useRef<HTMLTextAreaElement>(null);

  // the samples are only for trying it out: never kept
  const unsaved = !!text.trim() && !SAMPLE_LIST.some(([, t]) => t === text);
  useEffect(() => keepDraft('import', unsaved ? { text, res, items, via } : undefined), [unsaved, text, res, items, via]);
  const startAgain = () => { setText(''); setRes(null); setItems([]); setErr(''); setShowKept(false); window.setTimeout(() => pasteRef.current?.focus()); };

  async function read(t = text) {
    setErr('');
    if (!t.trim()) {
      setErr('Paste an email first.');
      triggerShake();
      pasteRef.current?.focus();
      return;
    }
    setBusy(true);
    let r = parseEmail(t);
    let how: 'local' | 'ai' = 'local';
    if (claude) {
      try { r = await claude(t); how = 'ai'; }
      catch (e) { setErr(`Claude could not read it (${(e as Error).message}). Showing the built-in reader's result.`); }
    }
    setVia(how); setRes(r); setItems(structuredClone(r.bookings)); setBusy(false);
  }

  function onFile(f: File | undefined) {
    if (!f) return;
    if (f.size > 500_000) { setErr('That file is over 500 KB. Paste the email text instead.'); triggerShake(); return; }
    f.text().then((t) => { setText(t); read(t); }).catch(() => { setErr('Could not read that file.'); triggerShake(); });
  }

  const marks = useMemo(() => collectMarks(items), [items]);
  const bad = items.some((b) => !valid(b));

  const keptNote = showKept && <KeptNote text="The email you pasted last time is still here." clear="Start again" onClear={startAgain} />;

  return (
    <Sheet
      open={open}
      narrow={false}
      title={res ? (items.length ? 'Check imported bookings' : 'Nothing found') : 'Paste a confirmation'}
      bodyClass={res ? 'sb parse' : 'sb pad'}
      onClose={() => onClose(unsaved)}
      foot={!res ? (
        <>
          <button className="btn" onClick={() => read()} disabled={busy}>
            {showSpinner && <Spinner />}
            {showSpinner ? 'Reading…' : 'Read email'}
          </button>
          <label className="ghost" style={{ display: 'inline-flex', alignItems: 'center' }}>Choose a file<input type="file" accept=".txt,.eml,text/plain,message/rfc822" className="sr" onChange={(e) => onFile(e.target.files?.[0])} /></label>
        </>
      ) : (
        <>
          <button className="btn" disabled={!items.length || bad || busy} onClick={async () => {
            setBusy(true);
            try {
              const built = await Promise.all(items.map(async (item) => {
                if (item.kind !== 'hotel') return toBooking(item);
                const name = item.name.value.trim();
                let pos = resolveHotelPos(name);
                if (name) {
                  try {
                    const hits = await searchJapanPlaces(name, googleKey);
                    if (hits[0]) pos = { lat: hits[0].lat, lng: hits[0].lng };
                  } catch { /* fall back to built-in hotel pos */ }
                }
                return toBooking(item, pos);
              }));
              keepDraft('import', undefined);
              onAdd(built);
            } finally { setBusy(false); }
          }}>
            {showSpinner && <Spinner />}
            {showSpinner ? 'Saving…' : items.length > 1 ? `Add ${items.length} bookings` : 'Add to trip'}
          </button>
          <button className="ghost" onClick={() => { setRes(null); setItems([]); }}>Paste another</button>
          {bad && <span className="note">Check the highlighted dates: arrival must be after departure, and check-out after check-in.</span>}
        </>
      )}
    >
      {!res ? (
        <div onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); onFile(e.dataTransfer.files[0]); }}>
          {keptNote}
          <textarea ref={pasteRef} className={`paste ${shaking ? 'shake' : ''}`} value={text} onChange={(e) => setText(e.target.value)}
            placeholder={TOUCH ? 'Paste the confirmation email here' : 'Paste the confirmation email here, or drop its file'} aria-label="Email text" />
          <p className="note" style={{ margin: '8px 0 12px' }}>
            {claude ? <>Claude reads the email, so its text is sent {viaGroup ? 'through the trip server ' : ''}to Anthropic, which keeps it for 30 days. <button type="button" className="linkbtn" onClick={() => choose(true)}>Read it on this device instead</button></>
              : aiReader ? <>The email is read on this device and not sent to Claude. <button type="button" className="linkbtn" onClick={() => choose(false)}>Use Claude</button> for unusual formats.</>
              : <>The email is read on this device and not sent to Claude. For unusual formats, add a Claude key in Settings.</>}
          </p>
          {samples && <div className="samples">
            <span className="note">Sample:</span>
            {SAMPLE_LIST.map(([n, t]) => <button key={n} className="chip" onClick={() => { setText(t); read(t); }}>{n}</button>)}
          </div>}
          {err && <div className="notes" role="alert"><p>{err}</p></div>}
        </div>
      ) : (
        <>
          <div className="email" aria-label="Email with the found details highlighted">{highlight(text, marks)}</div>
          <div className="fields">
            {keptNote}
            <div className={`ai ${busy ? 'busy' : ''}`}><i />{summary(items, via)}</div>
            {(res.notes.length > 0 || err) && <div className="notes">{err && <p>{err}</p>}{res.notes.map((n) => <p key={n}>{n}</p>)}</div>}
            {items.map((b, bi) => <BookingForm key={bi} b={b} onChange={(nb) => setItems(items.map((x, i) => (i === bi ? nb : x)))} onRemove={() => setItems(items.filter((_, i) => i !== bi))} />)}
          </div>
        </>
      )}
    </Sheet>
  );
}

function summary(items: Parsed[], via: 'local' | 'ai') {
  const f = items.filter((b) => b.kind === 'flight').reduce((n, b) => n + (b.kind === 'flight' ? b.legs.length : 0), 0);
  const h = items.filter((b) => b.kind === 'hotel').length;
  const parts = [f && `${f} flight${f > 1 ? 's' : ''}`, h && `${h} hotel stay${h > 1 ? 's' : ''}`].filter(Boolean);
  return `${parts.length ? 'Found ' + parts.join(' and ') : 'Found nothing'} · read ${via === 'ai' ? 'by Claude' : 'on this device'}`;
}

const validWhen = (w: When) => isISO(w.date) && /^([01]\d|2[0-3]):[0-5]\d$/.test(w.time);
function valid(b: Parsed) {
  if (b.kind === 'flight') return b.legs.length > 0 && b.legs.every((l) => validWhen(l.depart.value) && validWhen(l.arrive.value) && `${l.arrive.value.date}${l.arrive.value.time}` >= `${l.depart.value.date}${l.depart.value.time}`);
  return validWhen(b.checkIn.value) && validWhen(b.checkOut.value) && b.checkOut.value.date > b.checkIn.value.date;
}

interface Mark { span: Span; unsure: boolean }
function collectMarks(items: Parsed[]): Mark[] {
  const fs: Field<unknown>[] = [];
  for (const b of items) {
    if (b.ref) fs.push(b.ref);
    if (b.kind === 'flight') b.legs.forEach((l) => fs.push(l.flightNo, l.from, l.depart, l.to, l.arrive));
    else fs.push(b.name, b.checkIn, b.checkOut);
    if (b.price) fs.push(b.price);
  }
  const ms = fs.filter((f) => f.source).map((f) => ({ span: f.source!, unsure: !f.sure }));
  ms.sort((a, b) => a.span[0] - b.span[0]);
  const out: Mark[] = [];
  for (const m of ms) if (!out.length || m.span[0] >= out[out.length - 1].span[1]) out.push(m);
  return out;
}
function highlight(text: string, marks: Mark[]): ReactNode[] {
  const out: ReactNode[] = []; let at = 0;
  marks.forEach((m, i) => {
    out.push(text.slice(at, m.span[0]));
    out.push(<mark key={i} className={m.unsure ? 'unsure' : ''}>{text.slice(m.span[0], m.span[1])}</mark>);
    at = m.span[1];
  });
  out.push(text.slice(at));
  return out;
}

function BookingForm({ b, onChange, onRemove }: { b: Parsed; onChange: (b: Parsed) => void; onRemove: () => void }) {
  const txt = (label: string, f: Field<string> | null, set: (v: string) => void) => (
    <label className="fr"><span>{label}</span><input className={f && !f.sure ? 'unsure' : ''} value={f?.value ?? ''} onChange={(e) => set(e.target.value)} /></label>
  );
  const when = (label: string, f: Field<When>, set: (w: When) => void, orderBad = false) => (
    <div className="fr"><span>{label}</span>
      <div className="two when">
        <input type="date" aria-label={`${label} date`} className={!f.sure || !isISO(f.value.date) || orderBad ? 'unsure' : ''} value={f.value.date} onChange={(e) => set({ ...f.value, date: e.target.value })} />
        <TimeBox aria-label={`${label} time`} className={!/^([01]\d|2[0-3]):[0-5]\d$/.test(f.value.time) || orderBad ? 'unsure' : ''} value={f.value.time} onChange={(v) => set({ ...f.value, time: v })} />
      </div>
    </div>
  );
  const setRef = (v: string) => onChange({ ...b, ref: { value: v, sure: true } });
  if (b.kind === 'flight') {
    const setLeg = (i: number, patch: Partial<(typeof b.legs)[0]>) => onChange({ ...b, legs: b.legs.map((l, j) => (j === i ? { ...l, ...patch } : l)) });
    return (
      <div className="card-b">
        <h4><span className="ic" style={{ background: 'var(--accent)', width: 26, height: 26 }}><IPlane /></span>Flight{b.legs.length > 1 ? 's' : ''}<button className="linkbtn" style={{ marginLeft: 'auto', fontSize: 'var(--text-2)' }} onClick={onRemove}>Skip</button></h4>
        {txt('Booking ref', b.ref, setRef)}
        {b.legs.map((l, i) => {
          const orderBad = validWhen(l.depart.value) && validWhen(l.arrive.value) && `${l.arrive.value.date}${l.arrive.value.time}` < `${l.depart.value.date}${l.depart.value.time}`;
          return (
            <div key={i} style={{ borderTop: i ? '1px solid var(--line)' : 0, marginTop: i ? 6 : 0, paddingTop: i ? 6 : 0 }}>
              {txt('Flight', l.flightNo, (v) => setLeg(i, { flightNo: { ...l.flightNo, value: v, sure: true } }))}
              <div className="fr"><span>Route</span><div className="two">
                <input aria-label="From airport" className={!l.from.sure ? 'unsure' : ''} value={l.from.value} onChange={(e) => setLeg(i, { from: { value: e.target.value.toUpperCase(), sure: true } })} />
                <input aria-label="To airport" className={!l.to.sure ? 'unsure' : ''} value={l.to.value} onChange={(e) => setLeg(i, { to: { value: e.target.value.toUpperCase(), sure: true } })} />
              </div></div>
              {when('Departs', l.depart, (w) => setLeg(i, { depart: { ...l.depart, value: w, sure: true } }))}
              {when('Arrives', l.arrive, (w) => setLeg(i, { arrive: { ...l.arrive, value: w, sure: true } }), orderBad)}
            </div>
          );
        })}
        {b.price && <div className="note" style={{ marginTop: 6 }}>Price {b.price.value}</div>}
      </div>
    );
  }
  const hotelOrderBad = validWhen(b.checkIn.value) && validWhen(b.checkOut.value) && b.checkOut.value.date <= b.checkIn.value.date;
  return (
    <div className="card-b">
      <h4><span className="ic" style={{ background: 'var(--ok)', width: 26, height: 26 }}><IBed /></span>Hotel stay<button className="linkbtn" style={{ marginLeft: 'auto', fontSize: 'var(--text-2)' }} onClick={onRemove}>Skip</button></h4>
      {txt('Name', b.name, (v) => onChange({ ...b, name: { value: v, sure: true } }))}
      {txt('Confirmation', b.ref, setRef)}
      {when('Check-in', b.checkIn, (w) => onChange({ ...b, checkIn: { ...b.checkIn, value: w, sure: true } }))}
      {when('Check-out', b.checkOut, (w) => onChange({ ...b, checkOut: { ...b.checkOut, value: w, sure: true } }), hotelOrderBad)}
      {b.price && <div className="note" style={{ marginTop: 6 }}>Price {b.price.value}</div>}
    </div>
  );
}
