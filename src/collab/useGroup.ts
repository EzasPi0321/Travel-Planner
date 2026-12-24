// The group trip in the browser: the server's state plus this device's changes that are not confirmed yet.
// Every existing edit in the app goes through `update(fn)`; in a group it becomes small changes (see diffTrips).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Trip } from '../types';
import { groupClaude } from '../import/claudeClient';
import { moneyLines } from './groupMoney';
import { applyAll, diffTrips, envelope, memberColor, MEMBER_COLORS, type Change, type Envelope, type SharedState } from './changes';
import { reconcile } from './rollback';

const PROFILE_KEY = 'travel-planner.profile.v1';
const SESSION_KEY = 'travel-planner.group.v1';
const PENDING_KEY = 'travel-planner.group-pending.v1';
const SOLO_BACKUP_KEY = 'travel-planner.trip.solo-backup.v1';
/** the last group state this device saw, so the app opens in the group with no signal and queues what you do */
const STATE_KEY = 'travel-planner.group-state.v1';
/** The cached group for this session, or null when it belongs to another trip. */
export function cachedState(session: Session | null, cache: { code: string; state: SharedState } | null): SharedState | null {
  return session && cache && cache.code === session.code ? cache.state : null;
}
/** the trip an admin removed this person from: shown until they close the message, so a reload never loses it */
const REMOVED_KEY = 'travel-planner.group-removed.v1';
/** member secrets by trip code, kept after leaving so rejoining the same trip is still you */
const TOKENS_KEY = 'travel-planner.group-tokens.v1';
const tokenFor = (code: string) => read<Record<string, string>>(TOKENS_KEY)?.[code];
const keepToken = (code: string, token: string) => write(TOKENS_KEY, { ...(read<Record<string, string>>(TOKENS_KEY) ?? {}), [code]: token });
export const POLL_MS = 3000;

export interface Profile { id: string; name: string; color: string }
/** token: this device's secret for its member in that trip; the server refuses changes sent as you without it */
export interface Session { serverUrl: string; code: string; token?: string }

const read = <T,>(k: string): T | null => { try { const r = localStorage.getItem(k); return r ? (JSON.parse(r) as T) : null; } catch { return null; } };
const write = (k: string, v: unknown) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage blocked */ } };

export function loadProfile(): Profile | null { const p = read<Profile>(PROFILE_KEY); return p?.id && p.name ? p : null; }
export function newProfile(name: string, color: string): Profile {
  const id = `member-${Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('')}`;
  return { id, name: name.trim().slice(0, 40), color };
}
export const saveProfile = (p: Profile) => write(PROFILE_KEY, p);
export const pickColor = (taken: string[]) => MEMBER_COLORS.find((c) => !taken.some((t) => memberColor(t) === c)) ?? MEMBER_COLORS[0];

export const norm = (u: string) => u.trim().replace(/\/+$/, '');
/** The link a friend opens. Leaves out the server when the app and the server share an address. */
export function shareLink(appUrl: string, s: Session): string {
  const u = new URL(appUrl);
  const q = new URLSearchParams({ join: s.code });
  if (norm(s.serverUrl) !== norm(u.origin)) q.set('server', norm(s.serverUrl));
  return `${u.origin}${u.pathname}?${q.toString()}`;
}
/** A link that opens the same trip as the same person on another device. The secret goes after #,
 *  so browsers never send it to any server; the app removes it from the address bar once read. */
export function deviceLink(appUrl: string, s: Session, memberId: string, token: string, lanUrl = ''): string {
  return `${reachableLink(appUrl, s, lanUrl)}#me=${encodeURIComponent(memberId)}~${encodeURIComponent(token)}`;
}
/** Read ?join=CODE&server=URL (and #me=ID~SECRET from a device link) from the address bar. */
export function readJoinLink(href: string): (Session & { memberId?: string }) | null {
  const u = new URL(href);
  const code = u.searchParams.get('join');
  if (!code || !/^[a-z0-9]{4,24}$/i.test(code)) return null;
  const s: Session & { memberId?: string } = { code: code.toLowerCase(), serverUrl: norm(u.searchParams.get('server') ?? u.origin) };
  const me = /^#me=([^~]+)~(.+)$/.exec(u.hash);
  if (me) { s.memberId = decodeURIComponent(me[1]); s.token = decodeURIComponent(me[2]); }
  return s;
}

