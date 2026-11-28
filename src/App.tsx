import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { useTrip } from './store';
import type { Booking, BookingEvent, ISODate, LatLng, Place, Trip } from './types';
import { tripDays, fmtDay, toHM, hm, toMin } from './dates';
import { seedTrip } from './data/seed';
import { ImportSheet } from './ui/ImportSheet';
import { AddPlaceSheet } from './ui/AddPlaceSheet';
import { DirectionsSheet } from './ui/DirectionsSheet';
import { SettingsSheet, loadGoogleKey, loadKey } from './ui/SettingsSheet';
import { MapView, type Line, type Pin } from './ui/MapView';
import { IBed, IGear, IMove, INav, IPlane, IPlus, ITrash } from './ui/icons';
import { localEvents, newId, resolveHotelPos } from './import/toBookings';
import { AI_MODEL } from './import/model';
import { autoPlan, applyPlan } from './plan/autoplan';
import { addBookings, addPlace, movePlace, removeBooking, removePlace, setDates, simulateTrip, summarize, updatePlace } from './plan/trip';
import { dayEndpoints, type BasePoint, type DaySim, type Row } from './plan/schedule';
import { FEATURES, FoodSheet, ExpensesPane, downloadIcs, resetFeatures } from './features';
import { loadSync, pullSyncedTrip, pushSyncedTrip, saveSync, type SyncConfig } from './sync';
import { searchJapanPlaces, type PlaceHit } from './search/placesSearch';
import { localHotelSuggestions, type HotelSuggestion } from './import/hotelSearch';

const DAY_COLORS = ['#2F5D8A', '#B3261E', '#3B7D4F', '#8A5A9E', '#B5651D', '#1F7A7A', '#6B4E2E'];
const dayColor = (i: number) => DAY_COLORS[i % DAY_COLORS.length];
const EVENT_LABEL: Record<BookingEvent['type'], string> = { arrive: 'Land', depart: 'Fly out', checkin: 'Check in', checkout: 'Check out' };
const PROBLEM: Record<string, string> = { closed: 'Closed this day', 'too-late': 'Closes before you finish', 'before-open': 'Opens after this time', 'wrong-day': 'Misses its ticket time', 'over-time': 'Runs past the end of the day' };

type Modal =
  | { kind: 'import' } | { kind: 'add'; picked: LatLng | null; draft?: Partial<Place> } | { kind: 'edit'; place: Place; picked: LatLng | null } | { kind: 'settings' }
  | { kind: 'dir'; to: LatLng & { name: string }; base?: LatLng & { name: string } } | { kind: 'food'; place: Place; meal: 'lunch' | 'dinner'; at: number } | null;

