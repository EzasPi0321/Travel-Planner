import { fmtPrice } from './flightFormat';
import { useRef, useState } from 'react';
import { fmtDay, tripDays } from '../dates';
import { newId, resolveHotelPos } from '../import/toBookings';
import { searchJapanPlaces, type PlaceHit } from '../search/placesSearch';
import { pullSyncedTrip, type SyncConfig } from '../sync';
import type { Booking, Trip } from '../types';
import { IBed, ICheck, ICopy, ITrash, Spinner } from './icons';
import { Expander, useDelayedBusy } from './motion';
import { copyTextFallback } from '../utils/clipboard';

const DEFAULT_IN = '15:00';
const DEFAULT_OUT = '11:00';
/** a typed HH:MM, or undefined when the field was cleared or is half-filled */
const validTime = (t?: string) => (t && /^([01]\d|2[0-3]):[0-5]\d$/.test(t) ? t : undefined);

interface Props {
  trip: Trip;
  googleKey: string;
  sync: SyncConfig | null;
  groupActive: boolean;
  groupInboundEmail?: string;
  addingHotel: boolean;
  setAddingHotel: (v: boolean) => void;
  /** hint: the suggested area, when the form came from "Add booked" on a suggestion: the hotel's own name is asked for */
  hotelForm: { name: string; lat: string; lng: string; checkIn: string; checkOut: string; hint?: string; inTime?: string; outTime?: string; ref?: string };
  setHotelForm: (f: Props["hotelForm"]) => void;
  onOpenImport: () => void;
  onOpenSettings: () => void;
  onAddBookings: (bs: Booking[]) => void;
  onRemoveBooking: (b: Booking) => void;
  onSyncRemoteBookings: (remoteTrip: Trip) => void;
  onFlash: (msg: string) => void;
}