/** Name what the server refused, in the user's words. */
export function refusedText(lost: Envelope[]): string {
  const name = (e: Envelope): string => {
    const c = e.change;
    if (c.kind === 'addPlace' || c.kind === 'updatePlace') return c.place.name;
    if (c.kind === 'addExpense') return c.expense.what;
    if (c.kind === 'addTodo') return c.todo.text;
    if (c.kind === 'comment') return 'your comment';
    return 'a change';
  };
  const cut = (t: string) => (t.length > 40 ? `${t.slice(0, 38)}…` : t);
  const first = cut(name(lost[0]));
  return `${lost.length > 1 ? `${first} and ${lost.length - 1} more` : first} could not be saved to the group. A name may be too long. Shorten it and add it again.`;
}

/**
 * What to say when a friend's change overtook this one, so it no longer fits the trip ('' when there is nothing to say:
 * removing something a friend removed too is already done). `was` is the trip as this phone last had it, for the names.
 */
export function overtakenText(lost: Envelope[], was: SharedState | null, now: SharedState): string {
  const place = (id: string) => was?.trip.places.find((p) => p.id === id)?.name ?? 'a stop';
  const gone = (id: string) => !now.trip.places.some((p) => p.id === id);
  const lines: string[] = [];
  for (const { change: c } of lost) {
    let what = '';
    if (c.kind === 'updatePlace' || c.kind === 'patchPlace' || c.kind === 'move' || c.kind === 'vote' || c.kind === 'comment') {
      const id = c.kind === 'updatePlace' ? c.place.id : c.kind === 'vote' ? c.placeId : c.kind === 'comment' ? c.comment.placeId : c.id;
      if (gone(id)) what = c.kind === 'updatePlace' ? c.place.name : place(id);
      else if (c.kind === 'move') { lines.push(`${place(id)} was not moved: the trip no longer covers that day.`); continue; } else continue;
    } else if (c.kind === 'updateBooking') what = c.booking.title;
    else if (c.kind === 'bookingWho') what = was?.trip.bookings.find((b) => b.id === c.id)?.title ?? 'a booking';
    else if (c.kind === 'updateExpense') what = c.expense.what;
    else if (c.kind === 'setTodo') what = was?.todos?.find((t) => t.id === c.id)?.text ?? 'a to-do';
    else if (c.kind === 'setAdmin' || c.kind === 'removeMember') { lines.push('That change to the group was not made: it needs an admin, and the group keeps at least one.'); continue; } else continue;
    const cut = what.length > 40 ? `${what.slice(0, 38)}…` : what;
    lines.push(`Your change to ${cut} was not saved: someone in the group removed it.`);
  }
  const unique = [...new Set(lines)];
  return unique.length > 1 ? `${unique[0]} ${unique.length - 1} more ${unique.length === 2 ? 'change was' : 'changes were'} not saved either.` : unique[0] ?? '';
}

/** The oldest waiting changes that fit in one request: the server reads 200 at a time and takes up to 1 MB. */
export function nextBatch(pending: Envelope[], most = 150, chars = 400_000): Envelope[] {
  let size = 0, n = 0;
  while (n < pending.length && n < most && (n === 0 || size + JSON.stringify(pending[n]).length <= chars)) size += JSON.stringify(pending[n++]).length;
  return pending.slice(0, n);
}

/** One restore point of a group trip: the trip as it was just before a change at `at`. */
export interface RestorePoint { version: number; at: string; start: string; end: string; planned: number; places: number; bookings: number }

/** How long one request to the trip server may take. A weak signal (a ferry, a train between stations) can leave a
 *  request hanging for minutes; until it fails, nothing else is sent and the app still says it is online. */