export function App() {
  const { trip, update, saved, reset } = useTrip(seedTrip);
  const [tab, setTab] = useState<'plan' | 'bookings' | 'money'>('plan');
  const [modal, setModal] = useState<Modal>(null);
  const [banner, setBanner] = useState<{ text: string; undo?: Trip; settings?: boolean } | null>(null);
  const [toast, setToast] = useState('');
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const [picking, setPicking] = useState<{ edit?: Place; draft?: Partial<Place> } | null>(null);
  const [tall, setTall] = useState(false);
  const [apiKey, setApiKey] = useState(loadKey);
  const [googleKey, setGoogleKey] = useState(loadGoogleKey);
  const [sync, setSync] = useState<SyncConfig | null>(loadSync);
  const [planKey, setPlanKey] = useState(0);
  const [resets, setResets] = useState(0); // remounts feature panes after Start over, so nothing held in memory survives
  const [addingHotel, setAddingHotel] = useState(false);
  const [hotelForm, setHotelForm] = useState({ name: '', lat: '', lng: '', checkIn: trip.start, checkOut: trip.end > trip.start ? trip.end : trip.start });
  const [hotelHits, setHotelHits] = useState<PlaceHit[]>([]);
  const [hotelBusy, setHotelBusy] = useState(false);
  const [aiHotels, setAiHotels] = useState<HotelSuggestion[] | null>(null);
  const [aiHotelBusy, setAiHotelBusy] = useState(false);
  const [aiHotelErr, setAiHotelErr] = useState('');
  const pullingRef = useRef(false);

  const days = tripDays(trip.start, trip.end);
  const byId = useMemo(() => new Map(trip.places.map((p) => [p.id, p])), [trip.places]);
  const sims = useMemo(() => simulateTrip(trip), [trip]);
  const summary = useMemo(() => (trip.planned ? summarize(trip) : null), [trip]);
  // the Anthropic SDK loads only for people who saved a key
  const reader = useMemo(() => (apiKey ? async (text: string) => (await import('./import/claude')).aiReader(apiKey)(text) : undefined), [apiKey]);

  const flash = (s: string) => { setToast(s); window.setTimeout(() => setToast(''), 2600); };

  // When sync is connected, push local edits in the background without clobbering server-forwarded bookings.
  useEffect(() => {
    if (!sync) return;
    if (pullingRef.current) { pullingRef.current = false; return; }
    const timer = window.setTimeout(() => {
      pushSyncedTrip(sync, trip).then((remote) => {
        if (remote.trip.bookings.length > trip.bookings.length) {
          pullingRef.current = true;
          update(() => remote.trip);
          flash('Synced forwarded booking from email');
        }
      }).catch(() => { /* offline or server unreachable; local storage keeps everything */ });
    }, 500);
    return () => window.clearTimeout(timer);
  }, [sync, trip, update]);

  const runPlan = useCallback((weight: 0 | 1 | 2, t: Trip = trip) => {
    const r = autoPlan(t, weight);
    const next = { ...applyPlan(t, r, weight), unplacedWhy: Object.fromEntries(r.unplaced.map((u) => [u.id, u.why])) };
    update(() => next);
    setFresh(new Set(Object.values(r.days).flat()));
    setPlanKey((k) => k + 1);
    const used = Object.values(r.days).filter((d) => d.length).length;
    flash(r.unplaced.length ? `Planned ${used} days · ${r.unplaced.length} did not fit` : `Planned ${used} days · every rule kept`);
    return next;
  }, [trip, update]);

  const undoPlan = () => update((t) => (t.before ? { ...t, ...t.before, planned: false, before: undefined, unplacedWhy: undefined } : t));

  function onAddBookings(bs: Booking[]) {
    setModal(null);
    const before = trip;
    const r = addBookings(trip, bs);
    let next = r.trip;
    const msgs: string[] = [];
    if (r.skipped) msgs.push(`Skipped ${r.skipped} already in this trip.`);
    if (r.stretched.includes('end')) msgs.push(`Trip now ends ${fmtDay(next.end)} to fit your booking.`);
    if (r.stretched.includes('start')) msgs.push(`Trip now starts ${fmtDay(next.start)}.`);
    const added = bs.length - r.skipped;
    if (added && next.planned) { next = runPlan(next.weight, next); msgs.push('Auto-Plan re-ran around your bookings.'); } else update(() => next);
    if (added && !msgs.length) msgs.push(`Added ${added} booking${added > 1 ? 's' : ''}.`);
    const hotel = added > 0 && bs.some((b) => b.kind === 'hotel');
    if (hotel) msgs.push('Daily routes now start and end at your booked hotel.');
    setBanner({ text: msgs.join(' '), undo: r.stretched.length || added ? before : undefined });
    setTab('plan');
  }

  const onDrop = (to: ISODate | 'wish', index?: number) => (e: DragEvent) => {
    e.preventDefault(); e.stopPropagation();
    const id = e.dataTransfer.getData('text/place');
    if (id) update((t) => movePlace(t, id, to, index));
  };

  // ---- map ----
  const pins: Pin[] = [];
  const lines: Line[] = [];
  const dayBasesSeen = new Map<string, BasePoint>();
  sims.forEach((s, i) => {
    const c = dayColor(i);
    const ep = dayEndpoints(trip, s.date);
    dayBasesSeen.set(`${ep.start.name}|${ep.start.lat}|${ep.start.lng}`, ep.start);
    dayBasesSeen.set(`${ep.end.name}|${ep.end.lat}|${ep.end.lng}`, ep.end);
    let prev: LatLng = ep.start;
    s.rows.forEach((r, j) => {
      pins.push({ id: r.place.id, pos: r.place, color: c, text: String(j + 1), label: `${fmtDay(s.date)} · ${r.place.name}`, kind: 'stop' });
      lines.push({ id: `${s.date}-${j}`, points: [prev, r.place], color: c, dashed: r.leg.walk });
      prev = r.place;
    });
    if (s.rows.length && s.back) lines.push({ id: `${s.date}-back`, points: [prev, ep.end], color: c, dashed: s.back.walk });
  });
  for (const id of [...trip.wishlist, ...trip.unplaced]) { const p = byId.get(id); if (p) pins.push({ id, pos: p, color: trip.unplaced.includes(id) ? '#B3261E' : '#8b8579', text: trip.unplaced.includes(id) ? '!' : '·', label: p.name, kind: 'wish' }); }
  const allBases = [...dayBasesSeen.values()];
  if (!allBases.length) allBases.push(trip.base);
  allBases.forEach((b, k) => pins.push({ id: `_base_${k}`, pos: b, color: 'var(--ink)', text: 'H', label: `Hotel: ${b.name}`, kind: 'base' }));

  const nights = Math.max(0, days.length - 1);
  const hotelBookings = trip.bookings.filter((b) => b.kind === 'hotel');
  const hotelAdvice = useMemo(() => (hotelBookings.length ? [] : aiHotels ?? localHotelSuggestions(trip)), [hotelBookings.length, aiHotels, trip]);

  const askClaudeHotels = async () => {
    if (!apiKey) { setModal({ kind: 'settings' }); return; }
    setAiHotelBusy(true); setAiHotelErr('');
    try {
      const { aiHotelSuggestions } = await import('./import/hotelAdvisor');
      const res = await aiHotelSuggestions(apiKey, trip);
      setAiHotels(res);
    } catch (e) {
      setAiHotelErr((e as Error).message);
    } finally {
      setAiHotelBusy(false);
    }
  };

  const outsideBookings = useMemo(
    () => trip.bookings.flatMap((b) => localEvents(b).filter((e) => !days.includes(e.date)).map((e) => ({ b, e }))),
    [trip.bookings, days],
  );
  const handleMove = useCallback((id: string, to: ISODate | 'wish' | 'remove' | 'edit') => {
    if (to === 'edit') {
      const p = byId.get(id);
      if (p) setModal({ kind: 'edit', place: p, picked: null });
      return;
    }
    update((t) => (to === 'remove' ? removePlace(t, id) : movePlace(t, id, to)));
  }, [byId, update]);

  return (
    <div className="app">
      <aside className={`side ${tall ? 'tall' : ''}`}>
        <button className="handle" onClick={() => setTall(!tall)} aria-label={tall ? 'Show more map' : 'Show more list'} />
        <div className="head">
          <div className="title-row">
            <div style={{ flex: 1 }}>
              <div className="eyebrow">
                {trip.travellers} traveller{trip.travellers > 1 ? 's' : ''} · {hotelBookings.length === 1 ? hotelBookings[0].title : hotelBookings.length > 1 ? `${hotelBookings.length} hotels` : 'no hotel booked yet'}
              </div>
              <h1>{trip.name}</h1>
            </div>
            <button className="icon-btn" onClick={() => setModal({ kind: 'settings' })} aria-label="Settings"><IGear /></button>
          </div>
          <div className="dates">
            <label>Start<input type="date" value={trip.start} onChange={(e) => { setBanner(null); update((t) => setDates(t, e.target.value, t.end < e.target.value ? e.target.value : t.end)); }} /></label>
            <label>End<input type="date" value={trip.end} min={trip.start} onChange={(e) => { setBanner(null); update((t) => setDates(t, t.start, e.target.value)); }} /></label>
            <div className="nights"><b>{days.length} day{days.length === 1 ? '' : 's'}</b>, {nights} night{nights === 1 ? '' : 's'}</div>
          </div>
          {banner && <div className="banner"><span>{banner.text}{banner.settings && <> <button className="linkbtn" onClick={() => setModal({ kind: 'settings' })}>Settings</button>.</>}{banner.undo && <> <button className="linkbtn" onClick={() => { update(() => banner.undo!); setBanner(null); }}>Undo</button></>}</span><button className="xbtn" onClick={() => setBanner(null)} aria-label="Dismiss">×</button></div>}
          {!saved && <div className="banner"><span>This browser is not saving (private mode or storage blocked). Changes will be lost on reload.</span></div>}
        </div>
        <div className="tabs" role="tablist">
          <button role="tab" aria-selected={tab === 'plan'} onClick={() => setTab('plan')}>Plan</button>
          <button role="tab" aria-selected={tab === 'bookings'} onClick={() => setTab('bookings')}>Bookings{trip.bookings.length ? <span className="cnt" style={{ background: 'var(--ink)' }}>{trip.bookings.length}</span> : null}</button>
          {ExpensesPane && <button role="tab" aria-selected={tab === 'money'} onClick={() => setTab('money')}>Money</button>}
        </div>

        {tab === 'money' && ExpensesPane ? (
          <div className="pane" key={`money-${resets}`}><ExpensesPane travellers={trip.travellers} today={days.find((d) => d >= new Date().toISOString().slice(0, 10)) ?? trip.start} /></div>
        ) : tab === 'plan' ? (
          <div className="pane" key="plan">
            <PlanControls trip={trip} summary={summary} onPlan={() => runPlan(trip.weight)} onUndo={undoPlan}
              onWeight={(w) => (trip.planned ? runPlan(w) : update((t) => ({ ...t, weight: w })))} onAdd={() => setModal({ kind: 'add', picked: null })} />
            {hotelBookings.length === 0 && (
              <section className="day" aria-label="Hotel suggestions">
                <div className="card-b" style={{ marginTop: 0 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <div>
                      <div className="eyebrow">No hotel booked yet</div>
                      <b>Where to stay for your activities</b>
                    </div>
                    <button className="chip" style={{ background: 'var(--ink)', color: '#fff', borderColor: 'var(--ink)' }} disabled={aiHotelBusy} onClick={askClaudeHotels}>
                      {aiHotelBusy ? 'Asking Claude…' : apiKey ? 'Ask Claude for hotels' : 'Link Claude key for AI picks'}
                    </button>
                  </div>
                  <p className="note" style={{ margin: '6px 0' }}>
                    {aiHotels ? `Claude suggestions (${AI_MODEL}) — check live rates on Trip.com & Booking.com:` : 'Best areas based on your activities (add a hotel in Bookings once booked):'}
                  </p>
                  {aiHotelErr && <p className="note" style={{ color: 'var(--accent)' }}>{aiHotelErr}</p>}
                  {hotelAdvice.map((s, idx) => (
                    <div key={idx} className="stop" style={{ gridTemplateColumns: '1fr auto', alignItems: 'center' }}>
                      <div>
                        <div className="n"><b>{s.hotelIdea}</b> <small>{s.city} · {fmtDay(s.checkIn)} – {fmtDay(s.checkOut)}</small></div>
                        <div className="note">{s.why}</div>
                        <div className="samples" style={{ marginTop: 6 }}>
                          <a className="chip" style={{ textDecoration: 'none' }} href={s.bookingUrl} target="_blank" rel="noopener noreferrer">Booking.com ↗</a>
                          <a className="chip" style={{ textDecoration: 'none' }} href={s.tripUrl} target="_blank" rel="noopener noreferrer">Trip.com ↗</a>
                          <button className="chip" onClick={() => {
                            setHotelForm({ name: s.hotelIdea, lat: String(s.lat), lng: String(s.lng), checkIn: s.checkIn, checkOut: s.checkOut });
                            setAddingHotel(true);
                            setTab('bookings');
                          }}>+ Booked this</button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}
            {sims.map((s, i) => (
              <DayBlock key={s.date} sim={s} index={i} trip={trip} fresh={fresh} planKey={planKey} onDrop={onDrop}
                onMove={handleMove}
                onDir={(to) => setModal({ kind: 'dir', to, base: dayEndpoints(trip, s.date).start })}
                onFood={(place, meal, at) => setModal({ kind: 'food', place, meal, at })} />
            ))}
            {outsideBookings.length > 0 && (
              <section className="day" aria-label="Outside your dates">
                <h3><span className="dot" style={{ background: 'var(--accent)' }} />Outside your dates<span className="meta">{outsideBookings.length}</span></h3>
                <div className="note" style={{ marginBottom: 4 }}>Change your trip dates to include these, or remove the booking in Bookings.</div>
                {outsideBookings.map(({ b, e }, k) => (
                  <div key={k} className="stop bkg">
                    <div className="t">{e.time}</div>
                    <div>
                      <div className="n"><b>{EVENT_LABEL[e.type]}</b><small>{e.where}</small></div>
                      <div className="tags"><span className="tag warn">{fmtDay(e.date)}</span><span className={`tag ${b.kind === 'flight' ? 'fl' : 'ht'}`}>{b.kind}{b.ref ? ` · ${b.ref}` : ''}</span></div>
                    </div>
                    <div className="acts"><button className="dir" onClick={() => setModal({ kind: 'dir', to: e.pos ? { ...e.pos, name: e.where } : { ...trip.base, name: b.title } })} aria-label={`Directions to ${e.where}`}><INav /><span>Directions</span></button></div>
                  </div>
                ))}
              </section>
            )}
            <Bucket title="Did not fit" note="Auto-Plan kept every rule, so these were left out. Move one to a day yourself, add a day, or remove a stop."
              ids={trip.unplaced} trip={trip} why={trip.unplacedWhy} onDrop={onDrop('wish')} onMove={handleMove} onDir={(to) => setModal({ kind: 'dir', to })} tone="warn" />
            <Bucket title="Wishlist" note={trip.wishlist.length ? 'Not on a day yet. Tap Smart Auto-Plan, or drag one onto a day.' : 'Empty. Add places with the button above.'}
              ids={trip.wishlist} trip={trip} onDrop={onDrop('wish')} onMove={handleMove} onDir={(to) => setModal({ kind: 'dir', to })} />
            <p className="note" style={{ padding: '8px 20px 40px' }}>Times and fares are estimates from distance. Opening hours are typical and can change. Use Directions for live routes.</p>
          </div>
        ) : (
          <div className="pane" key="bookings"><div className="pad">
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="btn" style={{ flex: 1 }} onClick={() => setModal({ kind: 'import' })}>Import email</button>
              <button className="ghost" style={{ whiteSpace: 'nowrap' }} onClick={() => {
                setHotelForm({ name: '', lat: '', lng: '', checkIn: trip.start, checkOut: trip.end > trip.start ? trip.end : trip.start });
                setHotelHits([]);
                setAddingHotel(!addingHotel);
              }}>+ Add hotel</button>
            </div>
            {addingHotel && (
              <div className="card-b" style={{ marginTop: 10 }}>
                <div className="eyebrow">Add a hotel stay</div>
                <div className="fr" style={{ opacity: 1, animation: 'none' }}><span>Hotel</span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <input value={hotelForm.name} placeholder="e.g. Hotel Gracery Shinjuku or Kyoto" onChange={(e) => setHotelForm({ ...hotelForm, name: e.target.value })} />
                    <button type="button" className="ghost" style={{ whiteSpace: 'nowrap' }} disabled={!hotelForm.name.trim() || hotelBusy} onClick={async () => {
                      setHotelBusy(true);
                      try { setHotelHits(await searchJapanPlaces(hotelForm.name, googleKey || undefined)); }
                      catch { setHotelHits([]); }
                      finally { setHotelBusy(false); }
                    }}>{hotelBusy ? '…' : 'Find'}</button>
                  </div>
                </div>
                {hotelHits.length > 0 && (
                  <div style={{ margin: '6px 0' }}>
                    {hotelHits.slice(0, 4).map((h) => (
                      <div key={h.id} className="stop" style={{ gridTemplateColumns: '1fr auto' }}>
                        <div className="n">{h.name}<small>{h.subtitle}</small></div>
                        <button type="button" className="chip" onClick={() => {
                          setHotelForm({ ...hotelForm, name: h.name, lat: String(h.lat), lng: String(h.lng) });
                          setHotelHits([]);
                        }}>Pick</button>
                      </div>
                    ))}
                  </div>
                )}
                <div className="fr" style={{ opacity: 1, animation: 'none' }}><span>Dates</span>
                  <div className="two">
                    <input type="date" aria-label="Hotel check-in" value={hotelForm.checkIn} onChange={(e) => setHotelForm({ ...hotelForm, checkIn: e.target.value })} />
                    <input type="date" aria-label="Hotel check-out" value={hotelForm.checkOut} onChange={(e) => setHotelForm({ ...hotelForm, checkOut: e.target.value })} />
                  </div>
                </div>
                <div className="samples">
                  <button type="button" className="btn" style={{ fontSize: 14, padding: '8px 14px' }}
                    disabled={!hotelForm.name.trim() || hotelForm.checkOut <= hotelForm.checkIn}
                    onClick={() => {
                      const pos = Number.isFinite(parseFloat(hotelForm.lat)) && Number.isFinite(parseFloat(hotelForm.lng))
                        ? { lat: parseFloat(hotelForm.lat), lng: parseFloat(hotelForm.lng) }
                        : resolveHotelPos(hotelForm.name);
                      const b: Booking = {
                        id: newId('b'),
                        kind: 'hotel',
                        title: hotelForm.name.trim(),
                        events: [
                          { type: 'checkin', date: hotelForm.checkIn, time: '15:00', where: hotelForm.name.trim(), pos },
                          { type: 'checkout', date: hotelForm.checkOut, time: '11:00', where: hotelForm.name.trim(), pos },
                        ],
                      };
                      setAddingHotel(false);
                      onAddBookings([b]);
                    }}>Save hotel stay</button>
                  <button type="button" className="ghost" onClick={() => setAddingHotel(false)}>Cancel</button>
                </div>
              </div>
            )}
            <p className="note">Paste a flight or hotel confirmation email{apiKey ? <>; {AI_MODEL} reads it with your key</> : <>; it is read on this device</>}.</p>
            {sync ? (
              <div className="card-b" style={{ marginBottom: 12 }}>
                <div className="eyebrow">Email forwarding active</div>
                <div className="note" style={{ marginTop: 4 }}>Forward confirmations to <b style={{ userSelect: 'all' }}>{sync.inboundEmail}</b> · Sync code: <b>{sync.tripId}</b></div>
                <div className="samples">
                  <button className="chip" onClick={() => { navigator.clipboard?.writeText(sync.inboundEmail); flash('Forwarding address copied'); }}>Copy address</button>
                  <button className="chip" onClick={() => {
                    pullSyncedTrip(sync).then((r) => {
                      pullingRef.current = true;
                      update(() => r.trip);
                      flash(`Checked inbox · ${r.trip.bookings.length} booking${r.trip.bookings.length === 1 ? '' : 's'}`);
                    }).catch((e) => flash((e as Error).message));
                  }}>Check forwarded emails</button>
                </div>
              </div>
            ) : (
              <p className="note">Want a trip forwarding address (<code>trip-xxxx@...</code>) and multi-device sync? Connect your sync server in <button className="linkbtn" onClick={() => setModal({ kind: 'settings' })}>Settings</button>.</p>
            )}
            <h2>Your bookings</h2>
            {trip.bookings.length ? trip.bookings.map((b) => (
              <div key={b.id} className="bk">
                <span className="ic" style={{ background: b.kind === 'flight' ? 'var(--blue)' : 'var(--green)' }}>{b.kind === 'flight' ? <IPlane /> : <IBed />}</span>
                <div><b>{b.title}</b> {b.ref && <span className="code">{b.ref}</span>}
                  <div className="d">{b.events.map((e, i) => <div key={i}>{EVENT_LABEL[e.type]} {fmtDay(e.date)} {e.time} · {e.where}</div>)}{b.price && <div>{b.price}</div>}</div>
                </div>
                <button className="icon-btn" aria-label={`Remove ${b.title}`} onClick={() => { const before = trip; update((t) => removeBooking(t, b.id)); setBanner({ text: `Removed ${b.title}.`, undo: before }); }}><ITrash /></button>
              </div>
            )) : <div className="empty">No bookings yet. Import your flight and hotel emails and the days will shape around them.</div>}
          </div></div>
        )}
      </aside>

      <main className="mapwrap">
        <MapView pins={pins} lines={lines} googleKey={googleKey || undefined} fitKey={`${trip.places.length}-${planKey}-${allBases.map((b) => b.name).join(',')}`}
          onPick={picking ? (pos) => { const p = picking; setPicking(null); setModal(p.edit ? { kind: 'edit', place: p.edit, picked: pos } : { kind: 'add', picked: pos, draft: p.draft }); } : undefined}
          onPin={picking ? undefined : (id) => { const p = id.startsWith('_base_') ? allBases[+id.slice(6)] : byId.get(id); if (p) setModal({ kind: 'dir', to: p }); }} />
        {picking && <div className="toast" style={{ pointerEvents: 'auto' }}>Tap the map where the place is · <button className="linkbtn" style={{ color: '#fff' }} onClick={() => { const p = picking; setPicking(null); setModal(p.edit ? { kind: 'edit', place: p.edit, picked: null } : { kind: 'add', picked: null, draft: p.draft }); }}>Cancel</button></div>}
        {toast && !picking && <div className="toast" role="status">{toast}</div>}
        <div className="legend" aria-hidden>
          {sims.map((s, i) => (s.rows.length ? <div key={s.date}><i style={{ background: dayColor(i) }} />{fmtDay(s.date)}</div> : null))}
          {trip.wishlist.length > 0 && <div><i style={{ background: '#8b8579' }} />Wishlist</div>}
          <div className="note" style={{ marginTop: 4 }}>— train · · · walk</div>
        </div>
      </main>

      {modal?.kind === 'import' && <ImportSheet onClose={() => setModal(null)} onAdd={onAddBookings} aiReader={reader} aiName={AI_MODEL} googleKey={googleKey || undefined} />}
      {modal?.kind === 'add' && <AddPlaceSheet have={new Set(trip.places.map((p) => p.id))} draft={modal.draft} picked={modal.picked} googleKey={googleKey || undefined} onClose={() => setModal(null)}
        onPickMode={(draft) => { setModal(null); setPicking({ draft }); setTall(false); }}
        onAdd={(p) => { update((t) => addPlace(t, p)); setModal(null); flash(`${p.name} added to the wishlist`); }} />}
      {modal?.kind === 'edit' && <AddPlaceSheet have={new Set(trip.places.map((p) => p.id))} editing={modal.place} picked={modal.picked} googleKey={googleKey || undefined} onClose={() => setModal(null)}
        onPickMode={(draft) => { setModal(null); setPicking({ edit: { ...modal.place, ...draft } }); setTall(false); }}
        onAdd={(p) => { update((t) => updatePlace(t, p)); setModal(null); flash(`${p.name} updated`); }} />}
      {modal?.kind === 'dir' && <DirectionsSheet to={modal.to} base={modal.base ?? trip.base} onClose={() => setModal(null)} />}
      {modal?.kind === 'food' && FoodSheet && <FoodSheet place={modal.place} meal={modal.meal} at={modal.at} onClose={() => setModal(null)} />}
      {modal?.kind === 'settings' && <SettingsSheet trip={trip} onTrip={update} onKey={setApiKey} onGoogleKey={setGoogleKey} sync={sync} onSync={setSync}
        onReset={() => { reset(); resetFeatures(); saveSync(null); setSync(null); setResets((n) => n + 1); setBanner(null); }} onClose={() => setModal(null)} />}
    </div>
  );
}

function PlanControls({ trip, summary, onPlan, onUndo, onWeight, onAdd }: { trip: Trip; summary: ReturnType<typeof summarize> | null; onPlan: () => void; onUndo: () => void; onWeight: (w: 0 | 1 | 2) => void; onAdd: () => void }) {
  const labels = ['Fastest', 'Balanced', 'Cheapest'];
  const count = trip.places.length;
  return (
    <div className="pad" style={{ paddingBottom: 12, borderBottom: '1px solid var(--line)' }}>
      <div style={{ display: 'flex', gap: 8 }}>
        <button className={`btn ${trip.planned ? 'ink' : ''}`} style={{ flex: 1 }} onClick={onPlan} disabled={!count}>{trip.planned ? 'Plan again' : 'Smart Auto-Plan'}</button>
        <button className="ghost" onClick={onAdd} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' }}><IPlus />Add place</button>
      </div>
      <div style={{ marginTop: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: 'var(--mute)' }}>
          {labels.map((l, i) => <span key={l} style={trip.weight === i ? { color: 'var(--ink)', fontWeight: 600 } : undefined}>{l}</span>)}
        </div>
        <input type="range" min={0} max={2} step={1} value={trip.weight} onChange={(e) => onWeight(+e.target.value as 0 | 1 | 2)} aria-label="Fastest, balanced or cheapest" style={{ width: '100%', accentColor: 'var(--accent)' }} />
        <div className="note">{['Train whenever it is quicker.', 'Walk anything under 15 minutes.', 'Walk up to 28 minutes to save fares.'][trip.weight]}</div>
      </div>
      {summary ? (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6, marginTop: 10 }}>
            <Stat big={summary.savedMin >= 0 ? hm(summary.savedMin) : `−${hm(-summary.savedMin)}`} small="less moving" hl />
            <Stat big={`¥${Math.max(0, summary.savedYen).toLocaleString()}`} small={`fares saved${summary.travellers > 1 ? `, ${summary.travellers} ppl` : ''}`} hl />
            <Stat big={hm(Math.round(summary.moveMin / Math.max(1, tripDays(trip.start, trip.end).length)))} small="moving a day" />
            <Stat big={`${summary.walks}/${summary.legs}`} small="legs on foot" />
          </div>
          {summary.tokyoOnly ? (
            <div className="banner" style={{ animation: 'none' }}><span><b>{summary.pass.save > 0 ? 'Buy: ' : 'Best: '}{summary.pass.best.label}.</b> {summary.pass.save > 0 ? `Saves about ¥${summary.pass.save.toLocaleString()} each against ¥${summary.pass.payg.toLocaleString()} pay as you go. Covers Tokyo Metro and Toei lines only.` : `Your rides come to about ¥${summary.pass.payg.toLocaleString()} each, less than any pass.`}</span></div>
          ) : (
            <div className="banner" style={{ animation: 'none' }}><span><b>Use an IC card (Suica, PASMO or ICOCA).</b> Estimated local transit across your cities: about ¥{summary.pass.payg.toLocaleString()} per person (Shinkansen/inter-city trains not included).</span></div>
          )}
          <p className="note" style={{ margin: '6px 0 0' }}>Saved against your order before Auto-Plan with every leg by train. <button className="linkbtn" onClick={onUndo}>Undo Auto-Plan</button>{downloadIcs && <> · <button className="linkbtn" onClick={() => downloadIcs?.(trip)}>Add to calendar</button></>}</p>
        </>
      ) : (
        <p className="note" style={{ margin: '8px 0 0' }}>{count ? `${count} places. Auto-Plan sorts them into days by area, keeps closed days, opening hours, tickets and flights, and counts the time and yen it saves.` : 'Add places to start.'}</p>
      )}
    </div>
  );
}

const Stat = ({ big, small, hl }: { big: string; small: string; hl?: boolean }) => (
  <div style={{ background: 'var(--bg)', border: '1px solid var(--line)', borderRadius: 8, padding: '7px 8px' }}>
    <b style={{ display: 'block', fontFamily: 'var(--mono)', fontSize: 15, color: hl ? 'var(--accent)' : undefined, fontVariantNumeric: 'tabular-nums' }}>{big}</b>
    <small style={{ color: 'var(--mute)', fontSize: 11, lineHeight: 1.15, display: 'block' }}>{small}</small>
  </div>
);

interface DayProps { sim: DaySim; index: number; trip: Trip; fresh: Set<string>; planKey: number; onDrop: (to: ISODate | 'wish', i?: number) => (e: DragEvent) => void; onMove: (id: string, to: ISODate | 'wish' | 'remove' | 'edit') => void; onDir: (to: LatLng & { name: string }) => void; onFood: (p: Place, meal: 'lunch' | 'dinner', at: number) => void }

function DayBlock({ sim, index, trip, fresh, planKey, onDrop, onMove, onDir, onFood }: DayProps) {
  const [over, setOver] = useState(false);
  const events = trip.bookings.flatMap((b) => localEvents(b).filter((e) => e.date === sim.date).map((e) => ({ b, e })));
  type Item = { at: number; node: ReactNode };
  const items: Item[] = sim.rows.map((r, j) => ({ at: r.start - 0.1, node: <StopRow key={r.place.id} r={r} j={j} date={sim.date} windowStart={sim.window.start} trip={trip} fresh={fresh.has(r.place.id)} planKey={planKey} onDrop={onDrop} onMove={onMove} onDir={onDir} onFood={onFood} /> }));
  events.forEach(({ b, e }, k) => items.push({ at: toMin(e.time), node: (
    <div key={`e${k}`} className="stop bkg">
      <div className="t">{e.time}</div>
      <div><div className="n"><b>{EVENT_LABEL[e.type]}</b><small>{e.where}</small></div><div className="tags"><span className={`tag ${b.kind === 'flight' ? 'fl' : 'ht'}`}>{b.kind}{b.ref ? ` · ${b.ref}` : ''}</span></div></div>
      <div className="acts"><button className="dir" onClick={() => onDir(e.pos ? { ...e.pos, name: e.where } : { ...trip.base, name: b.title })} aria-label={`Directions to ${e.where}`}><INav /><span>Directions</span></button></div>
    </div>) }));
  items.sort((a, b) => a.at - b.at);
  const w = sim.window;
  const ep = dayEndpoints(trip, sim.date);
  const movedHotel = ep.start.name !== ep.end.name;
  return (
    <section className={`day ${over ? 'drop' : ''}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { setOver(false); onDrop(sim.date)(e); }} aria-label={`Day ${index + 1}`}>
      <h3><span className="dot" style={{ background: sim.rows.length ? dayColor(index) : 'var(--gray, #9a9488)' }} />Day {index + 1} · {fmtDay(sim.date)}<span className="meta">{sim.rows.length ? `${hm(sim.moveMin)} moving${sim.yen ? ` · ¥${sim.yen}` : ''}` : ''}</span></h3>
      {(w.why || movedHotel) && <div className="zone">{movedHotel ? `From ${ep.start.name} → ${ep.end.name}${w.why ? ` · ` : ''}` : ''}{w.why ? `Free from ${toHM(w.start)} to ${toHM(w.end)}: ${w.why}.` : ''}</div>}
      {items.length ? items.map((it) => it.node) : <div className="empty">{w.end - w.start < 60 ? 'No free time this day.' : 'Nothing planned. Drag a place here.'}</div>}
      {sim.rows.length > 0 && sim.back && <div className={`leg ${sim.back.walk ? 'walk' : ''}`}>{sim.back.mode} {sim.back.min} min back to {ep.end.name}, about {toHM(sim.backAt)}</div>}
    </section>
  );
}

function StopRow({ r, j, date, windowStart, trip, fresh, planKey, onDrop, onMove, onDir, onFood }: { r: Row; j: number; date: ISODate; windowStart: number; trip: Trip; fresh: boolean; planKey: number } & Pick<DayProps, 'onDrop' | 'onMove' | 'onDir' | 'onFood'>) {
  const p = r.place;
  const [dragging, setDragging] = useState(false);
  const tags: ReactNode[] = [];
  if (p.fixed) tags.push(<span key="f" className="tag lock">ticket {fmtDay(p.fixed.date)} {p.fixed.time}</span>);
  r.problems.forEach((pr) => tags.push(<span key={pr} className="tag warn">{PROBLEM[pr]}</span>));
  if (!r.problems.includes('closed') && p.closedNote) tags.push(<span key="o" className="tag">open today</span>);
  if (r.wait >= 10) tags.push(<span key="w" className="tag">wait {r.wait} min{p.open && r.start === toMin(p.open) ? ' for opening' : ''}</span>);
  const meal = p.meal ?? (r.start <= 13 * 60 && r.end >= 11 * 60 + 30 ? 'lunch' : r.end >= 18 * 60 ? 'dinner' : null);
  if (meal && FEATURES.food) tags.push(<button key="m" className="tag meal" onClick={() => onFood(p, meal, meal === 'lunch' ? Math.max(r.end, 11 * 60 + 30) : Math.max(r.end, 18 * 60))}>{meal === 'lunch' ? 'Lunch' : 'Dinner'} nearby →</button>);
  const leaveAt = r.arrive - r.leg.min;
  return (
    <>
      <div className={`leg ${r.leg.walk ? 'walk' : ''}`}>{j === 0 && leaveAt > windowStart ? `leave ${toHM(leaveAt)} · ` : ''}{r.leg.mode} {r.leg.min} min{r.leg.yen ? ` · ¥${r.leg.yen}` : ''}</div>
      <div className={`stop ${fresh ? 'fresh' : ''} ${dragging ? 'dragging' : ''}`} key={`${p.id}-${planKey}`} draggable
        style={fresh ? { animationDelay: `${0.05 * j}s` } : undefined}
        onDragStart={(e) => { e.dataTransfer.setData('text/place', p.id); e.dataTransfer.effectAllowed = 'move'; setDragging(true); }} onDragEnd={() => setDragging(false)}
        onDrop={onDrop(date, j)} onDragOver={(e) => e.preventDefault()}>
        <div className="t">{toHM(r.start)}</div>
        <div><div className="n">{p.name}<small>{p.area ? `${p.area} · ` : ''}{p.dur} min{p.fee ? ` · ¥${p.fee.toLocaleString()} entry` : ''}</small></div>{tags.length > 0 && <div className="tags">{tags}</div>}</div>
        <div className="acts">
          <button className="dir" onClick={() => onDir(p)} aria-label={`Directions to ${p.name}`}><INav /><span>Directions</span></button>
          <MoveMenu id={p.id} trip={trip} here={date} onMove={onMove} />
        </div>
      </div>
    </>
  );
}

function MoveMenu({ id, trip, here, onMove }: { id: string; trip: Trip; here: string; onMove: DayProps['onMove'] }) {
  const name = trip.places.find((p) => p.id === id)?.name ?? '';
  return (
    <label className="icon-btn" style={{ position: 'relative' }} title="Move, edit or remove">
      <IMove />
      <select aria-label={`Move ${name}`} value="" onChange={(e) => e.target.value && onMove(id, e.target.value as ISODate | 'wish' | 'remove' | 'edit')}
        style={{ position: 'absolute', inset: 0, opacity: 0, cursor: 'pointer', width: '100%' }}>
        <option value="">Actions for {name}…</option>
        {tripDays(trip.start, trip.end).map((d, i) => <option key={d} value={d} disabled={d === here}>Day {i + 1} · {fmtDay(d)}</option>)}
        <option value="wish" disabled={here === 'wish'}>Wishlist</option>
        <option value="edit">Edit details…</option>
        <option value="remove">Remove from trip</option>
      </select>
    </label>
  );
}

function Bucket({ title, note, ids, trip, why, onDrop, onMove, onDir, tone }: { title: string; note: string; ids: string[]; trip: Trip; why?: Record<string, string>; onDrop: (e: DragEvent) => void; onMove: DayProps['onMove']; onDir: DayProps['onDir']; tone?: 'warn' }) {
  if (tone === 'warn' && !ids.length) return null;
  const places = ids.map((id) => trip.places.find((p) => p.id === id)).filter((p): p is Place => !!p);
  return (
    <section className="day" onDragOver={(e) => e.preventDefault()} onDrop={onDrop} aria-label={title}>
      <h3><span className="dot" style={{ background: tone === 'warn' ? 'var(--accent)' : '#8b8579' }} />{title}<span className="meta">{places.length || ''}</span></h3>
      <div className="note" style={{ marginBottom: 4 }}>{note}</div>
      {places.map((p) => (
        <div key={p.id} className="stop" draggable onDragStart={(e) => e.dataTransfer.setData('text/place', p.id)} style={{ gridTemplateColumns: '1fr auto' }}>
          <div><div className="n">{p.name}<small>{p.area ?? 'Your place'}{p.closedNote ? ` · ${p.closedNote}` : ''}{p.open ? ` · ${p.open}–${p.close}` : ''}</small></div>
            {why?.[p.id] && <div className="tags"><span className="tag warn">{why[p.id]}</span></div>}
            {p.fixed && <div className="tags"><span className="tag lock">ticket {fmtDay(p.fixed.date)} {p.fixed.time}</span></div>}</div>
          <div className="acts">
            <button className="dir" onClick={() => onDir(p)} aria-label={`Directions to ${p.name}`}><INav /><span>Directions</span></button>
            <MoveMenu id={p.id} trip={trip} here={tone === 'warn' ? 'unplaced' : 'wish'} onMove={onMove} />
          </div>
        </div>
      ))}
    </section>
  );
}
