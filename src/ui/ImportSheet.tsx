import { useMemo, useState, type ReactNode } from 'react';
import { parseEmail, type Field, type Parsed, type ParseResult, type Span, type When } from '../import/parse';
import { resolveHotelPos, toBooking } from '../import/toBookings';
import type { Booking } from '../types';
import * as SAMPLES from '../import/fixtures/emails';
import { IBed, IPlane } from './icons';
import { isISO } from '../dates';
import { searchJapanPlaces } from '../search/placesSearch';

const SAMPLE_LIST: [string, string][] = [
  ['Flight, AU style', SAMPLES.FLIGHT_SOUTHERN_CROSS],
  ['Flight, US style', SAMPLES.FLIGHT_US_STYLE],
  ['Ticket receipt', SAMPLES.FLIGHT_GDS_STYLE],
  ['Hotel', SAMPLES.HOTEL_KIRI],
  ['Ryokan', SAMPLES.HOTEL_BOOKING_SITE],
];

export type Reader = (text: string) => Promise<ParseResult>;
interface Props { onClose: () => void; onAdd: (b: Booking[]) => void; aiReader?: Reader; aiName?: string; googleKey?: string }

export function ImportSheet({ onClose, onAdd, aiReader, aiName, googleKey }: Props) {
  const [text, setText] = useState('');
  const [res, setRes] = useState<ParseResult | null>(null);
  const [items, setItems] = useState<Parsed[]>([]);
  const [busy, setBusy] = useState(false);
  const [via, setVia] = useState<'local' | 'ai'>('local');
  const [err, setErr] = useState('');

  async function read(t = text) {
    setErr('');
    if (!t.trim()) { setErr('Paste an email first.'); return; }
    setBusy(true);
    let r = parseEmail(t);
    let how: 'local' | 'ai' = 'local';
    if (aiReader) {
      try { r = await aiReader(t); how = 'ai'; }
      catch (e) { setErr(`${aiName ?? 'AI'} could not read it (${(e as Error).message}). Showing the built-in reader's result.`); }
    }
    setVia(how); setRes(r); setItems(structuredClone(r.bookings)); setBusy(false);
  }

  function onFile(f: File | undefined) {
    if (!f) return;
    if (f.size > 500_000) { setErr('That file is over 500 KB. Paste the email text instead.'); return; }
    f.text().then((t) => { setText(t); read(t); }).catch(() => setErr('Could not read that file.'));
  }

  const marks = useMemo(() => collectMarks(items), [items]);
  const bad = items.some((b) => !valid(b));

  return (
    <>
      <div className="scrim" onClick={onClose} />
      <section className="sheet" role="dialog" aria-modal="true" aria-label="Import a booking">
        <div className="sh">
          <div>
            <div className="eyebrow">Import a booking</div>
            <b>{res ? (items.length ? 'Check what was found' : 'Nothing to add') : 'Paste a confirmation email'}</b>
          </div>
          <button className="xbtn" onClick={onClose} aria-label="Close">×</button>
        </div>
        {!res ? (
          <div className="sb pad" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); onFile(e.dataTransfer.files[0]); }}>
            <textarea className="paste" value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste the whole email here: the airline or hotel confirmation, subject line and all. Or drop a .txt or .eml file." aria-label="Email text" />
            <div className="samples">
              <span className="note">Try a sample:</span>
              {SAMPLE_LIST.map(([n, t]) => <button key={n} className="chip" onClick={() => { setText(t); read(t); }}>{n}</button>)}
            </div>
            <p className="note" style={{ marginTop: 12 }}>
              {aiReader ? <>Read by {aiName} with your API key. Nothing is stored anywhere but this browser.</> : <>Read on this device by the built-in reader. Add a Claude API key in Settings to read unusual emails with AI.</>}
              {' '}Forwarding to a trip address comes with the phase 2 server.
            </p>
            {err && <div className="notes"><p>{err}</p></div>}
          </div>
        ) : (
          <div className="sb parse">
            <div className="email" aria-label="Email with the found details highlighted">{highlight(text, marks)}</div>
            <div className="fields">
              <div className={`ai ${busy ? 'busy' : ''}`}><i />{summary(items, via, aiName)}</div>
              {(res.notes.length > 0 || err) && <div className="notes">{err && <p>{err}</p>}{res.notes.map((n) => <p key={n}>{n}</p>)}</div>}
              {items.map((b, bi) => <BookingForm key={bi} b={b} index={bi} onChange={(nb) => setItems(items.map((x, i) => (i === bi ? nb : x)))} onRemove={() => setItems(items.filter((_, i) => i !== bi))} />)}
            </div>
          </div>
        )}
        <div className="sf">
          {!res ? (
            <>
              <button className="btn" onClick={() => read()} disabled={busy || !text.trim()}>{busy ? 'Reading…' : 'Read email'}</button>
              <label className="ghost" style={{ display: 'inline-flex', alignItems: 'center' }}>Open file<input type="file" accept=".txt,.eml,text/plain,message/rfc822" className="sr" onChange={(e) => onFile(e.target.files?.[0])} /></label>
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
                  onAdd(built);
                } finally { setBusy(false); }
              }}>{items.length > 1 ? `Add ${items.length} bookings` : 'Add to trip'}</button>
              <button className="ghost" onClick={() => { setRes(null); setItems([]); }}>Paste another</button>
              {bad && <span className="note">Check the highlighted dates: arrival must be after departure, and check-out after check-in.</span>}
            </>
          )}
        </div>
      </section>
    </>
  );
}