export function HotelsPane({
  trip,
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
  onSyncRemoteBookings,
  onFlash,
}: Props) {
  const [hotelHits, setHotelHits] = useState<PlaceHit[]>([]);
  const [hotelBusy, setHotelBusy] = useState(false);
  const showHotelSpin = useDelayedBusy(hotelBusy);
  /** what the last hotel search found, in words, so an empty search never looks like nothing happened */
  const [hotelFindMsg, setHotelFindMsg] = useState('');
  const [copiedAddr, setCopiedAddr] = useState(false);
  const copyTimerRef = useRef<number | undefined>(undefined);

  return (
    <div className="pane" key="hotels">
      <div className="pad">
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn" data-wide="true" style={{ flex: 1 }} onClick={onOpenImport}>Import email</button>
          <button
            className="ghost"
            aria-expanded={addingHotel}
            style={{ whiteSpace: 'nowrap' }}
            onClick={() => {
              const gap = freeNights(trip);
              setHotelForm({ name: '', lat: '', lng: '', checkIn: gap.checkIn, checkOut: gap.checkOut });
              setHotelHits([]);
              setAddingHotel(!addingHotel);
            }}
          >
            + Add hotel
          </button>
        </div>

        <Expander open={addingHotel}>
          <div className="form-pane" style={{ marginTop: 12 }}>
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
                <input type="time" aria-label="Check-in from" value={hotelForm.inTime ?? DEFAULT_IN} onChange={(e) => setHotelForm({ ...hotelForm, inTime: e.target.value })} />
                <input type="time" aria-label="Check out by" value={hotelForm.outTime ?? DEFAULT_OUT} onChange={(e) => setHotelForm({ ...hotelForm, outTime: e.target.value })} />
              </div>
            </div>
            <div className="fr"><span>Booking ref</span>
              <input aria-label="Booking reference" placeholder="Optional, e.g. HMKX2ZQHTK" value={hotelForm.ref ?? ''} onChange={(e) => setHotelForm({ ...hotelForm, ref: e.target.value })} />
            </div>
            {overlapsStay(trip, hotelForm.checkIn, hotelForm.checkOut) && (
              <p className="note" role="status" style={{ color: 'var(--err)' }}>{overlapsStay(trip, hotelForm.checkIn, hotelForm.checkOut)} already covers some of these nights. Change the dates unless you really have two rooms.</p>
            )}
            <div className="samples">
              <button
                type="button"
                className="btn"
                style={{ fontSize: 14, padding: '8px 14px' }}
                disabled={!hotelForm.name.trim() || hotelForm.checkOut <= hotelForm.checkIn}
                onClick={() => {
                  const pos = Number.isFinite(parseFloat(hotelForm.lat)) && Number.isFinite(parseFloat(hotelForm.lng))
                    ? { lat: parseFloat(hotelForm.lat), lng: parseFloat(hotelForm.lng) }
                    : resolveHotelPos(hotelForm.name);
                  const b: Booking = {
                    id: newId('b'),
                    kind: 'hotel',
                    title: hotelForm.name.trim(),
                    ...(hotelForm.ref?.trim() ? { ref: hotelForm.ref.trim() } : {}),
                    events: [
                      { type: 'checkin', date: hotelForm.checkIn, time: validTime(hotelForm.inTime) ?? DEFAULT_IN, where: hotelForm.name.trim(), pos },
                      { type: 'checkout', date: hotelForm.checkOut, time: validTime(hotelForm.outTime) ?? DEFAULT_OUT, where: hotelForm.name.trim(), pos },
                    ],
                  };
                  setAddingHotel(false);
                  onAddBookings([b]);
                }}
              >
                Save hotel stay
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
              <code style={{ flex: 1, fontSize: 12, overflowWrap: 'anywhere' }}>{groupInboundEmail}</code>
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
              <code style={{ flex: 1, fontSize: 12, overflowWrap: 'anywhere' }}>{sync.inboundEmail}</code>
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
                style={{ fontSize: 12.5 }}
                onClick={() => {
                  pullSyncedTrip(sync).then((r) => {
                    onSyncRemoteBookings(r.trip);
                    onFlash(`Checked inbox · ${r.trip.bookings.length} booking${r.trip.bookings.length === 1 ? '' : 's'}`);
                  }).catch((e) => onFlash((e as Error).message));
                }}
              >
                Check forwarded emails
              </button>
            </div>
          </div>
        ) : null}

        <h2>Hotels and stays</h2>
        {hotelList(trip).length ? hotelList(trip).map(({ b, ci, co, nights, placeholder }) => (
          <div key={b.id} className="bk">
            <span className="ic" style={{ background: placeholder ? 'var(--mute)' : 'var(--ok)' }}><IBed /></span>
            <div>
              <b>{b.title}</b> {placeholder ? <span className="tag warn">To book</span> : b.ref && <span className="code">{b.ref}</span>}
              <div className="d">
                <div>{ci ? fmtDay(ci.date) : '?'} → {co ? fmtDay(co.date) : '?'} · <span className="num">{nights}</span> night{nights === 1 ? '' : 's'}</div>
                <div>Check in from <span className="num">{ci?.time ?? '15:00'}</span> · check out by <span className="num">{co?.time ?? '11:00'}</span></div>
                {b.address && <div>{b.address}</div>}
                {b.pin && <div>PIN <span className="num">{b.pin}</span></div>}
                {b.price && <div>Total <span className="num">{fmtPrice(b.price)}</span></div>}
                {b.detail && <div>{b.detail}</div>}
              </div>
            </div>
            <button className="icon-btn" aria-label={`Remove ${b.title}`} onClick={() => onRemoveBooking(b)}>
              <ITrash />
            </button>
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
  return ci && co ? [{ title: b.title, ci, co }] : [];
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

/** The hotel already booked for any of these nights, if one is. */
export function overlapsStay(t: Trip, checkIn: string, checkOut: string): string {
  return stays(t).find((x) => x.ci < checkOut && checkIn < x.co)?.title ?? '';
}
