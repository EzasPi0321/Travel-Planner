import { netText } from '../netError';
import { fmtPrice } from './flightFormat';
import { TimePick } from './TimeField';
import { useEffect, useRef, useState } from 'react';
import { fmtDay, isISO, tripDays } from '../dates';
import { newId, resolveHotelPos } from '../import/toBookings';
import { searchJapanPlaces, type PlaceHit } from '../search/placesSearch';
import type { SyncConfig } from '../sync';
import type { Booking, Trip } from '../types';
import { IBed, ICheck, ICopy, IPen, ITrash, Spinner, IPlus } from './icons';
import { Expander, useDelayedBusy } from './motion';
import { copyTextFallback } from '../utils/clipboard';

const DEFAULT_IN = '15:00';
const DEFAULT_OUT = '11:00';
/** a typed HH:MM, or undefined when the field was cleared or is half-filled */
const validTime = (t?: string) => (t && /^([01]\d|2[0-3]):[0-5]\d$/.test(t) ? t : undefined);

/** A stay as typed. `id` is set while changing one that is already in the trip. */
export interface HotelForm { name: string; lat: string; lng: string; checkIn: string; checkOut: string; hint?: string; inTime?: string; outTime?: string; ref?: string; id?: string }

/** A saved stay back in the form, to change it. */
export function formOfStay(b: Booking): HotelForm {
  const ci = b.events.find((e) => e.type === 'checkin'), co = b.events.find((e) => e.type === 'checkout');
  const pos = ci?.pos ?? co?.pos;
  return { id: b.id, name: b.title, lat: pos ? String(pos.lat) : '', lng: pos ? String(pos.lng) : '', checkIn: ci?.date ?? '', checkOut: co?.date ?? '',
    inTime: ci?.time ?? DEFAULT_IN, outTime: co?.time ?? DEFAULT_OUT, ref: b.ref ?? '' };
}

/** The booking for a stay as typed; `old` is the saved one being changed, which keeps its price, address, PIN and notes. */
export function stayFromForm(f: HotelForm, old?: Booking): Booking {
  const name = f.name.trim(), lat = parseFloat(f.lat), lng = parseFloat(f.lng);
  const pos = Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : resolveHotelPos(name);
  const oldIn = old?.events.find((e) => e.type === 'checkin'), oldOut = old?.events.find((e) => e.type === 'checkout');
  const where = (e?: { where: string }) => (e && old?.title === name ? e.where : name);
  const { ref: _r, address, addressJa, ...rest } = old ?? { id: newId('b'), kind: 'hotel' as const }; void _r;
  // another hotel under the same booking: the old street address is not its address
  const moved = old && pos && oldIn?.pos && (oldIn.pos.lat !== pos.lat || oldIn.pos.lng !== pos.lng);
  return {
    ...rest, kind: 'hotel', title: name, ...(address && !moved ? { address } : {}), ...(addressJa && !moved ? { addressJa } : {}), ...(f.ref?.trim() ? { ref: f.ref.trim() } : {}),
    events: [
      { type: 'checkin', date: f.checkIn, time: validTime(f.inTime) ?? DEFAULT_IN, where: where(oldIn), ...(pos ? { pos } : {}) },
      { type: 'checkout', date: f.checkOut, time: validTime(f.outTime) ?? DEFAULT_OUT, where: where(oldOut), ...(pos ? { pos } : {}) },
    ],
  };
}

interface Props {
  trip: Trip;
  /** during the trip: the stay you sleep in tonight, shown first */
  tonight?: string;
  /** a stay's address, large, to show a driver */
  onTaxi?: (bookingId: string) => void;
  googleKey: string;
  sync: SyncConfig | null;
  groupActive: boolean;
  groupInboundEmail?: string;
  addingHotel: boolean;
  setAddingHotel: (v: boolean) => void;
  /** hint: the suggested area, when the form came from "Add booked" on a suggestion: the hotel's own name is asked for */
  hotelForm: HotelForm;
  setHotelForm: (f: HotelForm) => void;
  onOpenImport: () => void;
  onOpenSettings: () => void;
  onAddBookings: (bs: Booking[]) => void;
  onRemoveBooking: (b: Booking) => void;
  /** save a changed stay (same id) */
  onEditBooking: (b: Booking) => void;
  /** ask the trip server for anything new, such as a forwarded booking */
  onSyncNow: () => Promise<void>;
  onFlash: (msg: string) => void;
}