export const CALL_TIMEOUT_MS = 15_000;
async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const timeout = typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? AbortSignal.timeout(CALL_TIMEOUT_MS) : undefined;
  const r = await fetch(url, { cache: 'no-store', signal: timeout, ...init, headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) } });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((body as { error?: string }).error ?? `Server error ${r.status}`);
  return body as T;
}
/** True for an address only this computer can open. */
export const isLoopback = (url: string) => { try { return /^(localhost|127\.|\[::1\]$)/i.test(new URL(url).hostname); } catch { return false; } };
/** The trip server's Wi-Fi address, when it has one (started with `npm run friends`). */
/** The best address for share links: the server's public https address when it has one (npm run anywhere), else its
 *  Wi-Fi address (npm run friends), else ''. */
export async function serverLanUrl(serverUrl: string): Promise<string> {
  try {
    const r = await fetch(`${norm(serverUrl)}/api/health`, { signal: AbortSignal.timeout(2500) });
    const b = (await r.json()) as { lanUrls?: string[]; publicUrl?: string | null };
    if (b.publicUrl) return norm(b.publicUrl);
    return b.lanUrls?.[0] ? norm(b.lanUrls[0]) : '';
  } catch { return ''; }
}
/** The link to hand out. Made on this computer's own address (the desktop window, a dev server), it would point a
 *  phone at itself, so it points at the trip server's Wi-Fi address instead: that server serves the app too. */