function summary(items: Parsed[], via: 'local' | 'ai', ai?: string) {
  const f = items.filter((b) => b.kind === 'flight').reduce((n, b) => n + (b.kind === 'flight' ? b.legs.length : 0), 0);
  const h = items.filter((b) => b.kind === 'hotel').length;
  const parts = [f && `${f} flight${f > 1 ? 's' : ''}`, h && `${h} hotel stay${h > 1 ? 's' : ''}`].filter(Boolean);
  return `${parts.length ? 'Found ' + parts.join(' and ') : 'Found nothing'} · read ${via === 'ai' ? `by ${ai}` : 'on this device'}`;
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
    out.push(<mark key={i} className={m.unsure ? 'unsure' : ''} style={{ ['--d' as string]: `${0.15 + i * 0.16}s` }}>{text.slice(m.span[0], m.span[1])}</mark>);
    at = m.span[1];
  });
  out.push(text.slice(at));
  return out;
}

function BookingForm({ b, index, onChange, onRemove }: { b: Parsed; index: number; onChange: (b: Parsed) => void; onRemove: () => void }) {
  let row = index * 4;
  const delay = () => ({ ['--d' as string]: `${0.15 + row++ * 0.16}s` });
  const txt = (label: string, f: Field<string> | null, set: (v: string) => void) => (
    <label className="fr" style={delay()}><span>{label}</span><input className={f && !f.sure ? 'unsure' : ''} value={f?.value ?? ''} onChange={(e) => set(e.target.value)} /></label>
  );
  const when = (label: string, f: Field<When>, set: (w: When) => void, orderBad = false) => (
    <div className="fr" style={delay()}><span>{label}</span>
      <div className="two">
        <input type="date" aria-label={`${label} date`} className={!f.sure || !isISO(f.value.date) || orderBad ? 'unsure' : ''} value={f.value.date} onChange={(e) => set({ ...f.value, date: e.target.value })} />
        <input type="time" aria-label={`${label} time`} className={!/^([01]\d|2[0-3]):[0-5]\d$/.test(f.value.time) || orderBad ? 'unsure' : ''} value={f.value.time} onChange={(e) => set({ ...f.value, time: e.target.value })} />
      </div>
    </div>
  );
  const setRef = (v: string) => onChange({ ...b, ref: { value: v, sure: true } });
  if (b.kind === 'flight') {
    const setLeg = (i: number, patch: Partial<(typeof b.legs)[0]>) => onChange({ ...b, legs: b.legs.map((l, j) => (j === i ? { ...l, ...patch } : l)) });
    return (
      <div className="card-b">
        <h4><span className="ic" style={{ background: 'var(--blue)', width: 26, height: 26 }}><IPlane /></span>Flight{b.legs.length > 1 ? 's' : ''}<button className="linkbtn" style={{ marginLeft: 'auto', fontSize: 13 }} onClick={onRemove}>Skip</button></h4>
        {txt('Booking ref', b.ref, setRef)}
        {b.legs.map((l, i) => {
          const orderBad = validWhen(l.depart.value) && validWhen(l.arrive.value) && `${l.arrive.value.date}${l.arrive.value.time}` < `${l.depart.value.date}${l.depart.value.time}`;
          return (
            <div key={i} style={{ borderTop: i ? '1px dotted var(--line)' : 0, marginTop: i ? 6 : 0, paddingTop: i ? 6 : 0 }}>
              {txt('Flight', l.flightNo, (v) => setLeg(i, { flightNo: { ...l.flightNo, value: v, sure: true } }))}
              <div className="fr" style={delay()}><span>Route</span><div className="two">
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
      <h4><span className="ic" style={{ background: 'var(--green)', width: 26, height: 26 }}><IBed /></span>Hotel stay<button className="linkbtn" style={{ marginLeft: 'auto', fontSize: 13 }} onClick={onRemove}>Skip</button></h4>
      {txt('Name', b.name, (v) => onChange({ ...b, name: { value: v, sure: true } }))}
      {txt('Confirmation', b.ref, setRef)}
      {when('Check-in', b.checkIn, (w) => onChange({ ...b, checkIn: { ...b.checkIn, value: w, sure: true } }))}
      {when('Check-out', b.checkOut, (w) => onChange({ ...b, checkOut: { ...b.checkOut, value: w, sure: true } }), hotelOrderBad)}
      {b.price && <div className="note" style={{ marginTop: 6 }}>Price {b.price.value}</div>}
    </div>
  );
}
