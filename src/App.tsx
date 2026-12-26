import { createPortal } from 'react-dom';
import { Fragment, Suspense, useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Tab, TabList } from '@astryxdesign/core/TabList';
import { applyTripChanges, diffTrips, type SharedState } from './collab/changes';
import { Avatar } from './collab/GroupSheet';
import { norm, peekGroup, readJoinLink, useGroup, type Session } from './collab/useGroup';
import { PasteLink } from './collab/PasteLink';
import { activeMembers } from './collab/changes';
import { emptyTrip, seedTrip } from './data/seed';
import { offlineText, onHostComputer, onHostedSite, servedByTripServer } from './hosted';
import { dayNow, NextBar, NextUp, nextUp, useNow, type LateCheck, type PushAsk } from './ui/NextUp';
import { cardText, flightNext } from './ui/cardText';
import { LATE_ASK, airportText, deadlines, dueToLeave, flightAhead, flightsLeaving, hereStatus, hereText, missedBy, missedText, nearestStop, nextDeadline, pushBack, shortName, skipToSave, toNextText } from './plan/onTheDay';
import { addDays, clockHM, fmtDay, toMin, tripDays } from './dates';
import { ExpensesPane, FEATURES, plainTripItinerary, resetFeatures } from './features';
import { GroupContext } from './features/talk/PlaceTalk';
import { useSheetDrag } from './hooks/useSheetDrag';
import { useTripMapData, dayColor } from './hooks/useTripMapData';
import { localEvents } from './import/toBookings';
import { applyPlan, autoPlan, replanDay } from './plan/autoplan';
import { clearDrafts } from './ui/drafts';
import { planChangedNothing, planRunText, undoPlanRun, type PlanRun } from './plan/undoPlan';
import { dayEndpoints, dayStartOf } from './plan/schedule';
import { addBookings, addPlaceTo, stillFits, troubled, movePlace, removeBooking, removePlace, setDayLabel, setDayLock, setDayNote, setDayStart, swapDays, simulateTrip, summarize, updateBooking, updatePlace } from './plan/trip';
import { cityTitle } from './ui/flightFormat';
import { bookingTitle } from './import/toBookings';
import { useTrip } from './store';
import { createSyncedTrip, joinSyncedTrip, loadSync, saveBase, saveSync, type SyncConfig } from './sync';
import { useSoloSync } from './useSoloSync';
import './ui/opener'; // here, not only in the sheets: it must hear the press that opens the first one
import { applyDates, moveDates, TripDates, type DateChange } from './ui/TripDates';
import { MapKey } from './ui/MapKey';
import { hostOpenLink, hostTripLine, hostTrips, type HostTrip } from './collab/hostTrips';
import type { Booking, ISODate, LatLng, Place, Trip } from './types';
import { FlightsPane } from './ui/FlightsPane';
import { HotelsPane, type HotelForm } from './ui/HotelsPane';
import { ReservationsPane } from './ui/ReservationsPane';
import { bookingRows, cleanName, guessKind, setReservation } from './plan/reservations';
import { openingSoon, openText } from './plan/opens';
import { netText } from './netError';
import { Bucket, DayBlock, dayRenderKeys, dayStays, EVENT_LABEL } from './ui/DayBlock';
import { TaxiSheet } from './ui/TaxiSheet';
import { HotelFinderDrawer } from './ui/HotelFinderDrawer';
import { IGear, INav, ISearch, IUsers, IX } from './ui/icons';
import { MapErrorBoundary } from './ui/MapErrorBoundary';
import { loadFailText, retryableLazy, SheetBoundary, SheetLoading } from './ui/lazySheet';
import { Expander } from './ui/motion';
import { canShare, PlanControls, ShareMenu } from './ui/PlanControls';
import { loadGoogleKey, loadKey } from './ui/SettingsSheet';
import { copyTextFallback } from './utils/clipboard';

// the map engine (MapLibre) is the biggest part of the app: the list shows first, the map follows a moment later
const MapView = retryableLazy(() => import('./ui/MapView'), (m) => m.MapView);
const ImportSheet = retryableLazy(() => import('./ui/ImportSheet'), (m) => m.ImportSheet);
const AddPlaceSheet = retryableLazy(() => import('./ui/AddPlaceSheet'), (m) => m.AddPlaceSheet);
const LengthSheet = retryableLazy(() => import('./ui/LengthSheet'), (m) => m.LengthSheet);
import { NoteSheet } from './ui/NoteSheet';
const DirectionsSheet = retryableLazy(() => import('./ui/DirectionsSheet'), (m) => m.DirectionsSheet);
const FindSheet = retryableLazy(() => import('./ui/FindSheet'), (m) => m.FindSheet);
const SettingsSheet = retryableLazy(() => import('./ui/SettingsSheet'), (m) => m.SettingsSheet);
const GroupSheet = retryableLazy(() => import('./collab/GroupSheet'), (m) => m.GroupSheet);
const JoinSheet = retryableLazy(() => import('./collab/GroupSheet'), (m) => m.JoinSheet);
const TalkSheet = retryableLazy(() => import('./features/talk/PlaceTalk'), (m) => m.TalkSheet);
const FoodSheet = FEATURES.food ? retryableLazy(() => import('./features/food/FoodSheet'), (m) => m.FoodSheet) : null;
/** every part loaded on first use: after one fails to load, all of them get a fresh try */
const LAZY_PARTS = [MapView, ImportSheet, AddPlaceSheet, FindSheet, LengthSheet, DirectionsSheet, SettingsSheet, GroupSheet, JoinSheet, TalkSheet, ...(FoodSheet ? [FoodSheet] : [])];
/** Fetch every sheet once the app is idle, so the service worker has them for later with no signal (on the subway,
 *  a sheet never opened before used to fail to load). Only in a built app; errors are ignored (it is a bonus). */
if (import.meta.env.PROD && typeof window !== 'undefined') {
  const warm = () => { void Promise.allSettled([import('./ui/ImportSheet'), import('./ui/AddPlaceSheet'), import('./ui/FindSheet'), import('./ui/LengthSheet'), import('./ui/DirectionsSheet'), import('./ui/SettingsSheet'), import('./collab/GroupSheet'), import('./features/talk/PlaceTalk'), ...(FEATURES.food ? [import('./features/food/FoodSheet')] : [])]); };
  window.addEventListener('load', () => { const idle = (window as Window & { requestIdleCallback?: (f: () => void) => void }).requestIdleCallback; if (idle) idle(warm); else window.setTimeout(warm, 3000); }, { once: true });
}

type Modal =
  | { kind: 'import' } | { kind: 'find' } | { kind: 'add'; picked: LatLng | null; draft?: Partial<Place> } | { kind: 'edit'; place: Place; picked: LatLng | null } | { kind: 'settings' }
  | { kind: 'dir'; to: LatLng & { name: string }; base?: LatLng & { name: string }; prev?: LatLng & { name: string }; day?: true; back?: true; live?: true } | { kind: 'food'; place: Place; meal: 'lunch' | 'dinner'; at: number; date?: ISODate }
  | { kind: 'group' } | { kind: 'join'; session: Session } | { kind: 'talk'; placeId: string } | { kind: 'length'; placeId: string } | { kind: 'note'; date: ISODate } | { kind: 'taxi'; id: string } | null;

/** "Fri 26": a day on the map's chips during the trip */
const chipDay = (d: ISODate) => fmtDay(d).replace(/,/g, '').split(' ').slice(0, 2).join(' ');
/** where a day starts in the list: today starts with its "what's next" card */
const dayTop = (d: string) => {
  const day = document.getElementById(`day-${d}`), before = day?.previousElementSibling;
  return before instanceof HTMLElement && before.matches('.next-up') ? before : day;
};
/** the hotel you woke up in. A day that flies between hotels has no start of its own to plan from, but the ride to the
 *  airport still begins there */
const wokeUpAt = (t: Trip, d: ISODate): LatLng | null => dayEndpoints(t, d).start ?? dayStays(t, d).find((x) => x.what !== 'in')?.b.events.find((e) => e.pos)?.pos ?? null;
/** a phone held upright: the plan and the map share one screen */
const upright = () => !!window.matchMedia?.('(max-width: 820px) and (orientation: portrait)').matches;

/** where the trip's title block folds away as the list scrolls. styles.css (.side[data-scrolled] .head-fold) uses the same query. */
const HEAD_FOLDS = '(pointer: coarse), (max-width: 820px)';