export function reachableLink(appUrl: string, s: Session, lanUrl: string): string {
  // a public https address reaches friends anywhere, so links always use it, wherever the app was opened
  if (/^https:\/\//i.test(lanUrl)) return shareLink(`${lanUrl}/`, { ...s, serverUrl: lanUrl });
  if (!lanUrl || !isLoopback(appUrl)) return shareLink(appUrl, s);
  return shareLink(`${lanUrl}/`, { ...s, serverUrl: isLoopback(s.serverUrl) ? lanUrl : s.serverUrl });
}

export async function serverAlive(serverUrl: string): Promise<boolean> {
  try { const r = await fetch(`${norm(serverUrl)}/api/health`, { signal: AbortSignal.timeout(2500) }); return r.ok; } catch { return false; }
}
export async function peekGroup(s: Session): Promise<SharedState> {
  // a device link carries its secret: with it, a link whose code an admin has since replaced still opens
  return (await call<{ state: SharedState }>(`${norm(s.serverUrl)}/api/shared/${s.code}`, s.token ? { headers: { 'x-member-token': s.token } } : undefined)).state;
}

export interface Group {
  session: Session;
  me: Profile;
  state: SharedState;
  pending: number;
  online: boolean;
  /** send a change that is not a trip edit: a vote, a comment, a cost */
  act: (c: Change) => void;
  leave: () => boolean;
  /** admins: move the trip to a new link, so the old one stops working for anyone not in the trip */
  newLink: () => Promise<void>;
  /** admins: the earlier versions the server keeps, newest first */
  history: () => Promise<RestorePoint[]>;
  /** admins: one of those versions in full */
  versionTrip: (version: number) => Promise<Trip>;
}

interface Local { trip: Trip; update: (f: (t: Trip) => Trip) => void }

export function useGroup(local: Local) {
  const [session, setSession] = useState<Session | null>(() => read<Session>(SESSION_KEY));
  const [me, setMe] = useState<Profile | null>(loadProfile);
  const [state, setState] = useState<SharedState | null>(() => cachedState(read<Session>(SESSION_KEY), read<{ code: string; state: SharedState }>(STATE_KEY)));
  const [pending, setPending] = useState<Envelope[]>(() => read<Envelope[]>(PENDING_KEY) ?? []);
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine !== false);
  /** the server has answered since this page opened: until then the group shown may be the saved copy */
  const [confirmed, setConfirmed] = useState(false);
  /** the group trip's own forwarding address: forwarded bookings land in the group */
  const [inboundEmail, setInboundEmail] = useState('');
  const [error, setError] = useState('');
  /** the trip an admin removed this person from, and what they still owe or are owed there */
  const [removedFrom, setRemovedFrom] = useState<{ name: string; money: string[] } | null>(() => {
    const r = read<string | { name: string; money: string[] }>(REMOVED_KEY);
    return typeof r === 'string' ? { name: r, money: [] } : r;
  });
  const clearRemoved = () => { write(REMOVED_KEY, null); setRemovedFrom(null); };
  /** the host's keys this trip's server shares with members (see server/app.ts /config) */
  const [hostKeys, setHostKeys] = useState<{ claude: boolean; googleKey: string }>({ claude: false, googleKey: '' });
  /** what the server just refused to save, in words, so the app can say so instead of letting it vanish */
  const [refused, setRefused] = useState<{ n: number; text: string } | null>(null);
  const sending = useRef(false);
  /** a pull on its way: the timer does not start another on top of it (on a slow line they piled up every 3 s) */
  const pulling = useRef(false);
  const latest = useRef({ state, pending });
  latest.current = { state, pending };
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const meRef = useRef(me);
  meRef.current = me;
  const errorRef = useRef(error);
  errorRef.current = error;

  useEffect(() => { write(PENDING_KEY, pending.length ? pending : null); }, [pending]);
  // keep the last state the server sent, for opening with no signal
  useEffect(() => { if (state && session) write(STATE_KEY, { code: session.code, state }); }, [state, session]);

  const view = useMemo(() => (state ? applyAll(state, pending.filter((e) => !state.applied.includes(e.id))) : null), [state, pending]);

  // keep the device's own copy equal to the group view, so a reload or a lost connection still shows the trip
  const mirrored = useRef('');
  useEffect(() => {
    if (!view) return;
    const s = JSON.stringify(view.trip);
    if (s === mirrored.current) return;
    mirrored.current = s;
    local.update(() => view.trip);
  }, [view]); // eslint-disable-line react-hooks/exhaustive-deps -- local.update never changes

  const accept = useCallback((code: string, s: SharedState) => {
    if (sessionRef.current?.code !== code) return;
    // the server may have lost changes it had saved: show the right copy and send this member's lost changes again
    const { state: next, resend } = reconcile(latest.current.state, s, meRef.current?.id);
    setState(next);
    setPending((p) => [...resend.filter((e) => !p.some((x) => x.id === e.id)), ...p].filter((e) => !s.applied.includes(e.id)));
    setOnline(true); setError(''); setConfirmed(true);
    // back in a group (a new link): the old "you were removed" message is no longer true
    if (!s.removed?.includes(meRef.current?.id ?? '')) { write(REMOVED_KEY, null); setRemovedFrom(null); }
  }, []);

  /** The trip now lives at a new code (an admin made a new link): this device follows it and keeps its secret. */
  const moveTo = useCallback((next: string) => {
    const s = sessionRef.current;
    if (!s || s.code === next) return;
    const token = s.token ?? tokenFor(s.code);
    if (token) keepToken(next, token);
    const s2: Session = { ...s, code: next, ...(token ? { token } : {}) };
    sessionRef.current = s2;
    write(SESSION_KEY, s2);
    if (latest.current.state) write(STATE_KEY, { code: next, state: latest.current.state });
    setSession(s2);
  }, []);

  const flush = useCallback(async () => {
    const p = nextBatch(latest.current.pending);
    if (!session || sending.current || !p.length) return;
    const code = session.code;
    sending.current = true;
    let sentOk = false;
    // the trip as it was when this send began: news that arrives meanwhile may already lack the stop to name
    const was = latest.current.state;
    try {
      const token = session.token ?? tokenFor(code);
      const r = await call<{ state: SharedState; inboundEmail?: string; rejected?: string[]; stale?: string[]; done?: string[]; token?: string; notSignedIn?: boolean; movedTo?: string }>(`${norm(session.serverUrl)}/api/shared/${code}/changes`, { method: 'POST', body: JSON.stringify({ changes: p }), headers: token ? { 'x-member-token': token } : {} });
      if (sessionRef.current?.code !== code) return;
      if (r.token) { keepToken(code, r.token); const s2 = { ...session, token: r.token }; write(SESSION_KEY, s2); setSession(s2); }
      sentOk = true;
      // a change the server refused will never apply, and one it already has needs no second send: drop both
      const over = new Set([...(r.rejected ?? []), ...(r.done ?? [])]);
      if (over.size) setPending((q) => q.filter((e) => !over.has(e.id)));
      if (r.rejected?.length && !r.state.removed?.includes(meRef.current?.id ?? '')) {
        const stale = new Set(r.stale ?? []);
        const lost = p.filter((e) => r.rejected!.includes(e.id) && !stale.has(e.id));
        const who = meRef.current?.name;
        const text = lost.length ? (r.notSignedIn
          ? `This device is no longer signed in to ${r.state.trip.name}, so ${lost.length > 1 ? `${lost.length} changes were` : 'your change was'} not saved. Open your invite link again${who ? ` to rejoin as ${who}` : ''}.`
          : refusedText(lost)) : overtakenText(p.filter((e) => stale.has(e.id)), was, r.state);
        if (text) setRefused((x) => ({ n: (x?.n ?? 0) + 1, text }));
      }
      accept(code, r.state);
      if (r.inboundEmail) setInboundEmail(r.inboundEmail);
      if (r.movedTo) moveTo(r.movedTo);
    } catch (e) {
      if (sessionRef.current?.code !== code) return;
      setOnline(false);
      if ((e as Error).message.includes('not valid')) setError((e as Error).message);
    } finally { sending.current = false; }
    // a change made while this send was on its way, or the next batch, goes right after it, not on the next timer tick
    if (!sentOk) return;
    const sent = new Set(p.map((e) => e.id));
    if (sessionRef.current?.code === code && latest.current.pending.some((e) => !sent.has(e.id))) window.setTimeout(() => { void flushRef.current(); }, 0);
  }, [session, accept, moveTo]);
  const flushRef = useRef(flush);
  flushRef.current = flush;

  const pull = useCallback(async () => {
    if (!session || pulling.current) return;
    const code = session.code;
    pulling.current = true;
    try {
      const v = latest.current.state?.version ?? -1;
      // the secret goes along so that, after an admin makes a new link, the old code still answers this member
      const token = session.token ?? tokenFor(code);
      const r = await call<{ state?: SharedState; inboundEmail?: string; unchanged?: boolean; movedTo?: string }>(`${norm(session.serverUrl)}/api/shared/${code}?since=${v}`, token ? { headers: { 'x-member-token': token } } : undefined);
      if (sessionRef.current?.code !== code) return;
      if (r.state) accept(code, r.state); else setOnline(true);
      if (r.inboundEmail) setInboundEmail(r.inboundEmail);
      if (r.movedTo) moveTo(r.movedTo);
    } catch (e) {
      if (sessionRef.current?.code !== code) return;
      setOnline(false);
      if ((e as Error).message.includes('not valid')) setError((e as Error).message);
    } finally { pulling.current = false; }
  }, [session, accept, moveTo]);

  // ask once per trip whether its server shares the host's keys; members only, so it needs this device's secret
  const sessionToken = session ? session.token ?? tokenFor(session.code) : undefined;
  useEffect(() => {
    setHostKeys({ claude: false, googleKey: '' });
    if (!session || !sessionToken) return;
    let live = true;
    call<{ claude?: boolean; googleKey?: string | null }>(`${norm(session.serverUrl)}/api/shared/${session.code}/config`, { headers: { 'x-member-token': sessionToken } })
      .then((r) => { if (live) setHostKeys({ claude: !!r.claude, googleKey: r.googleKey ?? '' }); })
      .catch(() => { /* an older server, or offline: no shared keys */ });
    return () => { live = false; };
  }, [session?.serverUrl, session?.code, sessionToken]); // eslint-disable-line react-hooks/exhaustive-deps

  // first load, then every few seconds; also right away when the tab comes back. While the app is hidden (phone
  // locked, another app open) it only sends what is waiting and stops asking for news: that saves battery and data,
  // and the app catches up the moment it is visible again.
  useEffect(() => {
    if (!session) return;
    pull();
    const t = window.setInterval(() => { if (document.visibilityState === 'hidden') void flush(); else flush().then(pull); }, POLL_MS);
    const vis = () => { if (document.visibilityState === 'visible') flush().then(pull); };
    document.addEventListener('visibilitychange', vis);
    window.addEventListener('online', vis);
    return () => { window.clearInterval(t); document.removeEventListener('visibilitychange', vis); window.removeEventListener('online', vis); };
  }, [session, pull, flush]);
  useEffect(() => { if (pending.length) flush(); }, [pending, flush]);

  const send = useCallback((cs: Change[]) => {
    if (!me || !cs.length) return;
    setPending((p) => [...p, ...cs.map((c) => envelope(me.id, c))]);
  }, [me]);

  // one updater for the life of the app: a new one each render made every day of the list redraw on any tap
  const updateArgs = useRef({ session, view, me, local, send });
  updateArgs.current = { session, view, me, local, send };
  const update = useCallback((f: (t: Trip) => Trip) => {
    const { session: s, view: v, me: m, local: l, send: put } = updateArgs.current;
    if (!s || !v || !m) { l.update(f); return; }
    put(diffTrips(v.trip, f(v.trip)));
  }, []);

  /** Changes this device made in the current group that have not reached it yet. */
  const unsent = () => latest.current.pending.length;
  const sendBeforeSwitching = async () => {
    if (!session || !unsent()) return;
    await flushRef.current();
    if (unsent() && !errorRef.current.includes('not valid')) throw new Error(`${unsent()} of your changes have not reached your current group yet. Connect to its server first, or leave that group.`);
  };

  const begin = (s: Session, p: Profile, st: SharedState) => {
    if (s.token) keepToken(s.code, s.token);
    if (!read(SOLO_BACKUP_KEY)) write(SOLO_BACKUP_KEY, local.trip);
    mirrored.current = '';
    saveProfile(p); setMe(p);
    write(SESSION_KEY, s); setSession(s);
    setPending([]); setState(st);
  };

  /** Start a group from the trip on this device. */
  const start = async (serverUrl: string, p: Profile) => {
    await sendBeforeSwitching();
    const r = await call<{ code: string; state: SharedState; token: string }>(`${norm(serverUrl)}/api/shared`, { method: 'POST', body: JSON.stringify({ trip: local.trip, member: { ...p, joinedAt: '' } }) });
    begin({ serverUrl: norm(serverUrl), code: r.code, token: r.token }, p, r.state);
  };

  /** Join a friend's group from a share link. Your own trip is kept and comes back when you leave. */
  const join = async (s: Session, p: Profile) => {
    await sendBeforeSwitching();
    const st0 = await peekGroup(s);
    const already = st0.members.some((m) => m.id === p.id);
    const wasRemovedBefore = !!st0.removed?.includes(p.id);
    const changes = already ? [envelope(p.id, { kind: 'profile', member: { ...p, joinedAt: '' } })] : [envelope(p.id, { kind: 'join', member: { ...p, joinedAt: '' } })];
    const saved = s.token ?? (already ? tokenFor(s.code) : undefined);
    const r = await call<{ state: SharedState; token?: string; rejected?: string[] }>(`${norm(s.serverUrl)}/api/shared/${s.code}/changes`, { method: 'POST', body: JSON.stringify({ changes }), headers: saved ? { 'x-member-token': saved } : {} });
    if (r.rejected?.length) {
      if (wasRemovedBefore) throw new Error('An admin removed that profile from this trip. Enter your name to join again as someone new.');
      throw new Error(already ? `This device can't join as ${p.name}: open the trip on a device that already is ${p.name} and use "Open on another device".` : 'The trip could not add you. Check your name, then try again.');
    }
    begin({ serverUrl: s.serverUrl, code: s.code, token: r.token ?? saved }, p, r.state);
  };

  /** Leave the group; your own trip comes back. Asks first when changes have not reached the group. Returns whether it left. */
  const leave = (): boolean => {
    const n = unsent();
    if (n && !errorRef.current.includes('not valid') && !window.confirm(`${n} of your changes have not reached the group yet and will be lost. Leave anyway?`)) return false;
    mirrored.current = '';
    write(SESSION_KEY, null); write(STATE_KEY, null); setSession(null); setState(null); setPending([]);
    const backup = read<Trip>(SOLO_BACKUP_KEY);
    if (backup) { local.update(() => backup); write(SOLO_BACKUP_KEY, null); }
    return true;
  };

  /** Admins: give the trip a new link. Everyone in it follows on their next sync; the old link opens nothing for anyone else. */
  const newLink = async () => {
    const s = sessionRef.current;
    if (!s) return;
    const token = s.token ?? tokenFor(s.code);
    const r = await call<{ code: string; state: SharedState; inboundEmail?: string }>(`${norm(s.serverUrl)}/api/shared/${s.code}/relink`, { method: 'POST', body: '{}', headers: token ? { 'x-member-token': token } : {} });
    accept(s.code, r.state);
    setInboundEmail(r.inboundEmail ?? '');
    moveTo(r.code);
  };
  const newLinkRef = useRef(newLink);
  newLinkRef.current = newLink;

  const askHistory = async <T,>(path: string): Promise<T> => {
    const s = sessionRef.current;
    if (!s) throw new Error('This trip is not a group any more.');
    const token = s.token ?? tokenFor(s.code);
    return call<T>(`${norm(s.serverUrl)}/api/shared/${s.code}/history${path}`, token ? { headers: { 'x-member-token': token } } : undefined);
  };

  const renameMe = (p: Profile) => { saveProfile(p); setMe(p); if (session) send([{ kind: 'profile', member: { ...p, joinedAt: '' } }]); };

  // taken out of the trip by an admin: stop syncing on this device and bring the person's own trip back
  const wasRemoved = !!(me && state?.removed?.includes(me.id));
  useEffect(() => {
    if (!wasRemoved) return;
    mirrored.current = '';
    const note = { name: state?.trip.name || 'the group trip', money: state && me ? moneyLines(state, me.id) : [] };
    write(REMOVED_KEY, note); setRemovedFrom(note);
    write(SESSION_KEY, null); write(STATE_KEY, null); setSession(null); setState(null); setPending([]);
    const backup = read<Trip>(SOLO_BACKUP_KEY);
    if (backup) { local.update(() => backup); write(SOLO_BACKUP_KEY, null); }
  }, [wasRemoved]); // eslint-disable-line react-hooks/exhaustive-deps

  // the same object until something in it changes: a new one on every render redrew every stop's menu and votes
  const leaveRef = useRef(leave);
  leaveRef.current = leave;
  const pendingCount = pending.length;
  const group: Group | null = useMemo(() => (session && me && view && !wasRemoved
    ? { session, me, state: view, pending: pendingCount, online, act: (c: Change) => send([c]), leave: () => leaveRef.current(), newLink: () => newLinkRef.current(),
      history: async () => (await askHistory<{ points: RestorePoint[] }>('')).points, versionTrip: async (v: number) => (await askHistory<{ trip: Trip }>(`/${v}`)).trip } : null),
  [session, me, view, wasRemoved, pendingCount, online, send]); // eslint-disable-line react-hooks/exhaustive-deps -- askHistory only reads refs
  return { trip: view?.trip ?? local.trip, update, group, session, online, joining: !!session && !view, error, start, join, renameMe, me, inboundEmail: session ? inboundEmail : '', refused,
    /** Claude through the trip server with the host's key, when it shares one; empty otherwise */
    groupClaude: session && sessionToken && hostKeys.claude ? groupClaude(session.serverUrl, session.code, sessionToken) : '',
    hostGoogleKey: session ? hostKeys.googleKey : '',
    /** the name of the trip an admin removed this person from, until they close the message */
    removedFrom, clearRemoved, confirmed };
}