export function HotelsPane({
  trip, tonight, onTaxi,
  googleKey,
  sync,
  groupActive,
  groupInboundEmail,
  addingHotel,
  setAddingHotel,
  hotelForm,
  setHotelForm,
  onOpenImport,
  onAddBookings,
  onRemoveBooking,
  onEditBooking,
  onSyncNow,
  onFlash,
}: Props) {
  const [hotelHits, setHotelHits] = useState<PlaceHit[]>([]);
  const [hotelBusy, setHotelBusy] = useState(false);
  const showHotelSpin = useDelayedBusy(hotelBusy);
  /** what the last hotel search found, in words, so an empty search never looks like nothing happened */
  const [hotelFindMsg, setHotelFindMsg] = useState('');
  const [copiedAddr, setCopiedAddr] = useState(false);
  const copyTimerRef = useRef<number | undefined>(undefined);
  const editing = hotelForm.id ? trip.bookings.find((b) => b.id === hotelForm.id) : undefined;
  const wasAt = editing && formOfStay(editing);
  const datesOk = isISO(hotelForm.checkIn) && isISO(hotelForm.checkOut) && hotelForm.checkOut > hotelForm.checkIn;
  // someone in the group removed the stay being changed: there is nothing left to save it to
  const gone = addingHotel && !!hotelForm.id && !editing;
  useEffect(() => { if (gone) { setAddingHotel(false); onFlash('That stay was just removed from the trip.'); } }, [gone]); // eslint-disable-line react-hooks/exhaustive-deps
  // the form is at the top of the list, the card may be far down it: go to the form
  const paneRef = useRef<HTMLDivElement>(null);
  const formName = useRef<HTMLHeadingElement>(null);
  const editId = addingHotel ? hotelForm.id : undefined;
  useEffect(() => { if (editId) { paneRef.current?.scrollTo?.({ top: 0 }); formName.current?.focus({ preventScroll: true }); } }, [editId]);

  return (
    <div className="pane" role="tabpanel" id="panel-hotels" aria-label="Hotels" key="hotels" ref={paneRef}>
      <div className="pad">
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            className={addingHotel && !hotelForm.id ? 'ghost' : 'btn'}
            data-wide="true"
            aria-expanded={addingHotel}
            style={{ flex: 1 }}
            onClick={() => {
              const gap = freeNights(trip);
              setHotelForm({ name: '', lat: '', lng: '', checkIn: gap.checkIn, checkOut: gap.checkOut });
              setHotelHits([]); setHotelFindMsg('');
              setAddingHotel(!addingHotel || !!hotelForm.id);
            }}
          >
            {addingHotel && !hotelForm.id ? 'Cancel' : <><IPlus />Add a hotel</>}
          </button>
          <button className="ghost" onClick={onOpenImport}>Paste confirmation</button>
        </div>

        <Expander open={addingHotel}>
          <div className="form-pane" style={{ marginTop: 12 }}>
            {editing && <h2 ref={formName} tabIndex={-1} style={{ marginTop: 0, outline: 'none' }}>Change {editing.title}</h2>}
            <div className="fr"><span>Hotel</span>
              <div className="input-box">
                <input
                  value={hotelForm.name}
                  placeholder={hotelForm.hint ? `Hotel in ${hotelForm.hint}` : 'Hotel Gracery Shinjuku'}
                  autoFocus={!!hotelForm.hint}
                  onChange={(e) => setHotelForm({ ...hotelForm, name: e.target.value })}
                  onKeyDown={async (e) => {
                    if (e.key !== 'Enter' || !hotelForm.name.trim() || hotelBusy) return;
                    e.preventDefault();
                    setHotelBusy(true); setHotelFindMsg('');
                    try {
                      const hits = await searchJapanPlaces(hotelForm.name, googleKey || undefined);
                      setHotelHits(hits);
                      if (!hits.length) setHotelFindMsg(`No match for "${hotelForm.name.trim()}". Try its area, e.g. "Sanjo, Kyoto".`);
                    } catch { setHotelHits([]); setHotelFindMsg('Search is offline right now.'); }
                    finally { setHotelBusy(false); }
                  }}
                />
                <button
                  type="button"
                  className="in-btn"
                  disabled={!hotelForm.name.trim() || hotelBusy}
                  onClick={async () => {
                    setHotelBusy(true); setHotelFindMsg('');
                    try {
                      const hits = await searchJapanPlaces(hotelForm.name, googleKey || undefined);
                      setHotelHits(hits);
                      if (!hits.length) setHotelFindMsg(`No match for "${hotelForm.name.trim()}". Try its area, e.g. "Sanjo, Kyoto".`);
                    } catch { setHotelHits([]); setHotelFindMsg('Search is offline right now.'); }
                    finally { setHotelBusy(false); }
                  }}
                >
                  {showHotelSpin ? <Spinner /> : 'Find'}
                </button>
              </div>
            </div>
            {hotelHits.length > 0 && (
              <div style={{ margin: '6px 0' }}>
                {hotelHits.slice(0, 4).map((h) => (
                  <div key={h.id} className="stop" style={{ gridTemplateColumns: '1fr auto' }}>
                    <div className="n">{h.name}<small>{h.subtitle}</small></div>
                    <button
                      type="button"
                      className="chip"
                      onClick={() => {
                        setHotelForm({ ...hotelForm, name: h.name, lat: String(h.lat), lng: String(h.lng), hint: undefined });
                        setHotelHits([]); setHotelFindMsg('');
                      }}
                    >
                      Pick
                    </button>
                  </div>
                ))}
              </div>
            )}
            {hotelFindMsg && <p className="note" role="status">{hotelFindMsg}</p>}
            {hotelForm.name.trim() && !hotelHits.length && !(Number.isFinite(parseFloat(hotelForm.lat)) && Number.isFinite(parseFloat(hotelForm.lng))) && (
              <p className="note" role="status">
                {resolveHotelPos(hotelForm.name)
                  ? 'Not placed on the map yet: it will go at the city centre, so rides to and from it are rough. Use Find to place it.'
                  : 'Not placed on the map yet, so days will start at their first stop. Use Find to place it.'}
              </p>
            )}
            {wasAt && wasAt.lat && hotelForm.name.trim() && hotelForm.name.trim() !== wasAt.name && hotelForm.lat === wasAt.lat && hotelForm.lng === wasAt.lng && !hotelHits.length && (
              <p className="note" role="status">Still placed on the map where {wasAt.name} was. If this is a different hotel, use Find to place it.</p>
            )}
            {hotelForm.hint && Number.isFinite(parseFloat(hotelForm.lat)) && !hotelHits.length && (
              <p className="note">Placed at {hotelForm.hint} for now. Use Find with your hotel's name to place it exactly.</p>
            )}
            <div className="fr"><span>Dates</span>
              <div className="two dates-two">
                <input type="date" aria-label="Hotel check-in" value={hotelForm.checkIn} onChange={(e) => setHotelForm({ ...hotelForm, checkIn: e.target.value })} />
                <input type="date" aria-label="Hotel check-out" value={hotelForm.checkOut} onChange={(e) => setHotelForm({ ...hotelForm, checkOut: e.target.value })} />
              </div>
            </div>
            <div className="fr"><span>Times</span>
              <div className="two dates-two">
                <TimePick label="Check-in from" value={hotelForm.inTime ?? DEFAULT_IN} onChange={(v) => setHotelForm({ ...hotelForm, inTime: v })} />
                <TimePick label="Check out by" value={hotelForm.outTime ?? DEFAULT_OUT} onChange={(v) => setHotelForm({ ...hotelForm, outTime: v })} />
              </div>
            </div>
            <div className="fr"><span>Booking ref</span>
              <input aria-label="Booking reference" placeholder="Optional, e.g. ABC123XYZ" value={hotelForm.ref ?? ''} onChange={(e) => setHotelForm({ ...hotelForm, ref: e.target.value })} />
            </div>
            {!datesOk && <p className="note" role="status" style={{ color: 'var(--err)' }}>Check-out has to be after check-in.</p>}
            {datesOk && overlapsStay(trip, hotelForm.checkIn, hotelForm.checkOut, hotelForm.id) && (
              <p className="note" role="status" style={{ color: 'var(--err)' }}>{overlapsStay(trip, hotelForm.checkIn, hotelForm.checkOut, hotelForm.id)} already covers some of these nights. Change the dates unless you really have two rooms.</p>
            )}
            <div className="samples">
              <button
                type="button"
                className="btn"
                style={{ fontSize: 'var(--text-3)', padding: '8px 14px' }}
                disabled={!hotelForm.name.trim() || !datesOk}
                onClick={() => {
                  setAddingHotel(false);
                  if (editing) onEditBooking(stayFromForm(hotelForm, editing));
                  else onAddBookings([stayFromForm(hotelForm)]);
                }}
              >
                {editing ? 'Save changes' : 'Save hotel stay'}
              </button>
              <button type="button" className="ghost" onClick={() => setAddingHotel(false)}>Cancel</button>
            </div>
          </div>
        </Expander>

        {/* a forwarding address shows only when the trip server has a real mail domain (EMAIL_DOMAIN) */}
        {groupActive ? (groupInboundEmail ? (
          <div className="card-b" style={{ marginTop: 10 }}>
            <div className="sh-sub">Group forwarding address</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 2 }}>
              <code style={{ flex: 1, fontSize: 'var(--text-2)', overflowWrap: 'anywhere' }}>{groupInboundEmail}</code>
              <button
                type="button"
                className="chip"
                style={{ minWidth: 74, justifyContent: 'center' }}
                onClick={() => {
                  if (!groupInboundEmail) return;
                  copyTextFallback(groupInboundEmail).then((ok) => {
                    if (!ok) return;
                    window.clearTimeout(copyTimerRef.current);
                    setCopiedAddr(true);
                    copyTimerRef.current = window.setTimeout(() => setCopiedAddr(false), 1800);
                  }).catch(() => {});
                }}
              >
                <span className={`swap ${copiedAddr ? 'done' : ''}`}><span className="swap-a"><ICopy /></span><span className="swap-b"><ICheck /></span></span>
                <span>{copiedAddr ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          </div>
        ) : null) : sync?.inboundEmail ? (
          <div className="card-b" style={{ marginTop: 10 }}>
            <div className="sh-sub">Trip forwarding address</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 2 }}>
              <code style={{ flex: 1, fontSize: 'var(--text-2)', overflowWrap: 'anywhere' }}>{sync.inboundEmail}</code>
              <button
                type="button"
                className="chip"
                style={{ minWidth: 74, justifyContent: 'center' }}
                onClick={() => {
                  copyTextFallback(sync.inboundEmail).then((ok) => {
                    if (!ok) return;
                    window.clearTimeout(copyTimerRef.current);
                    setCopiedAddr(true);
                    copyTimerRef.current = window.setTimeout(() => setCopiedAddr(false), 1800);
                  }).catch(() => {});
                }}
              >
                <span className={`swap ${copiedAddr ? 'done' : ''}`}><span className="swap-a"><ICopy /></span><span className="swap-b"><ICheck /></span></span>
                <span>{copiedAddr ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
              <button
                type="button"
                className="linkbtn"
                style={{ fontSize: 'var(--text-2)' }}
                onClick={() => {
                  onFlash('Checking for forwarded bookings…');
                  onSyncNow().catch((e: unknown) => onFlash(netText(e)));
                }}
              >
                Check forwarded emails
              </button>
            </div>
          </div>
        ) : null}

        <h2>Hotels and stays</h2>
        {hotelList(trip).length ? hotelList(trip).sort((x, y) => +(y.b.id === tonight) - +(x.b.id === tonight)).map(({ b, ci, co, nights, placeholder }) => (
          <div key={b.id} className="bk">
            <span className="ic" style={{ background: placeholder ? 'var(--mute)' : 'var(--ok)' }}><IBed /></span>
            <div>
              {b.id === tonight && <span className="tag resv-booked">Tonight</span>} <b>{b.title}</b> {placeholder ? <span className="tag warn">To book</span> : b.ref && <span className="code">{b.ref}</span>}
              <div className="d">
                <div>{ci ? fmtDay(ci.date) : '?'} → {co ? fmtDay(co.date) : '?'} · <span className="num">{nights}</span> night{nights === 1 ? '' : 's'}</div>
                <div>Check in from <span className="num">{ci?.time ?? '15:00'}</span> · check out by <span className="num">{co?.time ?? '11:00'}</span></div>
                {b.address && <div>{b.address}</div>}
                {b.addressJa && <div lang="ja">{b.addressJa}</div>}
                {b.pin && <div>PIN <span className="num">{b.pin}</span></div>}
                {b.price && <div>Total <span className="num">{fmtPrice(b.price)}</span></div>}
                {b.detail && <div>{b.detail}</div>}
              </div>
              {onTaxi && !placeholder && <button type="button" className="linkbtn" onClick={() => onTaxi(b.id)} aria-label={`${b.title}: address for a taxi`}>Address for a taxi</button>}
            </div>
            <div className="bk-acts">
              <button className="icon-btn" aria-label={`Change ${b.title}`} title="Change" onClick={() => { setHotelHits([]); setHotelFindMsg(''); setHotelForm(formOfStay(b)); setAddingHotel(true); }}><IPen /></button>
              <button className="icon-btn" aria-label={`Remove ${b.title}`} title="Remove" onClick={() => onRemoveBooking(b)}><ITrash /></button>
            </div>
          </div>
        )) : <div className="empty">No hotels booked yet</div>}
      </div>
    </div>
  );
}