export function App() {
  const local = useTrip(servedByTripServer() ? emptyTrip : seedTrip);
  const { saved, reset } = local;
  const groupApi = useGroup(local);
  const { trip, update, group } = groupApi;

  const [joinPreview, setJoinPreview] = useState<SharedState | null>(null);
  const [joinError, setJoinError] = useState('');
  const joinChecked = useRef(false);
  /** Open the trip a link points at, and say in plain words why when it can't. */
  const lookAtLink = useCallback((s: Session) => {
    setJoinError(''); setJoinPreview(null);
    peekGroup(s).then(setJoinPreview).catch((e: Error) => setJoinError(/not valid|404/i.test(e.message)
      ? 'No trip uses this link. Check that it was copied whole, or ask for a new one.'
      : `Can't reach the trip's server at ${s.serverUrl}. The person who shared the link needs to keep it running, and this device has to reach it: the same Wi-Fi, or a public address.`));
  }, []);
  const [tab, setTab] = useState<'plan' | 'flights' | 'hotels' | 'bookings' | 'money'>('plan');
  const [modal, setModal] = useState<Modal>(null);
  const [shownModal, setShownModal] = useState<Modal>(null);
  const [banner, setBanner] = useState<{ text: string; undo?: { before: Trip; after: Trip }; settings?: boolean; /** offer to re-plan at this pace */ replan?: 0 | 1 | 2; /** an Auto-Plan just ran: how many stops did not fit, and its Undo */ ran?: { unfit: number }; /** the day, or 'wish', to go and look at */ see?: ISODate | 'wish' } | null>(null);
  // the last Auto-Plan run here, kept while the app is open: its Undo must outlive the next hand edit
  const [planRun, setPlanRun] = useState<PlanRun | null>(null);
  const [shownBanner, setShownBanner] = useState<typeof banner>(null);
  const [toolsOpen, setToolsOpen] = useState(false);
  useEffect(() => {
    if (banner) { setShownBanner(banner); return; }
    const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const t = window.setTimeout(() => setShownBanner(null), reduced ? 0 : 190);
    return () => window.clearTimeout(t);
  }, [banner]);
  const [toastText, setToastText] = useState('');
  const [toastOpen, setToastOpen] = useState(false);
  const toastTimerRef = useRef<number | undefined>(undefined);
  const [picking, setPicking] = useState<{ edit?: Place; draft?: Partial<Place> } | null>(null);

  const { sideRef, setTall, onHandleDown, onHandleMove, onHandleEnd, onHandleClick } = useSheetDrag();
  // phones: once a list is scrolled, the trip's title block folds away so the list gets that room; near the top it
  // comes back. Set on the element (no redraw); the gap between 24 and 96 keeps it from flickering at one spot.
  const setHeadFolded = useCallback((side: HTMLElement, on: boolean) => {
    if (on) side.setAttribute('data-scrolled', '');
    else side.removeAttribute('data-scrolled');
    // switched off only where the styles really fold it away: on a laptop it stays in view, so its buttons must work
    const hidden = on && !!window.matchMedia?.(HEAD_FOLDS).matches;
    const head = side.querySelector<HTMLElement & { inert: boolean }>('.head');
    if (head) {
      head.inert = hidden;
      head.setAttribute('aria-hidden', hidden ? 'true' : 'false');
    }
  }, []);
  // a window made narrower or wider while scrolled starts or stops folding the title: keep its buttons in step
  useEffect(() => {
    const folds = window.matchMedia?.(HEAD_FOLDS);
    const sync = () => { const side = sideRef.current; if (side) setHeadFolded(side, side.hasAttribute('data-scrolled')); };
    folds?.addEventListener?.('change', sync);
    return () => folds?.removeEventListener?.('change', sync);
  }, [sideRef, setHeadFolded]);
  useEffect(() => {
    const side = sideRef.current;
    if (!side) return;
    const onScroll = (e: Event) => {
      const el = e.target as HTMLElement;
      if (!el.classList?.contains('pane')) return;
      if (el.scrollTop > 96) setHeadFolded(side, true);
      else if (el.scrollTop < 24) setHeadFolded(side, false);
    };
    side.addEventListener('scroll', onScroll, { capture: true, passive: true });
    return () => side.removeEventListener('scroll', onScroll, { capture: true });
  }, [sideRef, setHeadFolded]);
  // another tab has its own scroll: show the title again when it opens near its top
  useEffect(() => {
    const side = sideRef.current, pane = side?.querySelector<HTMLElement>('.pane:not([hidden])');
    if (side && (!pane || pane.scrollTop < 24)) setHeadFolded(side, false);
  }, [sideRef, tab, setHeadFolded]);

  const [apiKey, setApiKey] = useState(loadKey);
  const [googleKey, setGoogleKey] = useState(loadGoogleKey);
  const [sync, setSync] = useState<SyncConfig | null>(loadSync);
  /** on the trip server's own computer: every trip it keeps, so one is never stuck in a browser or an old address */
  const [savedTrips, setSavedTrips] = useState<HostTrip[]>([]);
  const [planKey, setPlanKey] = useState(0);
  const [resets, setResets] = useState(0);
  const [hotelFinderOpen, setHotelFinderOpen] = useState(false);
  const [datesOpenMobile, setDatesOpenMobile] = useState(false);
  const [focusDay, setFocusDay] = useState<ISODate | null>(null);
  /** where Add place puts a place; kept here because the sheet closes while you pick a spot on the map */
  const [addTo, setAddTo] = useState<ISODate | 'wish'>('wish');
  const [hotPlace, setHotPlace] = useState<string | null>(null);
  const [arrived, setArrived] = useState<string | null>(null);
  const [dragTarget, setDragTarget] = useState<{ id: string; to: ISODate | 'wish'; index?: number } | null>(null);
  const dragIdRef = useRef<string | null>(null);
  const [addingHotel, setAddingHotel] = useState(false);
  // a half-filled hotel form does not wait on the Bookings tab for days: leaving the tab closes it
  const [hotelTab, setHotelTab] = useState(tab);
  if (hotelTab !== tab) { setHotelTab(tab); if (tab !== 'hotels' && addingHotel) setAddingHotel(false); }
  const [hotelForm, setHotelForm] = useState<HotelForm>({ name: '', lat: '', lng: '', checkIn: trip.start, checkOut: trip.end > trip.start ? trip.end : trip.start });

  useEffect(() => {
    if (joinChecked.current || !FEATURES.group) return;
    const s = readJoinLink(window.location.href);
    if (!s) { joinChecked.current = true; return; }
    const sameSession = !!(groupApi.session && groupApi.session.code === s.code && norm(groupApi.session.serverUrl) === norm(s.serverUrl) && !s.memberId);
    if (sameSession) {
      if (group && groupApi.confirmed && !group.state.removed?.includes(group.me.id)) {
        joinChecked.current = true;
        window.history.replaceState(null, '', window.location.pathname);
      } else if (groupApi.error || !groupApi.online) {
        joinChecked.current = true;
        setModal({ kind: 'join', session: s });
        lookAtLink(s);
      }
      return;
    }
    joinChecked.current = true;
    setModal({ kind: 'join', session: s });
    lookAtLink(s);
  }, [group, groupApi.session, groupApi.online, groupApi.error, groupApi.confirmed, lookAtLink]);

  const defaultServer = typeof window !== 'undefined' ? (!servedByTripServer() ? `${window.location.protocol}//${window.location.hostname}:8787` : window.location.origin) : '';

  const joiningTrip = useMemo(() => ({ ...emptyTrip(), name: 'Opening trip…' }), []);
  const previewingJoin = modal?.kind === 'join';
  const displayTrip = previewingJoin ? (joinPreview?.trip ?? joiningTrip) : trip;

  // In a group every active member travels: the plan's fees and passes count at least the active people in the group.
  const groupMembers = useMemo(() => (group ? activeMembers(group.state) : []), [group]);
  const memberCount = previewingJoin ? (joinPreview ? activeMembers(joinPreview).length : 0) : groupMembers.length;
  const viewTrip = useMemo(() => {
    const t = dragTarget ? movePlace(displayTrip, dragTarget.id, dragTarget.to, dragTarget.index) : displayTrip;
    return memberCount > t.travellers ? { ...t, travellers: Math.min(30, memberCount) } : t;
  }, [displayTrip, dragTarget, memberCount]);
  const days = useMemo(() => tripDays(viewTrip.start, viewTrip.end), [viewTrip.start, viewTrip.end]);
  const byId = useMemo(() => new Map(viewTrip.places.map((p) => [p.id, p])), [viewTrip.places]);
  const sims = useMemo(() => simulateTrip(viewTrip), [viewTrip]);
  const summary = useMemo(() => (viewTrip.planned ? summarize(viewTrip) : null), [viewTrip]);
  // your own keys first; in a group whose server shares the host's keys, those (members only)
  const claude = apiKey || groupApi.groupClaude;
  const mapsKey = googleKey || groupApi.hostGoogleKey;
  const reader = useMemo(() => (claude ? async (text: string) => (await import('./import/claude')).aiReader(claude)(text) : undefined), [claude]);

  const flash = useCallback((s: string) => {
    window.clearTimeout(toastTimerRef.current);
    setToastText(s);
    setToastOpen(true);
    toastTimerRef.current = window.setTimeout(() => setToastOpen(false), 2800);
  }, []);
  const inGroup = !!groupApi.session;
  const { syncFailed, setSyncFailed, syncNow } = useSoloSync({ sync, trip, update, active: !inGroup, onNews: flash });
  // a change the group's server refused: say so, never let it vanish quietly
  useEffect(() => { if (groupApi.refused) flash(groupApi.refused.text); }, [groupApi.refused, flash]);
  // the group's own messages, such as being removed by an admin
  useEffect(() => { if (groupApi.error) flash(groupApi.error); }, [groupApi.error, flash]);

  const tabRef = useRef(tab);
  tabRef.current = tab;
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
    // the map goes to a friend's new place only while you are on the Plan tab, and only for a moment
    if (tabRef.current === 'plan') setArrived(id);
    const t = window.setTimeout(() => { setHotPlace((cur) => (cur === id ? null : cur)); setArrived((cur) => (cur === id ? null : cur)); }, 4000);
    return () => window.clearTimeout(t);
  }, [group, flash]);

  useEffect(() => () => { window.clearTimeout(toastTimerRef.current); }, []);

  useEffect(() => {
    if (modal) { setShownModal(modal); return; }
    const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const t = window.setTimeout(() => setShownModal(null), reduced ? 0 : 210);
    return () => window.clearTimeout(t);
  }, [modal]);

  // Served by a trip server, a trip of your own gets a copy there as soon as it has anything in it, and every change
  // after that is sent too (above). So the trip survives a new share-link address, another browser or a cleared one.
  const startingCopy = useRef(false);
  useEffect(() => {
    if (!servedByTripServer() || inGroup || sync || startingCopy.current || previewingJoin) return;
    if (!trip.places.length && !trip.bookings.length) return;
    startingCopy.current = true;
    createSyncedTrip(window.location.origin, trip)
      .then((r) => { setSync({ serverUrl: window.location.origin, tripId: r.id, inboundEmail: r.inboundEmail }); setSyncFailed(false); })
      .catch(() => setSyncFailed(true))
      .finally(() => { startingCopy.current = false; });
  }, [trip, inGroup, sync, previewingJoin, setSyncFailed]);

  useEffect(() => {
    if (servedByTripServer() && onHostComputer() && !group) void hostTrips().then(setSavedTrips);
  }, [group]);
  const openSaved = useCallback(async (t: HostTrip, memberId?: string) => {
    try {
      if (t.kind === 'group' && memberId) { window.location.assign(await hostOpenLink(t.code, memberId)); return; }
      const r = await joinSyncedTrip(window.location.origin, t.code);
      setSync({ serverUrl: window.location.origin, tripId: r.id, inboundEmail: r.inboundEmail });
      update(() => r.trip);
      flash(`Opened ${r.trip.name}`);
    } catch (e) { flash(netText(e, "that trip can't open")); }
  }, [update, flash]);

  const runPlan = useCallback((weight: 0 | 1 | 2, t: Trip = trip) => {
    const r = autoPlan(t, weight);
    const next = { ...applyPlan(t, r, weight), unplacedWhy: Object.fromEntries(r.unplaced.map((u) => [u.id, u.why])) };
    // only for the trip as it is: one passed in (with a booking just added) still has to be saved
    if (t === trip && planChangedNothing(t, next)) { if (t.weight !== weight) update((cur) => ({ ...cur, weight })); return next; }
    update(() => next);
    setPlanRun({ before: t, after: next });
    setPlanKey((k) => k + 1);
    return next;
  }, [trip, update]);
  /** plan, then say what it did: stops it could not fit are far down the list, so they must be named here */
  const planAndSay = useCallback((w: 0 | 1 | 2) => {
    const next = runPlan(w);
    const same = planChangedNothing(trip, next);
    setBanner({ text: planRunText(next, trip), ...(same && !next.unplaced.length ? {} : { ran: { unfit: next.unplaced.length } }) });
  }, [runPlan, trip]);

  // In a group a re-plan rearranges everyone's days, including stops friends placed by hand: ask first.
  const sharedPlan = groupMembers.length > 1;
  const askReplan = useCallback((w: 0 | 1 | 2, why = '') => {
    // ask whenever anything is on a day, planned or moved by hand: a hand move must never be undone without a word
    const anyPlanned = Object.values(trip.days).some((d) => d.length > 0);
    if (!anyPlanned) { planAndSay(w); return; }
    // say what really leaves the plan: a stop moved by hand can still be dropped when its day no longer fits it
    const onDay = new Set(Object.values(trip.days).flat());
    const out = autoPlan(trip, w).unplaced.filter((u) => onDay.has(u.id)).map((u) => trip.places.find((p) => p.id === u.id)?.name).filter(Boolean);
    // alone, ask only when stops would come off their days: the rest is one Undo away
    if (!sharedPlan && !out.length) { planAndSay(w); return; }
    const lost = out.length ? ` ${out.length === 1 ? '1 stop' : `${out.length} stops`} would leave the plan for "Did not fit": ${out.slice(0, 5).join(', ')}${out.length > 5 ? ` and ${out.length - 5} more` : ''}.` : '';
    const nLocked = tripDays(trip.start, trip.end).filter((d) => trip.lockedDays?.[d]).length;
    const ask = nLocked ? `Re-plan the unlocked days? ${nLocked === 1 ? '1 locked day stays' : `${nLocked} locked days stay`} as ${nLocked === 1 ? 'it is' : 'they are'}.` : sharedPlan ? "Re-plan everyone's days?" : 'Re-plan your days?';
    setBanner({ text: `${why}${ask} Stops can move to other days and times; set times and tickets stay.${lost} You can undo it.`, replan: w });
  }, [sharedPlan, trip, planAndSay]);

  // what Undo would give now; null when there is nothing of that plan left to take back
  const planUndo = useMemo(() => (planRun ? undoPlanRun(trip, planRun) : null), [trip, planRun]);
  // a plan from before the app was last opened can be taken back too, until the days are edited
  const canUndoPlan = !!planUndo || !!(trip.planned && trip.before);
  const undoPlan = useCallback(() => {
    if (planUndo) {
      update(() => planUndo.trip);
      const n = planUndo.kept;
      flash(`Auto-plan undone.${n ? ` ${n === 1 ? '1 stop' : `${n} stops`} moved since ${n === 1 ? 'stays where it is' : 'stay where they are'}.` : ''}`);
    } else update((t) => (t.before ? { ...t, ...t.before, planned: false, before: undefined, unplacedWhy: undefined } : t));
    setPlanRun(null);
    setBanner((b) => (b?.ran ? null : b));
    setPlanKey((k) => k + 1);
  }, [planUndo, update, flash]);

  const onAddBookings = useCallback((added0: Booking[]) => {
    setModal(null);
    const before = trip;
    // in a group a new flight is for the people in it now; a friend who joins later is not put on it
    const bs = groupMembers.length ? added0.map((b) => (b.kind === 'flight' && !b.who ? { ...b, who: groupMembers.map((m) => m.id) } : b)) : added0;
    const r = addBookings(trip, bs);
    let next = r.trip;
    const msgs: string[] = [];
    if (r.skipped) msgs.push(`Skipped ${r.skipped} already in this trip.`);
    if (r.stretched.includes('end')) msgs.push(`Trip now ends ${fmtDay(next.end)} to fit your booking.`);
    if (r.stretched.includes('start')) msgs.push(`Trip now starts ${fmtDay(next.start)}.`);
    const added = bs.length - r.skipped;
    // alone, the plan follows the new booking at once; in a group, re-planning everyone's days is offered, not done
    const offerReplan = added > 0 && next.planned && sharedPlan;
    if (added && next.planned && !sharedPlan) { next = runPlan(next.weight, next); msgs.push('Auto-Plan re-ran around your bookings.'); } else update(() => next);
    const flights = bs.filter((b) => b.kind === 'flight');
    if (added && !msgs.length) msgs.push(flights.length === added ? `Added ${added > 1 ? `${added} flights` : `flight ${flights[0].title}`}.` : `Added ${added} booking${added > 1 ? 's' : ''}.`);
    const hotel = added > 0 && bs.some((b) => b.kind === 'hotel');
    if (hotel) msgs.push('Daily routes now start and end at your booked hotel.');
    if (offerReplan) msgs.push('Re-plan the days around it?');
    setBanner({ text: msgs.join(' '), undo: r.stretched.length || added ? { before, after: next } : undefined, ...(offerReplan ? { replan: next.weight } : {}) });
    setTab('plan');
  }, [trip, runPlan, update, sharedPlan, groupMembers]);

  const onDrop = useCallback((to: ISODate | 'wish', index?: number) => (e: DragEvent) => {
    e.preventDefault(); e.stopPropagation();
    const id = e.dataTransfer.getData('text/place') || dragIdRef.current;
    dragIdRef.current = null;
    setDragTarget(null);
    if (id) update((t) => movePlace(t, id, to, index));
  }, [update]);

  const onDragStartId = useCallback((id: string) => { dragIdRef.current = id; }, []);
  const onDragPreview = useCallback((to: ISODate | 'wish', index?: number) => {
    const id = dragIdRef.current;
    if (!id) return;
    setDragTarget((cur) => (cur?.id === id && cur.to === to && cur.index === index ? cur : { id, to, index }));
  }, []);
  const onDragFinish = useCallback(() => { dragIdRef.current = null; setDragTarget(null); }, []);

  const { hotelBookings, displayPins, lines, allBases, cities, stayColors } = useTripMapData({
    viewTrip, sims, byId, focusDay, hotPlace, group: previewingJoin ? null : group,
  });

  const outsideBookings = useMemo(
    () => displayTrip.bookings.flatMap((b) => localEvents(b).filter((e) => !days.includes(e.date)).map((e) => ({ b, e }))),
    [displayTrip.bookings, days],
  );

  // the day handlers read the trip from here, so they stay the same functions and an edit redraws only the days it changes
  const live = useRef({ trip, byId, group });
  live.current = { trip, byId, group };
  const handleMove = useCallback((id: string, to: ISODate | 'wish' | 'remove' | 'edit' | 'length' | 'book' | 'next' | 'skip') => {
    const { trip, byId } = live.current;
    // on the day: do this one now, or leave it out. Both say what happened, with Undo
    if (to === 'next' || to === 'skip') {
      const day = Object.keys(trip.days).find((d) => trip.days[d].includes(id));
      if (!day) return;
      const name = shortName(byId.get(id)?.name ?? 'This stop');
      const rest = trip.days[day].filter((x) => x !== id);
      // after the stops that have started: you are at the last of those
      const started = new Set(simsRef.current.find((x) => x.date === day)?.rows.filter((r) => r.start <= nowMinRef.current).map((r) => r.place.id));
      const at = rest.reduce((n, x, i) => (started.has(x) ? i + 1 : n), 0);
      const go = (t: Trip) => (to === 'skip' ? movePlace(t, id, 'wish') : movePlace(t, id, day, at));
      update(go);
      setBanner({ text: to === 'skip' ? `Skipped ${name}. It is in the wishlist.` : `${name} is next.`, undo: { before: trip, after: go(trip) } });
      return;
    }
    if (to === 'length') { setModal({ kind: 'length', placeId: id }); return; }
    // "Needs booking" on a stop: it joins the Bookings tab as to book; again takes it off
    if (to === 'book') {
      const p = byId.get(id);
      if (p?.reservation) dropReservation(id);
      else if (p) update((t) => setReservation(t, id, { kind: guessKind(p), status: 'todo' }));
      return;
    }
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
    // a move from the menu lands somewhere off screen: say where it went, with Undo
    const name = byId.get(id)?.name ?? 'Place';
    const before = trip, after = movePlace(before, id, to);
    update((t) => movePlace(t, id, to));
    const n = tripDays(before.start, before.end).indexOf(to as ISODate);
    setBanner({ text: to === 'wish' ? `Moved ${name} to the wishlist.` : `Moved ${name} to Day ${n + 1}.`, undo: { before, after } });
  }, [update]);

  const toBookCount = displayTrip.places.filter((p) => p.reservation?.status === 'todo').length;
  /** a stop no longer needs booking: its booking number and PIN go with it, so offer Undo in the banner */
  const dropReservation = (id: string) => {
    const before = live.current.trip, p = before.places.find((x) => x.id === id);
    if (!p?.reservation) return;
    update((t) => setReservation(t, id, null));
    setBanner({ text: `${cleanName(p.name)} is off the booking list.`, undo: { before, after: setReservation(before, id, null) } });
  };
  /** remove a flight or a hotel, with Undo in the banner */
  const removeBookingWithUndo = (b: Booking) => {
    const before = trip;
    update((t) => removeBooking(t, b.id));
    setBanner({ text: `Removed ${b.title}.`, undo: { before, after: removeBooking(before, b.id) } });
  };

  /** save a changed flight or hotel, with Undo; the days are re-planned only if you say so */
  const editBooking = (b: Booking) => {
    const before = trip, old = before.bookings.find((x) => x.id === b.id);
    if (!old || JSON.stringify(old) === JSON.stringify(b)) return;
    const r = updateBooking(before, b);
    update((t) => updateBooking(t, b).trip);
    const at = (x: Booking) => JSON.stringify(x.events.map((e) => [e.type, e.date, e.time, e.pos]));
    const msgs = [`Saved ${cityTitle(bookingTitle(b))}.`];
    if (r.stretched.includes('start')) msgs.push(`Trip now starts ${fmtDay(r.trip.start)}.`);
    if (r.stretched.includes('end')) msgs.push(`Trip now ends ${fmtDay(r.trip.end)}.`);
    const replan = before.planned && at(old) !== at(b);
    if (replan) msgs.push('Re-plan the days around it?');
    setBanner({ text: msgs.join(' '), undo: { before, after: r.trip }, ...(replan ? { replan: r.trip.weight } : {}) });
  };

  /** one day's start, or every day's: applies immediately with Undo in the banner (no blocking confirm) */
  const onStart = useCallback((d: ISODate | 'all', at: string | null) => {
    const { trip } = live.current;
    if (d !== 'all') {
      const after = setDayStart(trip, d, at);
      update((t) => setDayStart(t, d, at));
      setBanner({ text: `Day ${tripDays(trip.start, trip.end).indexOf(d) + 1} now starts at ${clockHM(dayStartOf(after, d))}.`, undo: { before: trip, after } });
      return;
    }
    const before = trip, after = setDayStart(trip, 'all', at);
    update((t) => setDayStart(t, 'all', at));
    setBanner({ text: `Every day now starts at ${at}.`, undo: { before, after } });
  }, [update]);
  const onDur = useCallback((id: string, min: number) => update((t) => ({ ...t, places: t.places.map((p) => (p.id === id ? { ...p, dur: min } : p)) })), [update]);
  /** swap two days' plans, with Undo */
  const onSwap = useCallback((a: ISODate, b: ISODate) => {
    const { trip, byId } = live.current;
    const before = trip, after = swapDays(trip, a, b);
    if (after === before) return;
    const all = tripDays(trip.start, trip.end);
    update((t) => swapDays(t, a, b));
    const kept = [a, b].flatMap((d) => (before.days[d] ?? []).filter((id) => byId.get(id)?.fixed?.date === d)).length;
    setBanner({ text: `Swapped Day ${all.indexOf(a) + 1} and Day ${all.indexOf(b) + 1}.${kept ? ` ${kept === 1 ? 'A ticketed stop stays' : `${kept} ticketed stops stay`} on ${kept === 1 ? 'its' : 'their'} date.` : ''}`, undo: { before, after } });
  }, [update]);
  const onLabel = useCallback((d: ISODate, label: string) => update((t) => setDayLabel(t, d, label)), [update]);
  const onNote = useCallback((d: ISODate, note: string) => update((t) => setDayNote(t, d, note)), [update]);
  const onStay = useCallback((id: string) => setModal({ kind: 'taxi', id }), []);
  const onNoteSheet = useCallback((d: ISODate) => setModal({ kind: 'note', date: d }), []);
  const onLock = useCallback((d: ISODate, on: boolean) => update((t) => setDayLock(t, d, on)), [update]);

  // the browser tab and the phone's app switcher say which trip this is
  useEffect(() => { document.title = displayTrip.name && displayTrip.name !== 'My trip' ? `${displayTrip.name} · Travel Planner` : 'Travel Planner'; }, [displayTrip.name]);

  // the picked day's chip scrolls into the one-row day filter on phones
  useEffect(() => {
    const pill = document.querySelector<HTMLElement>('.hud-pill[aria-pressed="true"]');
    const row = pill?.parentElement;
    if (pill && row && row.scrollWidth > row.clientWidth) row.scrollTo({ left: pill.offsetLeft - row.clientWidth / 2 + pill.offsetWidth / 2, behavior: 'smooth' });
  }, [focusDay]);
  const onToggleDay = useCallback((d: ISODate) => {
    setFocusDay((cur) => (cur === d ? null : d));
    // on a phone, lower the sheet so the day you picked is visible on the map
    if (window.matchMedia?.('(max-width: 820px) and (orientation: portrait)').matches) setTall(false);
  }, [setTall]);
  // the page itself never scrolls (only the list does): if a menu or focus scrolls it, put it back
  useEffect(() => {
    const back = () => { const s = document.scrollingElement; if (s && s.scrollTop) s.scrollTop = 0; if (document.body.scrollTop) document.body.scrollTop = 0; };
    window.addEventListener('scroll', back, { passive: true });
    document.body.addEventListener('scroll', back, { passive: true });
    return () => { window.removeEventListener('scroll', back); document.body.removeEventListener('scroll', back); };
  }, []);
  /** bring a day (or 'unfit' and 'wish', the two lists under the days) into view in the list: from a map chip, the "what's next" row, or opening the app during the trip */
  const showDay = useCallback((d: ISODate) => {
    setTab('plan');
    // scroll only the list: scrollIntoView would also scroll the page on a phone and push the map and day chips off screen
    const go = (behavior: ScrollBehavior) => {
      const el = dayTop(d);
      const pane = el?.closest<HTMLElement>('.pane');
      if (!el || !pane) return;
      // land just under the bar that stays at the top, not behind it; today lands on its card, which needs no bar
      const under = el.matches('.next-up') ? 0 : pane.querySelector<HTMLElement>('.next-bar-main')?.offsetHeight ?? 0;
      const far = el.getBoundingClientRect().top - pane.getBoundingClientRect().top - under;
      // a long glide is still running when the settling jump below comes, and then ends past the day: jump there instead
      pane.scrollTo?.({ top: pane.scrollTop + far, behavior: Math.abs(far) > 3 * pane.clientHeight ? 'auto' : behavior });
    };
    window.requestAnimationFrame(() => go('smooth'));
    // the map and the hotel ideas above the list can still be loading and push the days down: settle on the day again,
    // unless you have touched the list since (it must never pull you back from where you scrolled to)
    let touched = false;
    const mine = () => { touched = true; };
    const opts = { passive: true, once: true } as const;
    window.addEventListener('touchstart', mine, opts);
    window.addEventListener('wheel', mine, opts);
    window.setTimeout(() => {
      window.removeEventListener('touchstart', mine);
      window.removeEventListener('wheel', mine);
      const el = dayTop(d);
      const pane = el?.closest('.pane');
      // only if the day has really slid away from the top of the list
      if (!touched && el && pane && Math.abs(el.getBoundingClientRect().top - pane.getBoundingClientRect().top) > 24) go('auto');
    }, 700);
  }, []);
  /** add a place to a day or the wishlist; today, never before a stop that has already started */
  const placed = (t: Trip, p: Place, to: ISODate | 'wish') => addPlaceTo(t, p, to, to === today ? sims.find((x) => x.date === to)?.rows.filter((r) => r.start <= nowMin).length ?? 0 : 0);
  /** go to a day, the wishlist or "Did not fit", and carry on from there with the keyboard */
  const showList = useCallback((d: ISODate | 'wish' | 'unfit') => {
    showDay(d);
    // a frame later: a sheet that was open has by then let go of the page
    window.requestAnimationFrame(() => {
      const el = document.getElementById(`day-${d}`);
      (el?.querySelector<HTMLElement>('.day-toggle') ?? el)?.focus({ preventScroll: true });
    });
  }, [showDay]);
  const wall = useNow();
  // after midnight a night out still belongs to the day it started
  const { today, nowMin } = useMemo(() => dayNow(sims, wall.today, wall.nowMin), [sims, wall]);
  const nowMinRef = useRef(nowMin); nowMinRef.current = nowMin;
  // before the trip: a booking that has just opened, or is about to, said where you will see it (looked at again every minute)
  const opening = useMemo(() => openingSoon(bookingRows(displayTrip), Date.now()), [displayTrip, nowMin, today]); // eslint-disable-line react-hooks/exhaustive-deps
  // The day's own "no longer works" note re-orders that day only: never the whole trip, never a stop dropped.
  // Today, the stops already over stay where they were. One stable callback, so the days do not redraw for it.
  const todayRef = useRef(today); todayRef.current = today;
  const onTripRef = useRef(false); onTripRef.current = today >= viewTrip.start && today <= viewTrip.end;
  const onReplanDay = useCallback((date: ISODate) => {
    const before = live.current.trip;
    const n = tripDays(before.start, before.end).indexOf(date) + 1;
    const done = date === todayRef.current ? (simsRef.current.find((x) => x.date === date)?.rows.filter((r) => r.end <= nowMinRef.current).length ?? 0) : 0;
    const r = replanDay(before, date, before.weight, done);
    const name = (id: string) => live.current.byId.get(id)?.name ?? 'a stop';
    const stuck = r.stuck.length ? ` ${r.stuck.map(name).join(', ')} still ${r.stuck.length === 1 ? 'does' : 'do'} not fit: move ${r.stuck.length === 1 ? 'it' : 'them'} to another day from the stop's menu.` : '';
    if (!r.changed) { setBanner({ text: `No better order for Day ${n}.${stuck || ' Move a stop to another day from its menu.'}` }); return; }
    const after = { ...before, days: { ...before.days, [date]: r.order } };
    update(() => after);
    setBanner({ text: `Re-ordered Day ${n}. Other days are unchanged.${stuck}`, undo: { before, after } });
  }, [update]);
  /** the days whose plan breaks a rule, by number */
  const brokenDays = useMemo(() => sims.map((x, i) => (x.rows.some(troubled(x.date)) ? i + 1 : 0)).filter(Boolean), [sims]);
  const up = useMemo(() => (previewingJoin ? null : nextUp(sims, today, nowMin)), [previewingJoin, sims, today, nowMin]);
  // on the day: the next thing that will not wait, and whether you should already have left a stop
  const [leftStops, setLeftStops] = useState<ReadonlySet<string>>(() => { try { return new Set(JSON.parse(sessionStorage.getItem(`left:${today}`) ?? '[]') as string[]); } catch { return new Set<string>(); } });
  const onLeft = useCallback((id: string) => setLeftStops((cur) => {
    const next = new Set(cur).add(id);
    try { sessionStorage.setItem(`left:${today}`, JSON.stringify([...next])); } catch { /* private mode */ }
    return next;
  }), [today]);
  const todaySim = up && up.kind !== 'done' ? sims.find((s) => s.date === up.date) : undefined;
  // "I'm here": one location check, matched to today's stops. Where you are then beats what the clock guesses.
  const [here, setHere] = useState<{ id: string | null; msg: string; at?: number } | null>(() => { try { return JSON.parse(sessionStorage.getItem(`here:${today}`) ?? 'null'); } catch { return null; } });
  const [hereBusy, setHereBusy] = useState(false);
  /** where the phone last said it was: a dot on the map */
  const [mePos, setMePos] = useState<LatLng | null>(null);
  const keepHere = useCallback((h: { id: string | null; msg: string; at?: number } | null) => {
    setHere(h);
    try { if (h && h.id !== undefined) sessionStorage.setItem(`here:${today}`, JSON.stringify(h)); } catch { /* private mode */ }
  }, [today]);
  const onHere = useCallback(() => {
    const rows = todaySim?.rows;
    if (!rows?.length || hereBusy) return;
    if (!('geolocation' in navigator)) { setHere({ id: null, msg: 'This browser cannot share your location.' }); return; }
    setHereBusy(true);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setHereBusy(false);
        const me = { lat: p.coords.latitude, lng: p.coords.longitude };
        setMePos(me);
        const found = nearestStop(rows, me, p.coords.accuracy, nowMinRef.current);
        if (!found) { setHere(null); return; }
        // not at a stop: what helps is how far the next one is, not the name of one you may have finished
        const to = found.there ? undefined : (rows.find((r) => r.start > nowMinRef.current) ?? rows.find((r) => r.end > nowMinRef.current))?.place;
        const msg = to ? `You are ${toNextText(me, to)} Tap Directions for the way.` : hereText(rows, found, nowMinRef.current);
        if (!found.there) { keepHere({ id: null, msg, at: nowMinRef.current }); return; }
        // you are at this stop, so the ones before it are behind you
        rows.slice(0, found.index).forEach((r) => onLeft(r.place.id));
        keepHere({ id: rows[found.index].place.id, msg, at: nowMinRef.current });
      },
      (e) => {
        setHereBusy(false);
        setHere({ id: null, msg: e.code === e.PERMISSION_DENIED
          ? 'Location is off for this site. Allow it in your browser settings to use this.'
          : 'Could not find your location just now. Try again in a moment.' });
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 },
    );
  }, [todaySim, hereBusy, onLeft, keepHere]);
  // a flying day can have no stops left (or none at all): its flight still counts, so read today's own day, not the row's
  const todayOwnSim = up ? sims.find((s) => s.date === today) : undefined;
  const flightsToday = useMemo(() => (todayOwnSim ? flightsLeaving(viewTrip, todayOwnSim.date, group?.me.id) : []), [todayOwnSim, viewTrip, group?.me.id]);
  const allDue = useMemo(() => (todayOwnSim ? deadlines(todayOwnSim, flightsToday, wokeUpAt(viewTrip, todayOwnSim.date)) : []), [todayOwnSim, flightsToday, viewTrip]);
  const deadline = useMemo(() => nextDeadline(allDue, nowMin), [allDue, nowMin]);
  /** a flight still to come today, however far off: "Today is done" must not hide it */
  const flightLater = useMemo(() => flightsToday.map((f) => { const at = toMin(f.time), d = allDue.find((x) => x.kind === 'flight' && x.at === at); return { ...f, at, ...(d?.beBy !== undefined ? { beBy: d.beBy, leaveBy: d.leaveBy } : {}) }; }).find((f) => f.at > nowMin) ?? null, [flightsToday, allDue, nowMin]);
  // "I'm here" holds only while it can still be true: for up to 90 minutes, and never past the end of the stop after
  // the one you checked in at. After that the clock decides again (a morning check-in must not pin the whole day).
  const hereId = useMemo(() => {
    if (!here?.id || leftStops.has(here.id) || !todaySim) return null;
    const i = todaySim.rows.findIndex((r) => r.place.id === here.id);
    if (i < 0) return null;
    const until = (todaySim.rows[i + 1] ?? todaySim.rows[i]).end;
    if ((here.at !== undefined && nowMin - here.at > 90) || nowMin >= until) return null;
    return here.id;
  }, [here, leftStops, todaySim, nowMin]);
  const late: LateCheck | null = useMemo(() => {
    if (!up || up.kind === 'done' || !todaySim) return null;
    // you said where you are (and have not left it): that stop, against the plan
    const hi = hereId ? todaySim.rows.findIndex((r) => r.place.id === hereId) : -1;
    if (hi >= 0) {
      const at = todaySim.rows[hi], next = todaySim.rows[hi + 1];
      if (next?.place.fixed?.date === todaySim.date) return { id: at.place.id, name: at.place.name };
      const st = hereStatus(todaySim.rows, hi, nowMin);
      return { id: at.place.id, name: at.place.name, ...(st.kind === 'late' && st.by >= LATE_ASK ? { leaveAt: st.leaveAt, lateBy: st.by } : {}) };
    }
    // a ticketed next stop cannot move: its countdown says when to leave, so you are not asked, but you can still push
    // back, and the card then says what that would miss before anything changes
    const ticketed = (r?: { place: { fixed?: { date: string } } }) => r?.place.fixed?.date === todaySim.date;
    if (up.kind === 'now') return { id: up.row.place.id, name: up.row.place.name };
    const i = todaySim.rows.indexOf(up.row);
    const due = ticketed(up.row) ? null : dueToLeave(todaySim.rows, i, nowMin, leftStops);
    if (due) return { id: due.from.place.id, name: due.from.place.name, leaveAt: due.leaveAt, lateBy: due.lateBy };
    const prev = todaySim.rows[i - 1];
    return prev && !leftStops.has(prev.place.id) ? { id: prev.place.id, name: prev.place.name } : null;
  }, [up, todaySim, nowMin, leftStops, hereId]);
  // where you said you are beats the clock's guess for the row's heading: "Now · teamLab Planets", and what is next
  const upShown = useMemo(() => {
    if (!up || up.kind === 'done' || !todaySim || !hereId) return up;
    const i = todaySim.rows.findIndex((r) => r.place.id === hereId);
    if (i < 0) return up;
    const next = todaySim.rows[i + 1];
    return { kind: 'now' as const, row: todaySim.rows[i], dayIndex: up.dayIndex, date: up.date, ...(next ? { next } : {}) };
  }, [up, todaySim, hereId]);
  /** a push that would miss a set time waits here for an answer; nothing has changed yet */
  const [pushAsk, setPushAsk] = useState<PushAsk | null>(null);
  const doPush = useCallback((id: string, minutes: number, skip?: string) => {
    const before = live.current.trip;
    const go = (t: Trip) => { const p = pushBack(t, id, minutes); return skip ? movePlace(p, skip, 'wish') : p; };
    const name = (x: string) => shortName(live.current.byId.get(x)?.name ?? 'this stop');
    update(go);
    setPushAsk(null);
    setHere((h) => (h ? { ...h, msg: '' } : h));
    setBanner({ text: `Pushed the rest of today back ${minutes} min: ${name(id)} runs longer.${skip ? ` Skipped ${name(skip)}: it is in the wishlist.` : ''}`, undo: { before, after: go(before) } });
  }, [update]);
  const onPushBack = useCallback((id: string, minutes: number) => {
    const missed = missedBy(live.current.trip, todayRef.current, id, minutes);
    if (missed.length) setPushAsk({ id, minutes, missed: missedText(missed), skip: skipToSave(live.current.trip, todayRef.current, id, minutes) });
    else doPush(id, minutes);
  }, [doPush]);
  // the question is about the stop you were at: once the day has moved on, it no longer stands
  useEffect(() => { setPushAsk(null); }, [late?.id, today]);
  const tonight = useMemo(() => (up ? dayStays(viewTrip, today).find((x) => x.what !== 'out')?.b : undefined), [up, viewTrip, today]);
  const card = useMemo(() => {
    if (!upShown) return null;
    const next = upShown.kind === 'now' ? upShown.next : upShown.kind === 'next' ? upShown.row : undefined;
    const fly = flightNext(upShown, flightLater);
    const same = !!deadline && (fly ? deadline.kind === 'flight' : !!next && deadline.id === next.place.id);
    // hours away, one large "Leave 12:56" says it all; close to it, the countdown takes over
    const calm = same && deadline!.tone === 'calm' && deadline!.ride > 0;
    const counted = same && !calm;
    const text = cardText(upShown, { sim: todayOwnSim, nowMin, flight: flightLater, counted, ahead: flightAhead(viewTrip, today, group?.me.id), stay: tonight?.title });
    const to = fly ? (fly.pos ? { ...fly.pos, name: airportText(fly) } : null) : next ? { ...next.place, name: next.place.name } : null;
    // from the day's last stop on, the way that matters is the one back to the hotel
    const end = !fly && !next && todayOwnSim?.rows.length ? dayEndpoints(viewTrip, today).end : null;
    return { text, to, home: end ?? null, counted, calm };
  }, [upShown, flightLater, deadline, todayOwnSim, nowMin, viewTrip, today, group?.me.id, tonight]);
  /** directions on the day itself start from where the phone is; the plan's own start is one tap away in the sheet */
  const goNow = useCallback((to: LatLng & { name: string }) => setModal({ kind: 'dir', to, live: true }), []);
  const doneToday = todayOwnSim ? todayOwnSim.rows.filter((r) => r.end <= nowMin).length : 0;
  const pins = useMemo(() => (mePos ? [...displayPins, { id: '_me', pos: mePos, color: 'var(--accent)', text: '', label: 'You are here', kind: 'me' as const }] : displayPins), [displayPins, mePos]);
  // during the trip, open on today's day
  const openedOnToday = useRef(false);
  useEffect(() => {
    if (openedOnToday.current || !up) return;
    openedOnToday.current = true;
    showDay(up.date);
    // on the trip the map shows today's route, not the whole of Japan
    setFocusDay(up.date);
    // and on a phone the plan gets the screen: the map is one tap on the handle away
    if (upright()) setTall(true);
  }, [up, showDay, setTall]);

  /** new trip dates, from the date boxes or the date poll: every stop that keeps its day keeps its place, nothing is re-planned */
  const changeDates = (c: DateChange) => {
    const before = trip, after = applyDates(before, c);
    update((t) => applyDates(t, c));
    setBanner({ text: `The trip is now ${fmtDay(after.start)} – ${fmtDay(after.end)}.${c.lost ? ` ${c.lost === 1 ? '1 stop is' : `${c.lost} stops are`} in the wishlist.` : ''}`, undo: { before, after } });
  };
  /** a tap on a map pin: its stop lights up and comes into view in the list. Directions is on the pin's label, and a
   *  second tap on the same pin (the backup maps have no button on their labels) */
  const tappedPin = useRef<string | null>(null);
  const pinDirections = useCallback((id: string) => { if (id === '_me') return; const p = id.startsWith('_base_') ? allBases[+id.slice(6)] : byId.get(id); if (p) setModal({ kind: 'dir', to: p, ...(onTripRef.current && (id.startsWith('_base_') || live.current.trip.days[todayRef.current]?.includes(id)) ? { live: true as const } : {}) }); }, [allBases, byId]);
  /** bring a stop into view in the list; false when it is not on screen to scroll to (folded away with the stops already done) */
  const scrollToStop = useCallback((id: string) => {
    const el = document.querySelector<HTMLElement>(`[data-stop="${CSS.escape(id)}"]`), pane = el?.closest<HTMLElement>('.pane');
    if (!el || !pane) return false;
    const over = pane.getBoundingClientRect(), at = el.getBoundingClientRect();
    const head = 96; // the day's heading and "what's next" stay at the top of the list
    const bottom = Math.min(over.bottom, window.innerHeight); // on a phone the list runs on below the screen
    if (at.top >= over.top + head && at.bottom <= bottom - 8) return true;
    const far = at.top - over.top - Math.max(head, (bottom - over.top - at.height) / 3);
    pane.scrollTo?.({ top: pane.scrollTop + far, behavior: Math.abs(far) > 3 * pane.clientHeight ? 'auto' : 'smooth' });
    return true;
  }, []);
  /** from Find: the stop's day opens, its pin lights up and the list lands on it */
  const goToStop = useCallback((id: string) => {
    setModal(null);
    const day = Object.keys(daysRef.current).find((d) => daysRef.current[d].includes(id));
    if (!day) { showList(live.current.trip.unplaced.includes(id) ? 'unfit' : 'wish'); return; }
    tappedPin.current = id;
    setHotPlace(id);
    setFocusDay(day);
    setTab('plan');
    // two frames: the sheet lets go of the page and the day opens first
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => { if (!scrollToStop(id)) showDay(day); }));
  }, [scrollToStop, showDay, showList]);
  const onPin = useCallback((id: string) => {
    if (tappedPin.current === id && hotRef.current === id) { pinDirections(id); return; }
    if (id === '_me') return;
    tappedPin.current = id;
    setHotPlace(id);
    if (id.startsWith('_base_')) return;
    setTab('plan');
    window.requestAnimationFrame(() => { scrollToStop(id); });
  }, [pinDirections, scrollToStop]);
  const onMapBlank = useCallback(() => { tappedPin.current = null; setHotPlace(null); }, []);

  const onCopyItinerary = useMemo(() => (plainTripItinerary ? async () => {
    const text = plainTripItinerary!(trip);
    if (canShare()) { try { await navigator.share({ title: trip.name, text }); return; } catch (e) { if ((e as Error)?.name === 'AbortError') return; } }
    if (await copyTextFallback(text)) flash('Itinerary copied to clipboard');
    else if (navigator.share) { try { await navigator.share({ title: trip.name, text }); } catch { /* cancelled */ } }
    else flash('Could not copy — use Save as text instead');
  } : undefined), [trip, flash]);

  const onWeight = useCallback((w: 0 | 1 | 2) => {
    if (trip.planned || (sharedPlan && Object.values(trip.days).some((d) => d.length > 0))) askReplan(w, `${(['Fastest', 'Balanced', 'Cheapest'] as const)[w]} changes the plan. `);
    else update((t) => ({ ...t, weight: w }));
  }, [trip.planned, trip.days, sharedPlan, askReplan, update]);

  const onAddPlaceOpen = useCallback(() => { setAddTo(focusDay ?? 'wish'); setModal({ kind: 'add', picked: null }); }, [focusDay]);
  const onFood = useCallback((place: Place, meal: 'lunch' | 'dinner', at: number, date?: ISODate) => setModal({ kind: 'food', place, meal, at, date }), []);
  /** one Directions handler per day, kept between renders so tapping a day chip redraws only the days that change */
  // the handlers read the latest trip from a ref, so they stay the same functions between edits
  const viewTripRef = useRef(viewTrip);
  viewTripRef.current = viewTrip;
  const dayDates = sims.map((x) => x.date).join(',');
  const simsRef = useRef(sims);
  simsRef.current = sims;
  /** "Add a stop" on a day: the same sheet, already set to that day */
  const onAddTo = useCallback((d: ISODate) => { setAddTo(d); setModal({ kind: 'add', picked: null }); }, []);
  const dayDir = useMemo(() => Object.fromEntries(dayDates.split(',').map((date) => [date, (to: LatLng & { name: string; id?: string }, from?: LatLng & { name: string }) => {
    // the first stop starts from the hotel you woke up in that day; the ride back comes with its start (the last stop)
    const base = dayEndpoints(viewTripRef.current, date).start ?? undefined;
    const now = date === todayRef.current ? { live: true as const } : {};
    if (from) { setModal({ kind: 'dir', to, base, prev: from, day: true, back: true, ...now }); return; }
    // directions to a stop start from the stop before it that day, which is where you will be
    const rows = simsRef.current.find((x) => x.date === date)?.rows ?? [];
    const j = to.id ? rows.findIndex((r) => r.place.id === to.id) : -1;
    const prev = j > 0 ? rows[j - 1].place : undefined;
    // to the hotel you start from: a way from its own door to its door helps nobody, so start from where you are
    if (!prev && base && Math.abs(base.lat - to.lat) < 1e-4 && Math.abs(base.lng - to.lng) < 1e-4) { setModal({ kind: 'dir', to, day: true, live: true }); return; }
    setModal({ kind: 'dir', to, base, prev: prev ? { lat: prev.lat, lng: prev.lng, name: prev.name } : undefined, day: true, ...now });
  }])), [dayDates]);
  /** what each day shows, as text: a day redraws only when its own text changes, not on every edit to the trip */
  // names by member id, the same object until someone joins, leaves or renames, so days don't redraw on every sync
  const namesKey = JSON.stringify((group?.state.members ?? []).map((m) => [m.id, m.name]));
  const memberNames = useMemo(() => Object.fromEntries(JSON.parse(namesKey) as [string, string][]), [namesKey]);
  const dayKeys = useMemo(() => dayRenderKeys(viewTrip, sims), [viewTrip, sims]);
  /** a tap on a stop: its pin lights up, the day filter switches to its day and the map comes to it (a raised list
   *  drops back so the map shows); a second tap on the same stop turns the light off and keeps the day */
  const spotTimer = useRef<number>(0);
  const hotRef = useRef(hotPlace);
  hotRef.current = hotPlace;
  const daysRef = useRef(viewTrip.days);
  daysRef.current = viewTrip.days;
  const onSpot = useCallback((id: string) => {
    const on = hotRef.current !== id;
    setHotPlace(on ? id : null);
    window.clearTimeout(spotTimer.current);
    setArrived(null);
    if (!on) return;
    // a stop on the wishlist has no day: the filter stays as it is
    const day = Object.keys(daysRef.current).find((d) => daysRef.current[d].includes(id));
    window.requestAnimationFrame(() => {
      setTall(false);
      // in the same frame as the spotlight, so the map goes to the stop rather than fitting the whole day first
      if (day) setFocusDay(day);
      setArrived(id);
      spotTimer.current = window.setTimeout(() => setArrived((cur) => (cur === id ? null : cur)), 800);
    });
  }, [setTall]);
  /** the day chips over the map: keep the chosen day in view in the sideways row */
  const pillsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const row = pillsRef.current, on = row?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!row || !on) return;
    const l = on.getBoundingClientRect().left - row.getBoundingClientRect().left + row.scrollLeft, r = l + on.offsetWidth;
    if (l < row.scrollLeft) row.scrollTo({ left: l - 8, behavior: 'smooth' });
    else if (r > row.scrollLeft + row.clientWidth) row.scrollTo({ left: r - row.clientWidth + 8, behavior: 'smooth' });
  }, [focusDay]);
  const onDirWish = useCallback((to: LatLng & { name: string }) => setModal({ kind: 'dir', to }), []);

  // a sheet that could not load (no signal, or a new version replaced its file): close it, say why, keep the trip on
  // screen, and let the next tap try the download again
  const sheetBoundary = useRef<SheetBoundary>(null);
  const onSheetFail = useCallback((e: Error) => {
    LAZY_PARTS.forEach((c) => c.retry());
    setModal(null); setShownModal(null);
    flash(loadFailText(e, typeof navigator !== 'undefined' && !navigator.onLine));
    window.setTimeout(() => sheetBoundary.current?.reset(), 0);
  }, [flash]);

  // one value per group change: a new object on every render redrew every stop's menu and votes on each tab switch
  const groupCtx = useMemo(() => (!previewingJoin && group && FEATURES.group
    ? { group, openTalk: (placeId: string) => setModal({ kind: 'talk', placeId }), talk: FEATURES.talk } : null), [previewingJoin, group]);

  return (
    <GroupContext.Provider value={groupCtx}>
      <div className="app">
        <a className="skip" href="#panel-plan" onClick={(e) => { e.preventDefault(); setTab('plan'); window.requestAnimationFrame(() => document.getElementById('panel-plan')?.focus({ preventScroll: true })); }}>Skip to the plan</a>
        {/* the sheet's place (tall, low, dragging, map-only) is set on these by useSheetDrag, never by a redraw */}
        <main ref={sideRef} className="side" data-map={focusDay ? 'day' : 'all'}>
          <button
            className="handle"
            onPointerDown={onHandleDown}
            onPointerMove={onHandleMove}
            onPointerUp={onHandleEnd}
            onPointerCancel={onHandleEnd}
            onClick={onHandleClick}
            aria-label="Show more list"
          />
          <div className="head-fold">
          <div className="head">
            <div className="title-row">
              <div style={{ flex: 1, minWidth: 0 }}>
                <h1>{displayTrip.name}</h1>
                <div className="title-meta">
                  {viewTrip.travellers} traveller{viewTrip.travellers > 1 ? 's' : ''}{group && groupMembers.length < viewTrip.travellers ? ` (${groupMembers.length} in the app)` : ''}, {days.length} day{days.length === 1 ? '' : 's'}
                  {hotelBookings.length === 1 ? `, ${hotelBookings[0].title}` : hotelBookings.length > 1 ? `, ${hotelBookings.length} hotels` : ''}
                  <button type="button" className="mobile-meta-toggle" aria-expanded={datesOpenMobile} onClick={() => setDatesOpenMobile(!datesOpenMobile)}>
                    {datesOpenMobile ? 'Hide dates' : `${fmtDay(displayTrip.start)} – ${fmtDay(displayTrip.end)}`}
                  </button>
                </div>
              </div>
              {FEATURES.group && (
                <button className={`group-btn ${group ? 'on' : ''}`} onClick={() => setModal({ kind: 'group' })} aria-label={group ? `Group trip with ${groupMembers.length} ${groupMembers.length === 1 ? 'person' : 'people'}` : 'Share this trip: plan with friends'}>
                  {group ? (
                    <span className="stack">
                      {/* you are always in the stack, so someone who just joined sees themself; the rest past four is a count */}
                      {[...groupMembers.filter((m) => m.id === group.me.id), ...groupMembers.filter((m) => m.id !== group.me.id)].slice(0, 4).map((m) => <Avatar key={m.id} m={m} size={24} me={m.id === group.me.id} />)}
                      {groupMembers.length > 4 && <small className="stack-more">+{groupMembers.length - 4}</small>}
                    </span>
                  ) : <><IUsers /><span>Share</span></>}
                  {group && !group.online && <span className="offline-dot" aria-hidden />}
                </button>
              )}
              <button className="icon-btn" onClick={() => setModal({ kind: 'settings' })} aria-label="Settings"><IGear /></button>
            </div>
            <div className={`dates desktop-only-dates ${datesOpenMobile ? 'open' : ''}`}>
              <TripDates trip={displayTrip} onApply={changeDates} />
              <SegmentedControl
                className="mobile-pace-dup"
                style={{ gridColumn: '1 / -1', marginTop: 2 }}
                label="Trip pace on mobile"
                layout="fill"
                value={String(displayTrip.weight)}
                onChange={(v) => onWeight(Number(v) as Trip['weight'])}
              >
                <SegmentedControlItem value="0" label="Fastest" />
                <SegmentedControlItem value="1" label="Balanced" />
                <SegmentedControlItem value="2" label="Cheapest" />
              </SegmentedControl>
            </div>
            {groupApi.removedFrom && (
              <div className="banner" role="status">
                <span>An admin removed you from {groupApi.removedFrom.name}. Your own trip is back on this device.{groupApi.removedFrom.money.length ? ` Still to settle: ${groupApi.removedFrom.money.join('; ')}.` : ''} If the group wants you back, open the trip's link again and join as someone new.</span>
                <button className="xbtn" onClick={groupApi.clearRemoved} aria-label="Close"><IX /></button>
              </div>
            )}
            {servedByTripServer() && onHostComputer() && !group && !previewingJoin && !trip.places.length && !groupApi.removedFrom && (
              <div className="banner start-card" role="note">
                <span>
                  <b>Start your trip</b> — name it, pick dates above, and add places.
                  <span className="input-box" style={{ background: 'var(--paper)' }}>
                    <input aria-label="Trip name" placeholder="Japan 2027" defaultValue={trip.name === 'My trip' ? '' : trip.name} maxLength={40}
                      onBlur={(e) => { const n = e.target.value.trim(); if (n && n !== trip.name) update((t) => ({ ...t, name: n })); }}
                      onKeyDown={(e) => { if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur(); }} />
                    <button type="button" className="in-btn" onClick={onAddPlaceOpen}>Add places</button>
                  </span>
                  {savedTrips.length > 0 && <SavedTrips trips={savedTrips} onOpen={openSaved} />}
                </span>
              </div>
            )}
            {!group && sync && syncFailed && !previewingJoin && (
              <div className="banner" role="status">
                <span>{onHostedSite() ? 'Not saved online yet: your changes are on this device only, and are sent when the connection is back.' : 'Not saved to the trip server yet: your changes are on this device only, and are sent when the server is back.'} Keep a backup in Settings to be safe.</span>
              </div>
            )}
            {servedByTripServer() && !onHostComputer() && !group && !previewingJoin && !trip.places.length && !groupApi.removedFrom && (
              <div className="banner" role="note">
                <span>
                  Joining a friend's trip? Open the share link they sent you. If it's your trip, open your device link from Plan with friends on the device you started it on.
                  {' '}Using the app from your home screen? Paste the link here once.
                  <PasteLink />
                </span>
              </div>
            )}
            {!saved && <div className="banner"><span>Browser storage blocked — changes will not survive reload</span></div>}
          </div>
          </div>
          {/* outside the title block that folds away on a scrolled phone: an Undo or a question must stay in sight */}
          <div className="head-banner">
          {group && !group.online && !previewingJoin && (
            <div className="banner" role="status">
              <span>{offlineText(group.pending, typeof navigator !== 'undefined' && !navigator.onLine, onHostedSite())}</span>
            </div>
          )}
              <Expander open={!!banner}>
                {shownBanner && (
                  <div className="banner">
                    <span>
                      {shownBanner.text}
                      {shownBanner.settings && <> <button className="linkbtn" onClick={() => setModal({ kind: 'settings' })}>Settings</button></>}
                      {shownBanner.replan !== undefined && <> <button className="linkbtn" onClick={() => { const w = shownBanner.replan!; planAndSay(w); }}>Re-plan</button></>}
                      {shownBanner.ran && !!shownBanner.ran.unfit && <> <button className="linkbtn" onClick={() => showList('unfit')}>See {shownBanner.ran.unfit === 1 ? 'it' : 'them'}</button></>}
                      {shownBanner.ran && canUndoPlan && <>{shownBanner.ran.unfit ? ' · ' : ' '}<button className="linkbtn" onClick={undoPlan}>Undo</button></>}
                      {shownBanner.see && <> <button className="linkbtn" onClick={() => showList(shownBanner.see!)}>See it</button></>}
                      {shownBanner.undo && <>{shownBanner.replan !== undefined || shownBanner.see ? ' · ' : ' '}<button className="linkbtn" onClick={() => { const u = shownBanner.undo!; update((cur) => applyTripChanges(cur, diffTrips(u.after, u.before))); setBanner(null); }}>Undo</button></>}
                    </span>
                    <button className="xbtn" onClick={() => setBanner(null)} aria-label="Dismiss"><IX /></button>
                  </div>
                )}
              </Expander>
          </div>

          <TabList role="tablist" aria-label="Trip sections" className="trip-tabs" hasDivider value={tab} onChange={(v) => setTab(v as typeof tab)}>
            <Tab value="plan" panelId="panel-plan" label="Plan" />
            <Tab value="flights" panelId="panel-flights" label="Flights" />
            <Tab value="hotels" panelId="panel-hotels" label="Hotels" />
            {/* five tabs fit a phone only with one count: the one to act on, what is still to book */}
            <Tab value="bookings" panelId="panel-bookings" label="Bookings" endContent={toBookCount ? <span className="cnt">{toBookCount}</span> : undefined} />
            {ExpensesPane && <Tab value="money" panelId="panel-money" label="Money" />}
          </TabList>

          {tab === 'flights' ? (
            <div className="pane" role="tabpanel" id="panel-flights" aria-label="Flights"><FlightsPane trip={displayTrip} today={up ? today : undefined}
              members={group ? groupMembers : undefined} meId={group?.me.id}
              onSetWho={group ? (id, who) => update((t) => ({ ...t, bookings: t.bookings.map((b) => { if (b.id !== id) return b; const { who: _w, ...rest } = b; void _w; return who ? { ...rest, who } : rest; }) })) : undefined}
              onAddBookings={(bs) => { onAddBookings(bs); setTab('flights'); }} onRemoveBooking={removeBookingWithUndo} onEditBooking={editBooking} onOpenImport={() => setModal({ kind: 'import' })} /></div>
          ) : tab === 'money' && ExpensesPane ? (
            <div className="pane" role="tabpanel" id="panel-money" aria-label="Money" key={`money-${resets}`}><ExpensesPane travellers={viewTrip.travellers} today={today} /></div>
          ) : tab === 'bookings' ? (
            <ReservationsPane trip={displayTrip} resets={resets} today={up ? today : undefined} onShowDay={showDay}
              onSet={(id, r) => { if (r) update((t) => setReservation(t, id, r)); else dropReservation(id); }} />
          ) : tab === 'hotels' || (tab === 'money' && !ExpensesPane) ? (
            <HotelsPane
              trip={displayTrip}
              tonight={tonight?.id}
              onTaxi={(id) => setModal({ kind: 'taxi', id })}
              googleKey={mapsKey}
              sync={sync}
              groupActive={!!group}
              groupInboundEmail={groupApi.inboundEmail}
              addingHotel={addingHotel}
              setAddingHotel={setAddingHotel}
              hotelForm={hotelForm}
              setHotelForm={setHotelForm}
              onOpenImport={() => setModal({ kind: 'import' })}
              onOpenSettings={() => setModal({ kind: 'settings' })}
              onAddBookings={onAddBookings}
              onRemoveBooking={removeBookingWithUndo}
              onEditBooking={editBooking}
              onSyncNow={syncNow}
              onFlash={flash}
            />
          ) : null}
          {/* the plan stays built while another tab is open: coming back to it rebuilt every day (~340 ms on this trip),
              and it keeps your place in the list */}
            <div className="pane" role="tabpanel" id="panel-plan" aria-label="Plan" tabIndex={-1} key="plan" hidden={tab !== 'plan'}>
              {/* during the trip the plan is for following, not building: the planning tools fold into one line, so the
                  day ahead is at the top and a stray tap cannot re-plan the trip */}
              {(() => {
                const tools = <>
              <PlanControls
                trip={displayTrip}
                summary={summary}
                onPlan={() => askReplan(displayTrip.weight)}
                onUndo={canUndoPlan ? undoPlan : undefined}
                onWeight={onWeight}
                onAdd={onAddPlaceOpen}
                onCopyItinerary={onCopyItinerary}
              />
              {hotelBookings.length === 0 && (
                <HotelFinderDrawer
                  trip={displayTrip}
                  apiKey={claude}
                  open={hotelFinderOpen}
                  onToggle={() => setHotelFinderOpen(!hotelFinderOpen)}
                  onLinkKey={() => setModal({ kind: 'settings' })}
                  onAddBookedHotel={(s) => {
                    // the area is a suggestion, not a hotel: ask for the hotel's own name, and keep the area's position until one is picked
                    setHotelForm({ name: '', hint: s.hotelIdea, lat: String(s.lat), lng: String(s.lng), checkIn: s.checkIn, checkOut: s.checkOut });
                    setAddingHotel(true);
                    setTab('hotels');
                  }}
                />
              )}
                </>;
                return up ? (
                  <div className="plan-tools">
                    <span className="plan-tools-row">
                      <button type="button" className="plan-tools-btn" aria-expanded={toolsOpen} onClick={() => setToolsOpen((o) => !o)}>
                        Plan tools<small> · add a place, auto-plan, pace{hotelBookings.length === 0 ? ', hotels' : ''}</small>
                      </button>
                      <ShareMenu trip={displayTrip} onCopyItinerary={onCopyItinerary} />
                    </span>
                    <Expander open={toolsOpen}>{tools}</Expander>
                  </div>
                ) : tools;
              })()}
              {!up && !previewingJoin && opening.length > 0 && (
                <div className="notes opening" role="note">
                  <p><b>Time to book: {cleanName(opening[0].place.name)}{opening[0].date ? ` for ${fmtDay(opening[0].date)}` : ''}.</b> {openText(opening[0].opening, Date.now())}.{opening.length > 1 ? ` ${opening.length - 1} more to book now or in the next few days.` : ''} <button type="button" className="linkbtn" onClick={() => setTab('bookings')}>See bookings</button></p>
                </div>
              )}
              {card && <NextBar key={today} text={card.text.bar} onShow={() => showDay(today)} onDir={card.to ? () => goNow(card.to!) : card.home ? () => goNow(card.home!) : undefined} />}
              {/* a plan that no longer works (a new flight, a hotel, a moved stop): say which days, and offer the fix until
                  someone takes it, instead of a banner that can be missed */}
              {/* the other days lose their colour while one is in focus, and stay easy to read (faded text fell to 2:1). In CSS,
                  so picking a day does not redraw all of them */}
              {focusDay && <style>{`.day[data-day]:not([data-day="${focusDay}"]) { --day-shown: var(--mute); }`}</style>}
              {sims.map((s, i) => (<Fragment key={s.date}>
                {/* the card sits at the top of today, so opening the app shows it and the stops still ahead on one screen */}
                {upShown && card && s.date === today && <NextUp up={upShown} text={card.text} to={card.to} onDir={goNow} onShowDay={showDay}
                  deadline={card.calm ? null : deadline} counted={card.counted} late={previewingJoin ? null : late} onPushBack={onPushBack} onLeft={onLeft}
                  pushAsk={pushAsk} onPushAnyway={() => pushAsk && doPush(pushAsk.id, pushAsk.minutes)} onPushSkip={(id) => pushAsk && doPush(pushAsk.id, pushAsk.minutes, id)} onPushCancel={() => setPushAsk(null)}
                  onHere={previewingJoin || !todaySim?.rows.length ? undefined : onHere}
                  hereBusy={hereBusy}
                  hereMsg={here && !(here.id && leftStops.has(here.id)) && (here.at === undefined || nowMin - here.at <= 10) ? here.msg : undefined}
                  onHome={card.home ? () => goNow(card.home!) : undefined}
                  onTaxi={tonight ? () => setModal({ kind: 'taxi', id: tonight.id }) : undefined}
                  onAdd={previewingJoin ? undefined : () => onAddTo(today)}
                  onTomorrow={i + 1 < sims.length ? () => showDay(addDays(today, 1)) : undefined} />}
                <DayBlock
                  sim={s}
                  dayKey={dayKeys[s.date]}
                  index={i}
                  trip={viewTrip}
                  planKey={planKey}
                  names={memberNames}
                  isDaySelected={focusDay === s.date}
                  stayColor={stayColors[s.date]}
                  onToggleDay={onToggleDay}
                  hotPlace={hotPlace}
                  onHot={setHotPlace}
                  onSpot={onSpot}
                  onDrop={onDrop}
                  onDragStartId={onDragStartId}
                  onDragPreview={onDragPreview}
                  onDragFinish={onDragFinish}
                  onMove={handleMove}
                  onDir={dayDir[s.date]}
                  done={s.date === today ? doneToday : 0}
                  onStay={onStay}
                  onFood={onFood}
                  onAdd={previewingJoin ? undefined : onAddTo}
                  onLabel={previewingJoin ? undefined : onLabel}
                  onNote={previewingJoin ? undefined : onNote}
                  onNoteSheet={onNoteSheet}
                  onStart={previewingJoin ? undefined : onStart}
                  onDur={previewingJoin ? undefined : onDur}
                  onSwap={previewingJoin ? undefined : onSwap}
                  onLock={previewingJoin ? undefined : onLock}
                  onReplan={!previewingJoin && banner?.replan === undefined && brokenDays.includes(i + 1) ? onReplanDay : undefined}
                />
              </Fragment>))}
              {outsideBookings.length > 0 && (
                <section className="day" aria-label="Outside your dates">
                  <h3><span className="dot" style={{ background: 'var(--err)' }} /><span>Outside your dates</span><span className="cnt">{outsideBookings.length}</span></h3>
                  <div className="note" style={{ marginBottom: 4 }}>Change the trip dates to include these, or remove them in {[...new Set(outsideBookings.map(({ b }) => (b.kind === 'flight' ? 'Flights' : 'Hotels')))].join(' and ')}</div>
                  {outsideBookings.map(({ b, e }, k) => (
                    <div key={k} className="stop bkg">
                      <div className="t">{e.time}</div>
                      <div>
                        <div className="n"><b>{EVENT_LABEL[e.type]}</b><small>{e.where}</small></div>
                        <div className="tags"><span className="tag warn">{fmtDay(e.date)}</span><span className={`tag ${b.kind === 'flight' ? 'fl' : 'ht'}`}>{b.kind}{b.ref ? ` · ${b.ref}` : ''}</span></div>
                      </div>
                      <div className="acts"><button className="dir" onClick={() => setModal({ kind: 'dir', to: e.pos ? { ...e.pos, name: e.where } : displayTrip.base ? { ...displayTrip.base, name: b.title } : { lat: 35.6812, lng: 139.7671, name: e.where } })} aria-label={`Directions to ${e.where}`}><INav /><span>Directions</span></button></div>
                    </div>
                  ))}
                </section>
              )}
              <Bucket title="Did not fit" note="Left out so every rule holds" ids={displayTrip.unplaced} trip={displayTrip} why={displayTrip.unplacedWhy} onDrop={onDrop('wish')} onMove={handleMove} onDir={onDirWish} tone="warn" />
              <Bucket title="Wishlist" note={displayTrip.wishlist.length ? 'Unassigned stops' : 'No unassigned stops'} ids={displayTrip.wishlist} trip={displayTrip} onDrop={onDrop('wish')} onMove={handleMove} onDir={onDirWish} />
            </div>
        </main>

        <section className="mapwrap" aria-label="Map of the trip. Every stop is in the plan list.">
          <MapErrorBoundary onRetry={MapView.retry}>
            <Suspense fallback={null}>
            <MapView
              pins={pins}
              lines={lines}
              googleKey={mapsKey || undefined}
              fitKey={`${viewTrip.places.length}-${planKey}-${focusDay ?? 'all'}-${allBases.map((b) => b.name).join(',')}`}
              onHover={setHotPlace}
              spotlight={arrived}
              onPick={picking ? (pos) => { const p = picking; setPicking(null); setModal(p.edit ? { kind: 'edit', place: p.edit, picked: pos } : { kind: 'add', picked: pos, draft: p.draft }); } : undefined}
              onPin={picking ? undefined : onPin}
              onDir={pinDirections}
              onBlank={onMapBlank}
            />
            </Suspense>
          </MapErrorBoundary>
          {createPortal(
            <div className="toast" data-open={picking || toastOpen ? 'true' : 'false'} style={picking ? { pointerEvents: 'auto' } : undefined} role="status" aria-live="polite">
              {picking ? (
                <>Tap the map where the place is · <button className="linkbtn" style={{ color: '#fff' }} onClick={() => { const p = picking; setPicking(null); setModal(p.edit ? { kind: 'edit', place: p.edit, picked: null } : { kind: 'add', picked: null, draft: p.draft }); }}>Cancel</button></>
              ) : toastText}
            </div>,
            document.body,
          )}
          {sims.some((s) => s.rows.length > 0) && (
            <div className="map-hud" role="group" aria-label="Filter route by day">
              <div className="hud-pills" ref={pillsRef}
                // a mouse wheel scrolls the row sideways (there is nothing to scroll up and down here)
                onWheel={(e) => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) e.currentTarget.scrollLeft += e.deltaY; }}>
                {!previewingJoin && <button type="button" className="hud-pill hud-find" onClick={() => setModal({ kind: 'find' })} aria-label="Find in this trip" title="Find in this trip"><ISearch /></button>}
                <button type="button" className="hud-pill" aria-pressed={focusDay === null} onClick={() => setFocusDay(null)}>All days</button>
                {/* during the trip, one tap to today: on a 25-day trip, Day 18 is far along the row */}
                {(() => { const ti = sims.findIndex((s) => s.date === today && s.rows.length); return ti < 0 ? null : (
                  <button type="button" className="hud-pill today" aria-pressed={focusDay === today} onClick={() => { if (focusDay !== today) showDay(today); onToggleDay(today); }}>
                    <i style={{ background: focusDay ? dayColor(ti) : stayColors[today] }} />Today</button>
                ); })()}
                {/* during the trip: tomorrow next, then the days ahead by date, and the days behind you last */}
                {sims.map((s, i) => ({ s, i })).sort((a, b) => (up ? +(a.s.date < today) - +(b.s.date < today) : 0)).map(({ s, i }) => (s.rows.length && s.date !== today ? (
                  <button key={s.date} type="button" className="hud-pill" aria-pressed={focusDay === s.date} onClick={() => { if (focusDay !== s.date) showDay(s.date); onToggleDay(s.date); }}>
                    <i style={{ background: focusDay ? dayColor(i) : stayColors[s.date] }} />{up && s.date === addDays(today, 1) ? 'Tomorrow' : chipDay(s.date)}
                  </button>
                ) : null))}
              </div>
            </div>
          )}
          {sims.some((s) => s.rows.length > 0) && !picking && <MapKey cities={focusDay ? [] : cities} flights={lines.some((l) => l.flight && !l.dimmed)} />}
        </section>

        <SheetBoundary ref={sheetBoundary} onFail={onSheetFail}>
        <Suspense fallback={shownModal ? <SheetLoading /> : null}>
          {shownModal?.kind === 'import' && <ImportSheet open={modal?.kind === 'import'} onClose={(unsaved) => { setModal(null); if (unsaved) flash('Not added yet. Your email is kept in Paste confirmation.'); }} onAdd={onAddBookings} aiReader={reader} samples={!trip.bookings.length && !trip.places.length} viaGroup={!apiKey} googleKey={mapsKey || undefined} />}
          {shownModal?.kind === 'find' && <FindSheet open={modal?.kind === 'find'} trip={viewTrip} sims={sims} today={up ? today : undefined} onStop={goToStop}
            onDay={(d) => { setModal(null); showList(d); }} onAdd={onAddPlaceOpen} onClose={() => setModal(null)} />}
          {shownModal?.kind === 'add' && (
            <AddPlaceSheet
              key={`add-${shownModal.picked?.lat ?? 'n'}-${shownModal.picked?.lng ?? 'n'}`}
              open={modal?.kind === 'add'}
              have={new Set(trip.places.map((p) => p.id))}
              draft={shownModal.draft}
              picked={shownModal.picked}
              googleKey={mapsKey || undefined}
              trip={trip}
              apiKey={claude || undefined}
              onClose={(unsaved) => { setModal(null); if (unsaved) flash('Not added yet. It is kept in Add place.'); }}
              onPickMode={(draft) => { setModal(null); setPicking({ draft }); setTall(false); }}
              to={addTo}
              onTo={setAddTo}
              onSee={(d) => { setModal(null); showList(d); }}
              onAdd={(p, to) => {
                const before = trip, after = placed(before, p, to);
                update((t) => placed(t, p, to));
                setModal(null);
                setBanner({ text: `Added ${p.name} to ${to === 'wish' ? 'the wishlist' : `Day ${tripDays(trip.start, trip.end).indexOf(to) + 1}`}${to === 'wish' || stillFits(before, after, to) ? '' : ', but it does not fit that day as planned'}.`, see: to, undo: { before, after } });
              }}
              onAddIdea={(p, to) => { update((t) => placed(t, p, to)); return to === 'wish' || stillFits(trip, placed(trip, p, to), to); }}
              onAddMany={(places, to) => {
                const all = (t: Trip) => places.reduce((x, p) => placed(x, p, to), t);
                const before = trip, after = all(before);
                update(all);
                setModal(null);
                setBanner({ text: `Added ${places.length === 1 ? places[0].name : `${places.length} places`} to ${to === 'wish' ? 'the wishlist' : `Day ${tripDays(trip.start, trip.end).indexOf(to) + 1}`}${to === 'wish' || stillFits(before, after, to) ? '' : ', but not everything fits that day as planned'}.`, see: to, undo: { before, after } });
              }}
              onTrip={update}
            />
          )}
          {shownModal?.kind === 'edit' && (
            <AddPlaceSheet
              key={`edit-${shownModal.place.id}-${shownModal.picked?.lat ?? 'n'}`}
              open={modal?.kind === 'edit'}
              have={new Set(trip.places.map((p) => p.id))}
              editing={shownModal.place}
              picked={shownModal.picked}
              googleKey={mapsKey || undefined}
              trip={trip}
              apiKey={claude || undefined}
              onClose={(unsaved) => { setModal(null); if (unsaved) flash('Not saved yet. Your changes are kept in Edit.'); }}
              onPickMode={(draft) => { setModal(null); setPicking({ edit: { ...shownModal.place, ...draft } }); setTall(false); }}
              onAdd={(p) => { update((t) => updatePlace(t, p)); setModal(null); flash(`${p.name} updated`); }}
            />
          )}
          {shownModal?.kind === 'dir' && <DirectionsSheet open={modal?.kind === 'dir'} to={shownModal.to} base={shownModal.day ? shownModal.base : shownModal.base ?? (today >= viewTrip.start && today <= viewTrip.end ? dayEndpoints(viewTrip, today).start ?? undefined : undefined)} prev={shownModal.prev} isBack={shownModal.back} live={shownModal.live || (!shownModal.day && today >= viewTrip.start && today <= viewTrip.end)} onClose={() => setModal(null)} />}
          {shownModal?.kind === 'food' && FoodSheet && <FoodSheet open={modal?.kind === 'food'} place={shownModal.place} meal={shownModal.meal} at={shownModal.at} date={shownModal.date} onClose={() => setModal(null)} />}
          {shownModal?.kind === 'group' && (
            <GroupSheet
              open={modal?.kind === 'group'}
              onClose={() => setModal(null)}
              group={group}
              me={groupApi.me}
              appUrl={window.location.href.split('?')[0]}
              defaultServer={defaultServer}
              onStart={async (server, p) => { await groupApi.start(server, p); flash('Group trip started. Share the link with your friends.'); }}
              onRename={(p) => { groupApi.renameMe(p); flash('Profile saved'); }}
              onRestore={(old, when) => {
                const before = trip, after = applyTripChanges(before, diffTrips(before, old));
                update(() => after);
                setPlanKey((k) => k + 1);
                setModal(null);
                setBanner({ text: `The trip is back to how it was on ${when}, for everyone.`, undo: { before, after } });
              }}
              onApplyDates={(start, end) => { setModal(null); changeDates(moveDates(trip, start, end)); }}
            />
          )}
          {shownModal?.kind === 'join' && (
            <JoinSheet
              open={modal?.kind === 'join'}
              preview={joinPreview}
              me={groupApi.me}
              error={joinError}
              onRetry={() => lookAtLink(shownModal.session)}
              asMember={(shownModal.session as Session & { memberId?: string }).memberId}
              onJoin={async (p) => { await groupApi.join(shownModal.session, { ...p }); window.history.replaceState(null, '', window.location.pathname); flash(`You joined ${joinPreview?.trip.name ?? 'the trip'}`); }}
              onClose={() => { setModal(null); window.history.replaceState(null, '', window.location.pathname); }}
            />
          )}
          {shownModal?.kind === 'taxi' && (() => {
            const b = viewTrip.bookings.find((x) => x.id === shownModal.id);
            return b ? <TaxiSheet key={b.id} open={modal?.kind === 'taxi'} b={b} onDir={(to) => goNow(to)} onClose={() => setModal(null)}
              onSave={(ja) => { const { addressJa: _a, ...rest } = b; void _a; editBooking(ja ? { ...rest, addressJa: ja } : rest); }} /> : null;
          })()}
          {shownModal?.kind === 'note' && (() => {
            const i = sims.findIndex((x) => x.date === shownModal.date);
            const label = viewTrip.dayLabels?.[shownModal.date];
            return <NoteSheet open={modal?.kind === 'note'} title={`Note for Day ${i + 1}${label ? ` · ${label}` : ''}`} note={viewTrip.dayNotes?.[shownModal.date] ?? ''}
              onSave={(v) => { if (v.trim() !== (viewTrip.dayNotes?.[shownModal.date] ?? '')) onNote(shownModal.date, v); setModal(null); }} />;
          })()}
          {shownModal?.kind === 'length' && (() => {
            const p = viewTrip.places.find((x) => x.id === shownModal.placeId);
            return p ? <LengthSheet open={modal?.kind === 'length'} place={p} onPick={(m) => { onDur(p.id, m); setModal(null); }} onClose={() => setModal(null)} /> : null;
          })()}
          {shownModal?.kind === 'talk' && group && FEATURES.talk && (() => {
            const p = trip.places.find((x) => x.id === shownModal.placeId);
            return p ? <TalkSheet key={p.id} open={modal?.kind === 'talk'} place={p} group={group} onClose={(unsaved) => { setModal(null); if (unsaved) flash('Not sent yet. Your comment is kept here.'); }} /> : null;
          })()}
          {shownModal?.kind === 'settings' && (
            <SettingsSheet
              open={modal?.kind === 'settings'}
              trip={trip}
              onTrip={update}
              onKey={setApiKey}
              onGoogleKey={setGoogleKey}
              sync={sync}
              groupServer={group ? group.session.serverUrl : undefined}
              people={group ? groupMembers.length : 0}
              onSync={setSync}
              onSyncNow={syncNow}
              onReset={(kind) => { if (group && !group.leave()) return; reset(kind === 'empty' ? emptyTrip() : seedTrip()); resetFeatures(); clearDrafts(); saveSync(null); saveBase(null); setSync(null); setResets((n) => n + 1); setBanner(null); }}
              onClose={() => setModal(null)}
            />
          )}
        </Suspense>
        </SheetBoundary>
      </div>
    </GroupContext.Provider>
  );
}

