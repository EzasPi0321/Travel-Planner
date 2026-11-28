import { createPortal } from 'react-dom';
import { Component, useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type PointerEvent, type ReactNode } from 'react';
import { useTrip } from './store';
import type { Booking, BookingEvent, ISODate, LatLng, Place, Trip } from './types';
import { tripDays, fmtDay, toHM, hm, toMin } from './dates';
import { seedTrip, emptyTrip } from './data/seed';
import { ImportSheet } from './ui/ImportSheet';
import { AddPlaceSheet } from './ui/AddPlaceSheet';
import { DirectionsSheet } from './ui/DirectionsSheet';
import { SettingsSheet, loadGoogleKey, loadKey } from './ui/SettingsSheet';
import { MapView, type Line, type Pin, type ScrubMarker } from './ui/MapView';
import { interpolateAlongPath, resolveLegGeometry } from './plan/routeGeo';
import { IBed, ICheck, ICopy, IGear, IMove, INav, IPlane, IPlus, ITrash, IUsers, Spinner } from './ui/icons';
import { applyTripChanges, diffTrips } from './collab/changes';
import { useGroup, readJoinLink, peekGroup, type Session } from './collab/useGroup';
import { GroupSheet, JoinSheet, Avatar } from './collab/GroupSheet';
import { GroupContext, PlaceSocial, TalkSheet } from './features/talk/PlaceTalk';
import type { SharedState } from './collab/changes';
import { Expander, useDelayedBusy } from './ui/motion';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Tab, TabList } from '@astryxdesign/core/TabList';
import { MoreMenu } from '@astryxdesign/core/MoreMenu';
import type { DropdownMenuOption } from '@astryxdesign/core/DropdownMenu';
import { localEvents, newId, resolveHotelPos } from './import/toBookings';
import { AI_MODEL } from './import/model';
import { autoPlan, applyPlan } from './plan/autoplan';
import { addBookings, addPlace, movePlace, removeBooking, removePlace, setDates, shiftTripDates, simulateTrip, summarize, updatePlace } from './plan/trip';
import { dayEndpoints, type BasePoint, type DaySim, type Row } from './plan/schedule';
import { FEATURES, FoodSheet, ExpensesPane, downloadIcs, resetFeatures, Checklist, googleMapsDayUrl, formatTripItinerary, downloadItinerary } from './features';

class MapErrorBoundary extends Component<{ children: ReactNode }, { err: string | null }> {
  state: { err: string | null } = { err: null };
  static getDerivedStateFromError(e: Error) { return { err: e.message || 'Map could not render' }; }
  render() {
    if (!this.state.err) return this.props.children;
    return (
      <div className="pad">
        <h2>Map paused</h2>
        <p className="note">{this.state.err}</p>
        <button type="button" className="ghost" onClick={() => this.setState({ err: null })}>Try map again</button>
      </div>
    );
  }
}