/** the hotels in date order, with their nights; a "not booked yet" stay is a placeholder that keeps the days right */
export function hotelList(t: Trip) {
  return t.bookings.filter((b) => b.kind === 'hotel').map((b) => {
    const ci = b.events.find((e) => e.type === 'checkin'), co = b.events.find((e) => e.type === 'checkout');
    const nights = ci && co ? Math.max(0, tripDays(ci.date, co.date).length - 1) : 0;
    return { b, ci, co, nights, placeholder: /not booked/i.test(b.title) };
  }).sort((x, y) => (x.ci?.date ?? '').localeCompare(y.ci?.date ?? ''));
}
const stays = (t: Trip) => t.bookings.filter((b) => b.kind === 'hotel').flatMap((b) => {
  const ci = b.events.find((e) => e.type === 'checkin')?.date, co = b.events.find((e) => e.type === 'checkout')?.date;
  return ci && co ? [{ id: b.id, title: b.title, ci, co }] : [];
});

/** Dates for a new hotel: from the first night of the trip no hotel covers, to the next booked stay or the trip's end. */
export function freeNights(t: Trip): { checkIn: string; checkOut: string } {
  const s = stays(t);
  const nights = tripDays(t.start, t.end).slice(0, -1);
  const first = nights.find((n) => !s.some((x) => x.ci <= n && n < x.co));
  if (!first) return { checkIn: t.start, checkOut: t.end > t.start ? t.end : t.start };
  const next = s.map((x) => x.ci).filter((ci) => ci > first).sort()[0];
  return { checkIn: first, checkOut: next ?? t.end };
}

/** The hotel already booked for any of these nights, if one is; `but` is the stay being changed, which is not in its own way. */
export function overlapsStay(t: Trip, checkIn: string, checkOut: string, but?: string): string {
  return stays(t).find((x) => x.id !== but && x.ci < checkOut && checkIn < x.co)?.title ?? '';
}