/** On the trip server's own computer: the trips it keeps, to open here. A shared trip opens as one of its people. */
function SavedTrips({ trips, onOpen }: { trips: HostTrip[]; onOpen: (t: HostTrip, memberId?: string) => void }) {
  return (
    <span className="saved-trips">
      <b>Or open a trip saved on this computer</b>
      {trips.map((t) => (
        <span key={t.code} className="saved-trip">
          <span><b>{t.name}</b><small>{hostTripLine(t)}</small></span>
          <span className="saved-acts">
            {t.kind === 'solo'
              ? <button type="button" className="linkbtn" onClick={() => onOpen(t)}>Open</button>
              : t.members.slice(0, 1).map((m) => <button key={m.id} type="button" className="linkbtn" onClick={() => onOpen(t, m.id)}>Open as {m.name}</button>)}
            {t.kind !== 'solo' && t.members.length > 1 && (
              // anyone at this computer could otherwise speak for a friend with one tap: the other people sit behind a confirm
              <select className="linkbtn" aria-label={`Open ${t.name} as someone else`} value="" onChange={(e) => {
                const m = t.members.find((x) => x.id === e.target.value);
                if (m && window.confirm(`Open ${t.name} as ${m.name}? Your comments and changes will show as ${m.name}'s.`)) onOpen(t, m.id);
              }}>
                <option value="">Someone else…</option>
                {t.members.slice(1).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            )}
          </span>
        </span>
      ))}
    </span>
  );
}