async function copyTextFallback(text: string): Promise<boolean> {
  if (navigator.clipboard?.writeText) {
    try { await navigator.clipboard.writeText(text); return true; } catch { /* fall through */ }
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch { return false; }
}
import { loadSync, pullSyncedTrip, pushSyncedTrip, saveSync, type SyncConfig } from './sync';
import { searchJapanPlaces, type PlaceHit } from './search/placesSearch';
import { localHotelSuggestions, type HotelSuggestion } from './import/hotelSearch';

const DAY_COLORS = ['#1D4ED8', '#9F1239', '#0D9488', '#6D28D9', '#B45309', '#0369A1', '#4338CA'];
const dayColor = (i: number) => DAY_COLORS[i % DAY_COLORS.length];
const EVENT_LABEL: Record<BookingEvent['type'], string> = { arrive: 'Land', depart: 'Fly out', checkin: 'Check in', checkout: 'Check out' };
const PROBLEM: Record<string, string> = { closed: 'Closed this day', 'too-late': 'Closes before you finish', 'before-open': 'Opens after this time', 'wrong-day': 'Misses its ticket time', 'over-time': 'Runs past the end of the day' };

function rubberBand(overshoot: number) {
  const deadZone = 12;
  const softness = 150;
  const ceiling = 36;
  const past = Math.max(0, Math.abs(overshoot) - deadZone);
  const mag = ceiling * (past / (past + softness));
  return Math.sign(overshoot) * mag;
}

type Modal =
  | { kind: 'import' } | { kind: 'add'; picked: LatLng | null; draft?: Partial<Place> } | { kind: 'edit'; place: Place; picked: LatLng | null } | { kind: 'settings' }
  | { kind: 'dir'; to: LatLng & { name: string }; base?: LatLng & { name: string } } | { kind: 'food'; place: Place; meal: 'lunch' | 'dinner'; at: number }
  | { kind: 'group' } | { kind: 'join'; session: Session } | { kind: 'talk'; placeId: string } | null;

export function App() {
  const local = useTrip(seedTrip);
  const { saved, reset } = local;
  const groupApi = useGroup(local);
  const { trip, update, group } = groupApi;
  // a share link (?join=CODE&server=URL) opens the join screen once
  const [joinPreview, setJoinPreview] = useState<SharedState | null>(null);
  const [joinError, setJoinError] = useState('');
  const joinChecked = useRef(false);
  const [tab, setTab] = useState<'plan' | 'bookings' | 'money'>('plan');
  const [modal, setModal] = useState<Modal>(null);
  const [shownModal, setShownModal] = useState<Modal>(null);
  /** undo: the trip just before and just after one action. Undo reverses that action on top of the trip as it is now,
   *  so whatever friends did in between stays. */
  const [banner, setBanner] = useState<{ text: string; undo?: { before: Trip; after: Trip }; settings?: boolean } | null>(null);
  const [toastText, setToastText] = useState('');
  const [toastOpen, setToastOpen] = useState(false);
  const toastTimerRef = useRef<number | undefined>(undefined);
  const [copiedAddr, setCopiedAddr] = useState(false);
  const copyTimerRef = useRef<number | undefined>(undefined);
  const [picking, setPicking] = useState<{ edit?: Place; draft?: Partial<Place> } | null>(null);
  const [tall, setTall] = useState(false);
  const [sheetDragging, setSheetDragging] = useState(false);
  const sideRef = useRef<HTMLElement>(null);
  const dragRef = useRef<{ y0: number; lastY: number; lastT: number; vy: number; moved: boolean } | null>(null);
  const suppressClickRef = useRef(false);
  const [apiKey, setApiKey] = useState(loadKey);
  const [googleKey, setGoogleKey] = useState(loadGoogleKey);
  const [sync, setSync] = useState<SyncConfig | null>(loadSync);
  const [planKey, setPlanKey] = useState(0);
  const [resets, setResets] = useState(0); // remounts feature panes after Start over, so nothing held in memory survives
  const [hotelFinderOpen, setHotelFinderOpen] = useState(false);
  const [datesOpenMobile, setDatesOpenMobile] = useState(false);
  const [focusDay, setFocusDay] = useState<ISODate | null>(null);
  const [hotPlace, setHotPlace] = useState<string | null>(null);
  const [arrived, setArrived] = useState<string | null>(null);
  const [scrubMin, setScrubMin] = useState<number | null>(null);
  const [dragTarget, setDragTarget] = useState<{ id: string; to: ISODate | 'wish'; index?: number } | null>(null);
  const dragIdRef = useRef<string | null>(null);
  const [addingHotel, setAddingHotel] = useState(false);
  const [hotelForm, setHotelForm] = useState({ name: '', lat: '', lng: '', checkIn: trip.start, checkOut: trip.end > trip.start ? trip.end : trip.start });
  const [hotelHits, setHotelHits] = useState<PlaceHit[]>([]);
  const [hotelBusy, setHotelBusy] = useState(false);
  const [aiHotels, setAiHotels] = useState<HotelSuggestion[] | null>(null);
  const [aiHotelBusy, setAiHotelBusy] = useState(false);
  const [aiHotelErr, setAiHotelErr] = useState('');
  const showAiHotelSpin = useDelayedBusy(aiHotelBusy);
  const pullingRef = useRef(false);

  useEffect(() => {
    if (joinChecked.current || !FEATURES.group) return;
    joinChecked.current = true;
    const s = readJoinLink(window.location.href);
    if (!s) return;
    if (group && group.session.code === s.code) { window.history.replaceState(null, '', window.location.pathname); return; }
    setModal({ kind: 'join', session: s });
    peekGroup(s).then(setJoinPreview).catch((e: Error) => setJoinError(`${e.message}. Check that the trip's server is running and reachable from this device.`));
  }, [group]);
  const defaultServer = typeof window !== 'undefined' ? (window.location.port === '5173' || window.location.port === '4173' ? `${window.location.protocol}//${window.location.hostname}:8787` : window.location.origin) : '';

  const viewTrip = useMemo(() => (dragTarget ? movePlace(trip, dragTarget.id, dragTarget.to, dragTarget.index) : trip), [trip, dragTarget]);
  const days = tripDays(viewTrip.start, viewTrip.end);
  const byId = useMemo(() => new Map(viewTrip.places.map((p) => [p.id, p])), [viewTrip.places]);
  const sims = useMemo(() => simulateTrip(viewTrip), [viewTrip]);
  const summary = useMemo(() => (viewTrip.planned ? summarize(viewTrip) : null), [viewTrip]);
  // the Anthropic SDK loads only for people who saved a key
  const reader = useMemo(() => (apiKey ? async (text: string) => (await import('./import/claude')).aiReader(apiKey)(text) : undefined), [apiKey]);

  const flash = useCallback((s: string) => {
    window.clearTimeout(toastTimerRef.current);
    setToastText(s);
    setToastOpen(true);
    toastTimerRef.current = window.setTimeout(() => setToastOpen(false), 2800);
  }, []);

  // a friend's new place: say who added it and light its pin for a moment
  const seenVersion = useRef<number | null>(null);
  useEffect(() => {
    if (!group) { seenVersion.current = null; return; }
    const v = group.state.version;
    const before = seenVersion.current;
    seenVersion.current = v;
    if (before === null || v <= before) return;
    const recentSlice = group.state.recent.slice(-(v - before)).filter((e) => e.author !== group.me.id && e.author !== 'email');
    const adds = recentSlice.filter((e) => e.change.kind === 'addPlace');
    const last = adds[adds.length - 1];
    if (!last || last.change.kind !== 'addPlace') {
      const dateChange = [...recentSlice].reverse().find((e) => e.change.kind === 'setDates');
      if (dateChange && dateChange.change.kind === 'setDates') {
        const who = group.state.members.find((m) => m.id === dateChange.author)?.name ?? 'A friend';
        flash(`${who} moved the trip to ${fmtDay(dateChange.change.start)} – ${fmtDay(dateChange.change.end)}`);
      }
      return;
    }
    const who = group.state.members.find((m) => m.id === last.author)?.name ?? 'A friend';
    const id = last.change.place.id;
    flash(adds.length === 1 ? `${who} added ${last.change.place.name}` : `${who} added ${adds.length} places`);
    setHotPlace(id);
    setArrived(id);
    const t = window.setTimeout(() => setHotPlace((cur) => (cur === id ? null : cur)), 4000);
    return () => window.clearTimeout(t);
  }, [group, flash]);

  useEffect(() => () => {
    window.clearTimeout(toastTimerRef.current);
    window.clearTimeout(copyTimerRef.current);
  }, []);

  // Keep closing modals mounted during their 160-200ms exit transition, while making them inert immediately.
  useEffect(() => {
    if (modal) {
      setShownModal(modal);
      return;
    }
    const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const t = window.setTimeout(() => setShownModal(null), reduced ? 0 : 210);
    return () => window.clearTimeout(t);
  }, [modal]);

  // Mobile sheet drag (1:1 tracking with no easing during gesture, velocity flick & rubber banding at bounds)
  const onHandleDown = (e: PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { y0: e.clientY, lastY: e.clientY, lastT: performance.now(), vy: 0, moved: false };
    setSheetDragging(true);
  };
  const onHandleMove = (e: PointerEvent<HTMLButtonElement>) => {
    const d = dragRef.current;
    const side = sideRef.current;
    if (!d || !side) return;
    const raw = e.clientY - d.y0;
    if (Math.abs(raw) > 4) d.moved = true;
    const now = performance.now();
    const dt = Math.max(1, now - d.lastT);
    d.vy = (e.clientY - d.lastY) / dt;
    d.lastY = e.clientY;
    d.lastT = now;

    const span = window.innerHeight * 0.24;
    let offset = raw;
    if (tall) {
      // At tall=true, valid travel is 0..+span downward; overshoot outside bounds rubber-bands.
      if (raw < 0) offset = rubberBand(raw);
      else if (raw > span) offset = span + rubberBand(raw - span);
    } else {
      // At tall=false, base is +span, valid travel is -span..0 upward.
      if (raw > 0) offset = rubberBand(raw);
      else if (raw < -span) offset = -span + rubberBand(raw + span);
    }
    side.style.setProperty('--sheet-drag', `${offset.toFixed(1)}px`);
  };
  const onHandleEnd = (e: PointerEvent<HTMLButtonElement>) => {
    const d = dragRef.current;
    const side = sideRef.current;
    if (!d) return;
    dragRef.current = null;
    setSheetDragging(false);
    side?.style.removeProperty('--sheet-drag');
    if (d.moved) {
      suppressClickRef.current = true;
      window.setTimeout(() => { suppressClickRef.current = false; }, 50);
      const dy = e.clientY - d.y0;
      const span = window.innerHeight * 0.24;
      if (Math.abs(d.vy) > 0.1) setTall(d.vy < 0);
      else if (Math.abs(dy) > span * 0.35) setTall(dy < 0);
    }
  };

  // When sync is connected, push local edits in the background without clobbering server-forwarded bookings.
  useEffect(() => {
    if (!sync || group) return;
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
  }, [sync, trip, update, flash]);

  const runPlan = useCallback((weight: 0 | 1 | 2, t: Trip = trip) => {
    const r = autoPlan(t, weight);
    const next = { ...applyPlan(t, r, weight), unplacedWhy: Object.fromEntries(r.unplaced.map((u) => [u.id, u.why])) };
    update(() => next);
    setPlanKey((k) => k + 1);
    const used = Object.values(r.days).filter((d) => d.length).length;
    flash(r.unplaced.length ? `Planned ${used} days · ${r.unplaced.length} did not fit` : `Planned ${used} days · every rule kept`);
    return next;
  }, [trip, update, flash]);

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
    setBanner({ text: msgs.join(' '), undo: r.stretched.length || added ? { before, after: next } : undefined });
    setTab('plan');
  }

  const onDrop = (to: ISODate | 'wish', index?: number) => (e: DragEvent) => {
    e.preventDefault(); e.stopPropagation();
    const id = e.dataTransfer.getData('text/place') || dragIdRef.current;
    dragIdRef.current = null;
    setDragTarget(null);
    if (id) update((t) => movePlace(t, id, to, index));
  };
  const onDragStartId = useCallback((id: string) => { dragIdRef.current = id; }, []);
  const onDragPreview = useCallback((to: ISODate | 'wish', index?: number) => {
    const id = dragIdRef.current;
    if (!id) return;
    setDragTarget((cur) => (cur?.id === id && cur.to === to && cur.index === index ? cur : { id, to, index }));
  }, []);
  const onDragFinish = useCallback(() => { dragIdRef.current = null; setDragTarget(null); }, []);

  // ---- map ----
  const pins: Pin[] = [];
  const lines: Line[] = [];
  const dayBasesSeen = new Map<string, BasePoint>();
  sims.forEach((s, i) => {
    const c = dayColor(i);
    const lane = (i % 3) - 1;
    const dim = !!focusDay && s.date !== focusDay;
    const ep = dayEndpoints(viewTrip, s.date);
    dayBasesSeen.set(`${ep.start.name}|${ep.start.lat}|${ep.start.lng}`, ep.start);
    dayBasesSeen.set(`${ep.end.name}|${ep.end.lat}|${ep.end.lng}`, ep.end);
    let prev: LatLng = ep.start;
    s.rows.forEach((r, j) => {
      pins.push({ id: r.place.id, pos: r.place, color: c, text: String(j + 1), label: `${fmtDay(s.date)} · ${r.place.name}`, kind: 'stop', dimmed: dim, hot: hotPlace === r.place.id });
      lines.push({ id: `${s.date}-${j}`, points: [prev, r.place], color: c, dashed: r.leg.walk, dimmed: dim, lane });
      prev = r.place;
    });
    if (s.rows.length && s.back) lines.push({ id: `${s.date}-back`, points: [prev, ep.end], color: c, dashed: s.back.walk, dimmed: dim, lane });
  });
  const hasPos = (p: { lat: number; lng: number }) => Number.isFinite(p.lat) && Number.isFinite(p.lng);
  const friendOf = (id: string) => { if (!group) return undefined; const m = group.state.members.find((x) => x.id === group.state.addedBy[id]); return m && m.id !== 'email' && m.id !== group.me.id ? m : undefined; };
  for (const id of [...viewTrip.wishlist, ...viewTrip.unplaced]) { const p = byId.get(id); if (p && !hasPos(p)) continue; const by = friendOf(id); const off = viewTrip.unplaced.includes(id); if (p) pins.push({ id, pos: p, color: off ? '#B91C1E' : by ? by.color : '#5B6270', text: off ? '!' : by ? (by.name.trim()[0] ?? '').toUpperCase() : '', label: p.name, kind: 'wish', dimmed: !!focusDay, hot: hotPlace === id }); }
  const hotelBookings = viewTrip.bookings.filter((b) => b.kind === 'hotel');
  const allBases = [...dayBasesSeen.values()];
  if (!allBases.length) allBases.push(viewTrip.base);
  allBases.forEach((b, k) => pins.push({
    id: `_base_${k}`,
    pos: b,
    color: hotelBookings.length ? 'var(--ink)' : '#4B5563',
    text: hotelBookings.length ? 'H' : 'S',
    label: hotelBookings.length ? `Hotel: ${b.name}` : `Start area: ${b.name}`,
    kind: 'base',
  }));

  // Compute day scrubber bounds and live position along the focused day's route
  const focusIdx = focusDay ? sims.findIndex((s) => s.date === focusDay) : -1;
  const focusSim = focusIdx >= 0 ? sims[focusIdx] : null;
  const scrubInfo = useMemo<{ min: number; max: number; cur: number; marker: ScrubMarker; activePlaceId: string | null } | null>(() => {
    if (!focusSim || !focusSim.rows.length) return null;
    const ep = dayEndpoints(viewTrip, focusSim.date);
    const first = focusSim.rows[0];
    const min = Math.max(0, first.arrive - first.leg.min);
    const max = focusSim.backAt || focusSim.rows[focusSim.rows.length - 1].end;
    const cur = Math.min(max, Math.max(min, scrubMin ?? min));
    const color = dayColor(focusIdx);

    let prev: LatLng = ep.start;
    for (const r of focusSim.rows) {
      const leave = r.arrive - r.leg.min;
      if (cur <= r.arrive) {
        const span = Math.max(1, r.arrive - leave);
        const geo = resolveLegGeometry(prev, r.place, r.leg.walk);
        const full = [prev, ...geo.points, r.place];
        const pos = interpolateAlongPath(full, (cur - leave) / span);
        return { min, max, cur, activePlaceId: r.place.id, marker: { pos, color, label: `${toHM(cur)} · ${r.leg.walk ? 'Walking' : 'On train'} to ${r.place.name}` } };
      }
      if (cur <= r.end) {
        return { min, max, cur, activePlaceId: r.place.id, marker: { pos: r.place, color, label: `${toHM(cur)} · At ${r.place.name}` } };
      }
      prev = r.place;
    }
    if (focusSim.back) {
      const last = focusSim.rows[focusSim.rows.length - 1];
      const span = Math.max(1, focusSim.backAt - last.end);
      const geo = resolveLegGeometry(last.place, ep.end, focusSim.back.walk);
      const full = [last.place, ...geo.points, ep.end];
      const pos = interpolateAlongPath(full, (cur - last.end) / span);
      return { min, max, cur, activePlaceId: null, marker: { pos, color, label: `${toHM(cur)} · Back to ${ep.end.name}` } };
    }
    return null;
  }, [focusSim, focusIdx, scrubMin, viewTrip]);
  const activeSpot = hotPlace ?? scrubInfo?.activePlaceId ?? null;
  const displayPins = useMemo(() => pins.map((p) => (activeSpot && p.id === activeSpot ? { ...p, hot: true } : p)), [pins, activeSpot]);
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
    if (to === 'remove') {
      const name = byId.get(id)?.name ?? 'Place';
      const before = trip;
      update((t) => removePlace(t, id));
      setBanner({ text: `Removed ${name}.`, undo: { before, after: removePlace(before, id) } });
      return;
    }
    update((t) => movePlace(t, id, to));
  }, [byId, trip, update]);

  return (
    <GroupContext.Provider value={group && FEATURES.group ? { group, openTalk: (placeId) => setModal({ kind: 'talk', placeId }), talk: FEATURES.talk } : null}>
    <div className="app">
      <aside ref={sideRef} className={`side ${tall ? 'tall' : ''} ${sheetDragging ? 'dragging' : ''}`}>
        <button className="handle"
          onPointerDown={onHandleDown}
          onPointerMove={onHandleMove}
          onPointerUp={onHandleEnd}
          onPointerCancel={onHandleEnd}
          onClick={() => { if (!suppressClickRef.current) setTall(!tall); }}
          aria-label={tall ? 'Show more map' : 'Show more list'} />
        <div className="head">
          <div className="title-row">
            <div style={{ flex: 1, minWidth: 0 }}>
              <h1>{trip.name}</h1>
              <div className="title-meta">
                {trip.travellers} traveller{trip.travellers > 1 ? 's' : ''}, {days.length} day{days.length === 1 ? '' : 's'}
                {hotelBookings.length === 1 ? `, ${hotelBookings[0].title}` : hotelBookings.length > 1 ? `, ${hotelBookings.length} hotels` : ''}
                <button type="button" className="mobile-meta-toggle" aria-expanded={datesOpenMobile} onClick={() => setDatesOpenMobile(!datesOpenMobile)}>
                  {datesOpenMobile ? 'Hide dates' : `${fmtDay(trip.start)} – ${fmtDay(trip.end)} · ${(['Fastest', 'Balanced', 'Cheapest'] as const)[trip.weight]}`}
                </button>
              </div>
            </div>
            {FEATURES.group && (
              <button className={`group-btn ${group ? 'on' : ''}`} onClick={() => setModal({ kind: 'group' })} aria-label={group ? `Group trip with ${group.state.members.filter((m) => m.id !== 'email').length} people` : 'Plan with friends'}>
                {group ? (
                  <span className="stack">{group.state.members.filter((m) => m.id !== 'email').slice(0, 4).map((m) => <Avatar key={m.id} m={m} size={24} me={m.id === group.me.id} />)}</span>
                ) : <><IUsers /><span>Share</span></>}
                {group && !group.online && <span className="offline-dot" aria-hidden />}
              </button>
            )}
            <button className="icon-btn" onClick={() => setModal({ kind: 'settings' })} aria-label="Settings"><IGear /></button>
          </div>
          <div className={`dates desktop-only-dates ${datesOpenMobile ? 'open' : ''}`}>
            <label>Start<input type="date" value={trip.start} onChange={(e) => { setBanner(null); update((t) => setDates(t, e.target.value, t.end < e.target.value ? e.target.value : t.end)); }} /></label>
            <label>End<input type="date" value={trip.end} min={trip.start} onChange={(e) => { setBanner(null); update((t) => setDates(t, t.start, e.target.value)); }} /></label>
            <SegmentedControl
              className="mobile-pace-dup"
              style={{ gridColumn: '1 / -1', marginTop: 2 }}
              label="Trip pace on mobile"
              layout="fill"
              value={String(trip.weight)}
              onChange={(v) => { const w = Number(v) as Trip['weight']; if (trip.planned) runPlan(w); else update((t) => ({ ...t, weight: w })); }}
              >
              <SegmentedControlItem value="0" label="Fastest" />
              <SegmentedControlItem value="1" label="Balanced" />
              <SegmentedControlItem value="2" label="Cheapest" />
            </SegmentedControl>
          </div>
          <Expander open={!!banner}>
            {banner && (
              <div className="banner">
                <span>
                  {banner.text}
                  {banner.settings && <> <button className="linkbtn" onClick={() => setModal({ kind: 'settings' })}>Settings</button></>}
                  {banner.undo && <> <button className="linkbtn" onClick={() => { const u = banner.undo!; update((cur) => applyTripChanges(cur, diffTrips(u.after, u.before))); setBanner(null); }}>Undo</button></>}
                </span>
                <button className="xbtn" onClick={() => setBanner(null)} aria-label="Dismiss">×</button>
              </div>
            )}
          </Expander>
          {!saved && <div className="banner"><span>Browser storage blocked — changes will not survive reload</span></div>}
        </div>
        <TabList role="tablist" aria-label="Trip sections" className="trip-tabs" hasDivider value={tab} onChange={(v) => setTab(v as typeof tab)}>
          <Tab value="plan" label="Plan" />
          <Tab value="bookings" label="Bookings" endContent={trip.bookings.length ? <span className="cnt">{trip.bookings.length}</span> : undefined} />
          {ExpensesPane && <Tab value="money" label="Money" />}
        </TabList>

        {tab === 'money' && ExpensesPane ? (
          <div className="pane" key={`money-${resets}`}><ExpensesPane travellers={trip.travellers} today={days.find((d) => d >= new Date().toISOString().slice(0, 10)) ?? trip.start} /></div>
        ) : tab === 'plan' ? (
          <div className="pane" key="plan">
            <PlanControls trip={trip} summary={summary} onPlan={() => runPlan(trip.weight)} onUndo={undoPlan}
              onWeight={(w) => (trip.planned ? runPlan(w) : update((t) => ({ ...t, weight: w })))} onAdd={() => setModal({ kind: 'add', picked: null })}
              onCopyItinerary={formatTripItinerary ? async () => {
                const text = formatTripItinerary!(trip);
                if (await copyTextFallback(text)) flash('Itinerary copied to clipboard');
                else if (navigator.share) { try { await navigator.share({ title: trip.name, text }); } catch { /* cancelled */ } }
                else flash('Could not copy — use Save (.md) instead');
              } : undefined} />
            {hotelBookings.length === 0 && (
              <>
                <div className="hotel-bar">
                  <span>No hotel booked yet</span>
                  <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                    <button className="linkbtn" aria-expanded={hotelFinderOpen} onClick={() => setHotelFinderOpen(!hotelFinderOpen)}>
                      {hotelFinderOpen ? 'Hide stays' : 'Find stays for your stops'}
                    </button>
                  </div>
                </div>
                <Expander open={hotelFinderOpen}>
                  <div className="hotel-drawer" aria-label="Hotel suggestions">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                      <span className="note">{aiHotels ? `Claude suggestions (${AI_MODEL})` : 'Best areas for your stops'}</span>
                      <button className="chip" disabled={aiHotelBusy} onClick={askClaudeHotels}>
                        {showAiHotelSpin && <Spinner />}
                        {showAiHotelSpin ? 'Asking Claude…' : apiKey ? 'Ask Claude' : 'Link Claude key'}
                      </button>
                    </div>
                    {aiHotelErr && <p className="note" style={{ color: 'var(--err)' }}>{aiHotelErr}</p>}
                    {hotelAdvice.map((s, idx) => (
                      <div key={idx} className="stop" style={{ gridTemplateColumns: '1fr', gap: 4 }}>
                        <div className="n"><b>{s.hotelIdea}</b> <small>{s.city} · {fmtDay(s.checkIn)} – {fmtDay(s.checkOut)}</small></div>
                        <div className="note">{s.why}</div>
                        <div className="samples" style={{ marginTop: 4 }}>
                          <a className="chip" style={{ textDecoration: 'none' }} href={s.bookingUrl} target="_blank" rel="noopener noreferrer">Booking.com</a>
                          <a className="chip" style={{ textDecoration: 'none' }} href={s.tripUrl} target="_blank" rel="noopener noreferrer">Trip.com</a>
                          <button className="chip" onClick={() => {
                            setHotelForm({ name: s.hotelIdea, lat: String(s.lat), lng: String(s.lng), checkIn: s.checkIn, checkOut: s.checkOut });
                            setAddingHotel(true);
                            setTab('bookings');
                          }}>Add booked</button>
                        </div>
                      </div>
                    ))}
                  </div>
                </Expander>
              </>
            )}
            {sims.map((s, i) => (
              <DayBlock key={s.date} sim={s} index={i} trip={viewTrip} planKey={planKey}
                focused={!focusDay || focusDay === s.date}
                isDaySelected={focusDay === s.date}
                onToggleDay={(d) => { setFocusDay((cur) => (cur === d ? null : d)); setScrubMin(null); }}
                hotPlace={hotPlace ?? scrubInfo?.activePlaceId ?? null}
                onHot={setHotPlace}
                onDrop={onDrop}
                onDragStartId={onDragStartId}
                onDragPreview={onDragPreview}
                onDragFinish={onDragFinish}
                onMove={handleMove}
                onDir={(to) => setModal({ kind: 'dir', to, base: dayEndpoints(viewTrip, s.date).start })}
                onFood={(place, meal, at) => setModal({ kind: 'food', place, meal, at })} />
            ))}
            {outsideBookings.length > 0 && (
              <section className="day" aria-label="Outside your dates">
                <h3><span className="dot" style={{ background: 'var(--err)' }} />Outside your dates<span className="meta">{outsideBookings.length}</span></h3>
                <div className="note" style={{ marginBottom: 4 }}>Adjust trip dates to include these or remove in Bookings</div>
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
            <Bucket title="Did not fit" note="Left out so every rule holds"
              ids={trip.unplaced} trip={trip} why={trip.unplacedWhy} onDrop={onDrop('wish')} onMove={handleMove} onDir={(to) => setModal({ kind: 'dir', to })} tone="warn" />
            <Bucket title="Wishlist" note={trip.wishlist.length ? 'Not assigned to a day yet' : 'Empty'}
              ids={trip.wishlist} trip={trip} onDrop={onDrop('wish')} onMove={handleMove} onDir={(to) => setModal({ kind: 'dir', to })} />
            <p className="note" style={{ padding: '8px 20px 32px' }}>Times and fares are estimates from distance. Opening hours are typical values.</p>
          </div>
        ) : (
          <div className="pane" key="bookings"><div className="pad">
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="btn" data-wide="true" style={{ flex: 1 }} onClick={() => setModal({ kind: 'import' })}>Import email</button>
              <button className="ghost" aria-expanded={addingHotel} style={{ whiteSpace: 'nowrap' }} onClick={() => {
                setHotelForm({ name: '', lat: '', lng: '', checkIn: trip.start, checkOut: trip.end > trip.start ? trip.end : trip.start });
                setHotelHits([]);
                setAddingHotel(!addingHotel);
              }}>+ Add hotel</button>
            </div>
            <Expander open={addingHotel}>
              <div className="card-b" style={{ marginTop: 10 }}>
                <div className="sh-sub" style={{ fontWeight: 600, color: 'var(--ink)', marginBottom: 4 }}>Add a hotel stay</div>
                <div className="fr"><span>Hotel</span>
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
                <div className="fr"><span>Dates</span>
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
            </Expander>
            <p className="note">Paste a flight or hotel confirmation email. {apiKey ? <>{AI_MODEL} reads it with your key.</> : <>This device reads it. Only a hotel's name goes online, to find it on the map.</>}</p>
            {group ? (
              <p className="note">Forward confirmations to <b style={{ userSelect: 'all' }}>{groupApi.inboundEmail || 'the group address (shown once the server answers)'}</b>. They land in this group trip for everyone.</p>
            ) : sync ? (
              <div className="card-b" style={{ marginBottom: 12 }}>
                <div className="sh-sub" style={{ fontWeight: 600, color: 'var(--ink)' }}>Email forwarding active</div>
                <div className="note" style={{ marginTop: 4 }}>Forward confirmations to <b style={{ userSelect: 'all' }}>{sync.inboundEmail}</b> · Sync code: <b>{sync.tripId}</b></div>
                <div className="samples">
                  <button className="chip" onClick={() => {
                    navigator.clipboard?.writeText(sync.inboundEmail);
                    setCopiedAddr(true);
                    window.clearTimeout(copyTimerRef.current);
                    copyTimerRef.current = window.setTimeout(() => setCopiedAddr(false), 1800);
                    flash('Forwarding address copied');
                  }}>
                    <span className={`swap ${copiedAddr ? 'done' : ''}`} aria-hidden="true">
                      <span className="swap-a"><ICopy /></span>
                      <span className="swap-b"><ICheck /></span>
                    </span>
                    {copiedAddr ? 'Copied' : 'Copy address'}
                  </button>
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
                <span className="ic" style={{ background: b.kind === 'flight' ? 'var(--accent)' : 'var(--ok)' }}>{b.kind === 'flight' ? <IPlane /> : <IBed />}</span>
                <div><b>{b.title}</b> {b.ref && <span className="code">{b.ref}</span>}
                  <div className="d">{b.events.map((e, i) => <div key={i}>{EVENT_LABEL[e.type]} {fmtDay(e.date)} {e.time} · {e.where}</div>)}{b.price && <div>{b.price}</div>}</div>
                </div>
                <button className="icon-btn" aria-label={`Remove ${b.title}`} onClick={() => { const before = trip; update((t) => removeBooking(t, b.id)); setBanner({ text: `Removed ${b.title}.`, undo: { before, after: removeBooking(before, b.id) } }); }}><ITrash /></button>
              </div>
            )) : <div className="empty">No bookings yet</div>}
            {Checklist && <Checklist key={`todos-${resets}`} />}
          </div></div>
        )}
      </aside>

      <main className="mapwrap">
        <MapErrorBoundary>
          <MapView pins={displayPins} lines={lines} scrub={scrubInfo?.marker ?? null} googleKey={googleKey || undefined} fitKey={`${viewTrip.places.length}-${planKey}-${focusDay ?? 'all'}-${allBases.map((b) => b.name).join(',')}`}
            onHover={setHotPlace} spotlight={arrived}
            onPick={picking ? (pos) => { const p = picking; setPicking(null); setModal(p.edit ? { kind: 'edit', place: p.edit, picked: pos } : { kind: 'add', picked: pos, draft: p.draft }); } : undefined}
            onPin={picking ? undefined : (id) => { const p = id.startsWith('_base_') ? allBases[+id.slice(6)] : byId.get(id); if (p) setModal({ kind: 'dir', to: p }); }} />
        </MapErrorBoundary>
        {createPortal(<div className="toast" data-open={picking || toastOpen ? 'true' : 'false'} style={picking ? { pointerEvents: 'auto' } : undefined} role="status" aria-live="polite">
          {picking ? (
            <>Tap the map where the place is · <button className="linkbtn" style={{ color: '#fff' }} onClick={() => { const p = picking; setPicking(null); setModal(p.edit ? { kind: 'edit', place: p.edit, picked: null } : { kind: 'add', picked: null, draft: p.draft }); }}>Cancel</button></>
          ) : toastText}
        </div>, document.body)}
        {sims.some((s) => s.rows.length > 0) && (
          <div className="map-hud" role="group" aria-label="Filter route by day">
            <div className="hud-pills">
              <button type="button" className="hud-pill" aria-pressed={focusDay === null} onClick={() => { setFocusDay(null); setScrubMin(null); }}>All days</button>
              {sims.map((s, i) => (s.rows.length ? (
                <button key={s.date} type="button" className="hud-pill" aria-pressed={focusDay === s.date}
                  onClick={() => { setFocusDay((cur) => (cur === s.date ? null : s.date)); setScrubMin(null); }}>
                  <i style={{ background: dayColor(i) }} />Day {i + 1}
                </button>
              ) : null))}
            </div>
            <div className="hud-key" aria-hidden>Solid: train · Dotted: walk</div>
          </div>
        )}
        {scrubInfo && !picking && focusSim && (
          <div className="scrub-bar">
            <div className="scrub-top">
              <b>{toHM(scrubInfo.cur)}</b>
              <span>{scrubInfo.marker.label.replace(/^\d\d:\d\d · /, '')}</span>
            </div>
            <div style={{ position: 'relative' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10.5, color: 'var(--subtle)', marginBottom: 2, fontVariantNumeric: 'tabular-nums' }}>
                {focusSim.rows.map((r, idx) => (
                  <span key={r.place.id} style={{ fontWeight: activeSpot === r.place.id ? 600 : 400, color: activeSpot === r.place.id ? 'var(--accent)' : undefined }}>
                    {idx + 1} · {toHM(r.start)}
                  </span>
                ))}
              </div>
              <input type="range" aria-label="Scrub day route time" min={scrubInfo.min} max={scrubInfo.max} step={1} value={scrubInfo.cur}
                onChange={(e) => setScrubMin(Number(e.target.value))} />
            </div>
          </div>
        )}
      </main>

      {shownModal?.kind === 'import' && <ImportSheet open={modal?.kind === 'import'} onClose={() => setModal(null)} onAdd={onAddBookings} aiReader={reader} aiName={AI_MODEL} googleKey={googleKey || undefined} />}
      {shownModal?.kind === 'add' && <AddPlaceSheet key={`add-${shownModal.picked?.lat ?? 'n'}-${shownModal.picked?.lng ?? 'n'}`} open={modal?.kind === 'add'} have={new Set(trip.places.map((p) => p.id))} draft={shownModal.draft} picked={shownModal.picked} googleKey={googleKey || undefined} trip={trip} apiKey={apiKey || undefined} onClose={() => setModal(null)}
        onPickMode={(draft) => { setModal(null); setPicking({ draft }); setTall(false); }}
        onAdd={(p) => { update((t) => addPlace(t, p)); setModal(null); flash(`${p.name} added to the wishlist`); }} />}
      {shownModal?.kind === 'edit' && <AddPlaceSheet key={`edit-${shownModal.place.id}-${shownModal.picked?.lat ?? 'n'}`} open={modal?.kind === 'edit'} have={new Set(trip.places.map((p) => p.id))} editing={shownModal.place} picked={shownModal.picked} googleKey={googleKey || undefined} trip={trip} apiKey={apiKey || undefined} onClose={() => setModal(null)}
        onPickMode={(draft) => { setModal(null); setPicking({ edit: { ...shownModal.place, ...draft } }); setTall(false); }}
        onAdd={(p) => { update((t) => updatePlace(t, p)); setModal(null); flash(`${p.name} updated`); }} />}
      {shownModal?.kind === 'dir' && <DirectionsSheet open={modal?.kind === 'dir'} to={shownModal.to} base={shownModal.base ?? trip.base} onClose={() => setModal(null)} />}
      {shownModal?.kind === 'food' && FoodSheet && <FoodSheet open={modal?.kind === 'food'} place={shownModal.place} meal={shownModal.meal} at={shownModal.at} onClose={() => setModal(null)} />}
      {shownModal?.kind === 'group' && <GroupSheet open={modal?.kind === 'group'} onClose={() => setModal(null)} group={group} me={groupApi.me}
        appUrl={window.location.href.split('?')[0]} defaultServer={defaultServer}
        onStart={async (server, p) => { await groupApi.start(server, p); flash('Group trip started. Share the link with your friends.'); }}
        onRename={(p) => { groupApi.renameMe(p); flash('Profile saved'); }}
        onApplyDates={(start, end) => {
          const before = trip;
          const shifted = shiftTripDates(before, start, end);
          const after = before.planned ? (() => {
            const r = autoPlan(shifted, shifted.weight);
            return { ...applyPlan(shifted, r, shifted.weight), unplacedWhy: Object.fromEntries(r.unplaced.map((u) => [u.id, u.why])) };
          })() : shifted;
          update(() => after);
          if (before.planned) setPlanKey((k) => k + 1);
          setModal(null);
          setBanner({ text: `Trip dates updated to ${fmtDay(start)} – ${fmtDay(end)}.`, undo: { before, after } });
        }} />}
      {shownModal?.kind === 'join' && <JoinSheet open={modal?.kind === 'join'} preview={joinPreview} me={groupApi.me} error={joinError}
        onJoin={async (p) => { await groupApi.join(shownModal.session, { ...p }); window.history.replaceState(null, '', window.location.pathname); flash(`You joined ${joinPreview?.trip.name ?? 'the trip'}`); }}
        onClose={() => { setModal(null); window.history.replaceState(null, '', window.location.pathname); }} />}
      {shownModal?.kind === 'talk' && group && FEATURES.talk && (() => { const p = trip.places.find((x) => x.id === shownModal.placeId); return p ? <TalkSheet open={modal?.kind === 'talk'} place={p} group={group} onClose={() => setModal(null)} /> : null; })()}
      {shownModal?.kind === 'settings' && <SettingsSheet open={modal?.kind === 'settings'} trip={trip} onTrip={update} onKey={setApiKey} onGoogleKey={setGoogleKey} sync={sync} onSync={setSync}
        onReset={(kind) => { if (group && !group.leave()) return; reset(kind === 'empty' ? emptyTrip() : seedTrip()); resetFeatures(); saveSync(null); setSync(null); setResets((n) => n + 1); setBanner(null); }} onClose={() => setModal(null)} />}
    </div>
    </GroupContext.Provider>
  );
}

function PlanControls({ trip, summary, onPlan, onUndo, onWeight, onAdd, onCopyItinerary }: { trip: Trip; summary: ReturnType<typeof summarize> | null; onPlan: () => void; onUndo: () => void; onWeight: (w: 0 | 1 | 2) => void; onAdd: () => void; onCopyItinerary?: () => void }) {
  const count = trip.places.length;
  return (
    <div className={`controls ${trip.planned ? 'planned' : ''}`}>
      <div style={{ display: 'flex', gap: 8 }}>
        <button className={trip.planned ? 'ghost' : 'btn'} data-wide="true" style={{ flex: 1 }} onClick={onPlan} disabled={!count}>{trip.planned ? 'Plan again' : 'Smart Auto-Plan'}</button>
        <button className="ghost" onClick={onAdd} style={{ whiteSpace: 'nowrap' }}><IPlus />Add place</button>
      </div>
      <SegmentedControl
        label="Fastest, balanced or cheapest"
        className="pace"
        layout="fill"
        value={String(trip.weight)}
        onChange={(v) => onWeight(Number(v) as Trip['weight'])}
      >
        <SegmentedControlItem value="0" label="Fastest" />
        <SegmentedControlItem value="1" label="Balanced" />
        <SegmentedControlItem value="2" label="Cheapest" />
      </SegmentedControl>
      {summary && (
        <div className="ledger-line">
          <b>{summary.savedMin >= 0 ? hm(summary.savedMin) : `−${hm(-summary.savedMin)}`}</b> and <b>¥{Math.max(0, summary.savedYen).toLocaleString()}</b> saved
          {' · '}
          {summary.tokyoOnly
            ? (summary.pass.save > 0 ? `${summary.pass.best.label} saves ¥${summary.pass.save.toLocaleString()}` : `IC card ~¥${summary.pass.payg.toLocaleString()}`)
            : `IC card ~¥${summary.pass.payg.toLocaleString()}`}
          {' · '}
          <button className="linkbtn" onClick={onUndo}>Undo Auto-Plan</button>
        </div>
      )}
      {Object.values(trip.days).some((d) => d.length > 0) && (downloadIcs || onCopyItinerary || downloadItinerary) && (
        <div className="ledger-line">
          {downloadIcs && <button className="linkbtn" onClick={() => downloadIcs?.(trip)}>Calendar (.ics)</button>}
          {onCopyItinerary && <>{downloadIcs ? ' · ' : ''}<button className="linkbtn" onClick={onCopyItinerary}>Copy itinerary</button></>}
          {downloadItinerary && <>{(downloadIcs || onCopyItinerary) ? ' · ' : ''}<button className="linkbtn" onClick={() => downloadItinerary?.(trip)}>Save (.md)</button></>}
        </div>
      )}
    </div>
  );
}

interface DayProps {
  sim: DaySim;
  index: number;
  trip: Trip;
  planKey: number;
  focused: boolean;
  isDaySelected: boolean;
  onToggleDay: (d: ISODate) => void;
  hotPlace: string | null;
  onHot: (id: string | null) => void;
  onDrop: (to: ISODate | 'wish', i?: number) => (e: DragEvent) => void;
  onDragStartId: (id: string) => void;
  onDragPreview: (to: ISODate | 'wish', i?: number) => void;
  onDragFinish: () => void;
  onMove: (id: string, to: ISODate | 'wish' | 'remove' | 'edit') => void;
  onDir: (to: LatLng & { name: string }) => void;
  onFood: (p: Place, meal: 'lunch' | 'dinner', at: number) => void;
}

function DayBlock({ sim, index, trip, planKey, focused, isDaySelected, onToggleDay, hotPlace, onHot, onDrop, onDragStartId, onDragPreview, onDragFinish, onMove, onDir, onFood }: DayProps) {
  const [over, setOver] = useState(false);
  const events = trip.bookings.flatMap((b) => localEvents(b).filter((e) => e.date === sim.date).map((e) => ({ b, e })));
  type Item = { at: number; node: ReactNode };
  const items: Item[] = sim.rows.map((r, j) => ({ at: r.start - 0.1, node: <StopRow key={r.place.id} r={r} j={j} date={sim.date} windowStart={sim.window.start} trip={trip} planKey={planKey} hot={hotPlace === r.place.id} onHot={onHot} onDrop={onDrop} onDragStartId={onDragStartId} onDragPreview={onDragPreview} onDragFinish={onDragFinish} onMove={onMove} onDir={onDir} onFood={onFood} /> }));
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
  const routeInfo = googleMapsDayUrl ? googleMapsDayUrl(sim.rows.map((r) => r.place), ep.start, ep.end) : null;
  return (
    <section className={`day ${over ? 'drop' : ''} ${focused ? '' : 'dim'}`}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragEnter={() => onDragPreview(sim.date)}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { setOver(false); onDrop(sim.date)(e); }} aria-label={`Day ${index + 1}`}>
      <h3>
        <button type="button" className="day-toggle" aria-pressed={isDaySelected} onClick={() => onToggleDay(sim.date)} title={isDaySelected ? 'Show all days on map' : `Focus Day ${index + 1} on map`}>
          <span className="dot" style={{ background: sim.rows.length ? dayColor(index) : '#9CA3AF' }} />
          <span>Day {index + 1} · {fmtDay(sim.date)}</span>
        </button>
        <span className="meta">
          {sim.rows.length ? `${hm(sim.moveMin)} moving${sim.yen ? ` · ¥${sim.yen.toLocaleString()}` : ''}` : ''}
          {routeInfo && <> · <a className="linkbtn" href={routeInfo.url} target="_blank" rel="noopener noreferrer" title={routeInfo.truncated ? `Walking order (first 9 stops; ${routeInfo.truncated} omitted by Google Maps). Google Maps cannot draw transit with waypoints.` : 'Walking order in Google Maps (Google Maps cannot draw transit with waypoints; tap a stop for transit)'}>{routeInfo.truncated ? 'Route (walk · 9)' : 'Route (walk)'}</a></>}
        </span>
      </h3>
      {(w.why || movedHotel) && <div className="zone">{movedHotel ? `From ${ep.start.name} to ${ep.end.name}${w.why ? ', ' : ''}` : ''}{w.why ? `free ${toHM(w.start)}–${toHM(w.end)} (${w.why})` : ''}</div>}
      {items.length ? (
        <div className="timeline" style={{ ['--day-color' as string]: sim.rows.length ? dayColor(index) : 'var(--line)' }}>
          {items.map((it) => it.node)}
          {sim.rows.length > 0 && sim.back && <div className={`leg ${sim.back.walk ? 'walk' : ''}`}>{sim.back.mode} {sim.back.min} min back to {ep.end.name}, ~{toHM(sim.backAt)}</div>}
        </div>
      ) : <div className="empty">{w.end - w.start < 60 ? 'No free time this day' : 'Nothing planned yet'}</div>}
    </section>
  );
}

function StopRow({ r, j, date, windowStart, trip, planKey, hot, onHot, onDrop, onDragStartId, onDragPreview, onDragFinish, onMove, onDir, onFood }: { r: Row; j: number; date: ISODate; windowStart: number; trip: Trip; planKey: number; hot: boolean; onHot: (id: string | null) => void } & Pick<DayProps, 'onDrop' | 'onDragStartId' | 'onDragPreview' | 'onDragFinish' | 'onMove' | 'onDir' | 'onFood'>) {
  const p = r.place;
  const [dragging, setDragging] = useState(false);
  const tags: ReactNode[] = [];
  if (p.fixed) tags.push(<span key="f" className="meta-inline lock">Ticket {fmtDay(p.fixed.date)} {p.fixed.time}</span>);
  r.problems.forEach((pr) => tags.push(<span key={pr} className="tag warn">{PROBLEM[pr]}</span>));
  if (!r.problems.includes('closed') && p.closedNote) tags.push(<span key="o" className="meta-inline">Open today</span>);
  if (r.wait >= 10) tags.push(<span key="w" className="meta-inline">Wait {r.wait} min{p.open && r.start === toMin(p.open) ? ' for opening' : ''}</span>);
  const meal = p.meal ?? (r.start <= 13 * 60 && r.end >= 11 * 60 + 30 ? 'lunch' : r.end >= 18 * 60 ? 'dinner' : null);
  if (meal && FEATURES.food) tags.push(<button key="m" className="tag meal" onClick={() => onFood(p, meal, meal === 'lunch' ? Math.max(r.end, 11 * 60 + 30) : Math.max(r.end, 18 * 60))}>{meal === 'lunch' ? 'Lunch nearby' : 'Dinner nearby'}</button>);
  const leaveAt = r.arrive - r.leg.min;
  return (
    <>
      <div className={`leg ${r.leg.walk ? 'walk' : ''}`}>
        {j === 0 && leaveAt > windowStart ? <><b>{toHM(leaveAt)}</b> → <b>{toHM(r.arrive)}</b> · </> : ''}
        {r.leg.mode} {r.leg.min} min{r.leg.yen ? ` · ¥${r.leg.yen}` : ''}
      </div>
      <div className={`stop ${dragging ? 'dragging' : ''} ${hot ? 'hot' : ''}`} key={`${p.id}-${planKey}`} draggable
        onPointerEnter={(e) => { if (e.pointerType === 'mouse') onHot(p.id); }}
        onPointerLeave={(e) => { if (e.pointerType === 'mouse') onHot(null); }}
        onDragStart={(e) => { e.dataTransfer.setData('text/place', p.id); e.dataTransfer.effectAllowed = 'move'; onDragStartId(p.id); setDragging(true); }}
        onDragEnd={() => { setDragging(false); onDragFinish(); }}
        onDragEnter={(e) => { e.stopPropagation(); onDragPreview(date, j); }}
        onDrop={onDrop(date, j)} onDragOver={(e) => e.preventDefault()}>
        <div className="t">{toHM(r.start)}</div>
        <div><div className="n">{p.name}<small>{p.area ? `${p.area} · ` : ''}{p.dur} min{p.fee ? ` · ¥${p.fee.toLocaleString()} entry` : ''}</small></div><PlaceSocial placeId={p.id} />{tags.length > 0 && <div className="tags">{tags}</div>}</div>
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
  const go = (v: ISODate | 'wish' | 'remove' | 'edit') => () => onMove(id, v);
  const items: DropdownMenuOption[] = [
    ...tripDays(trip.start, trip.end).map((d, i) => ({
      id: d,
      label: `Day ${i + 1} · ${fmtDay(d)}`,
      isDisabled: d === here,
      onClick: go(d),
    })),
    { id: 'wish', label: 'Wishlist', isDisabled: here === 'wish', onClick: go('wish') },
    { type: 'divider' },
    { id: 'edit', label: 'Edit details…', onClick: go('edit') },
    { type: 'divider' },
    { id: 'remove', label: 'Remove from trip', variant: 'destructive', onClick: go('remove') },
  ];
  return (
    <MoreMenu
      label={`Move ${name}`}
      icon={<IMove />}
      items={items}
      placement="below"
      alignment="end"
      presentation="adaptive"
    />
  );
}

function Bucket({ title, note, ids, trip, why, onDrop, onMove, onDir, tone }: { title: string; note: string; ids: string[]; trip: Trip; why?: Record<string, string>; onDrop: (e: DragEvent) => void; onMove: DayProps['onMove']; onDir: DayProps['onDir']; tone?: 'warn' }) {
  if (tone === 'warn' && !ids.length) return null;
  const places = ids.map((id) => trip.places.find((p) => p.id === id)).filter((p): p is Place => !!p);
  return (
    <section className="day" onDragOver={(e) => e.preventDefault()} onDrop={onDrop} aria-label={title}>
      <h3><span className="dot" style={{ background: tone === 'warn' ? 'var(--err)' : '#6B7280' }} />{title}<span className="meta">{places.length || ''}</span></h3>
      <div className="note" style={{ marginBottom: 4 }}>{note}</div>
      {places.map((p) => (
        <div key={p.id} className="stop" draggable onDragStart={(e) => e.dataTransfer.setData('text/place', p.id)} style={{ gridTemplateColumns: '1fr auto' }}>
          <div><div className="n">{p.name}<small>{p.area ?? 'Your place'}{p.closedNote ? ` · ${p.closedNote}` : ''}{p.open ? ` · ${p.open}–${p.close}` : ''}</small></div><PlaceSocial placeId={p.id} />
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
