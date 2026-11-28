// The group trip in the browser: the server's state plus this device's changes that are not confirmed yet.
// Every existing edit in the app goes through `update(fn)`; in a group it becomes small changes (see diffTrips).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Trip } from '../types';
import { applyAll, diffTrips, envelope, MEMBER_COLORS, type Change, type Envelope, type SharedState } from './changes';

const PROFILE_KEY = 'travel-planner.profile.v1';
const SESSION_KEY = 'travel-planner.group.v1';
const PENDING_KEY = 'travel-planner.group-pending.v1';
const SOLO_BACKUP_KEY = 'travel-planner.trip.solo-backup.v1';
export const POLL_MS = 3000;

export interface Profile { id: string; name: string; color: string }
export interface Session { serverUrl: string; code: string }

const read = <T,>(k: string): T | null => { try { const r = localStorage.getItem(k); return r ? (JSON.parse(r) as T) : null; } catch { return null; } };
const write = (k: string, v: unknown) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage blocked */ } };

export function loadProfile(): Profile | null { const p = read<Profile>(PROFILE_KEY); return p?.id && p.name ? p : null; }
export function newProfile(name: string, color: string): Profile {
  const id = `member-${Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('')}`;
  return { id, name: name.trim().slice(0, 40), color };
}
export const saveProfile = (p: Profile) => write(PROFILE_KEY, p);
export const pickColor = (taken: string[]) => MEMBER_COLORS.find((c) => !taken.includes(c)) ?? MEMBER_COLORS[0];

export const norm = (u: string) => u.trim().replace(/\/+$/, '');
/** The link a friend opens. Leaves out the server when the app and the server share an address. */
export function shareLink(appUrl: string, s: Session): string {
  const u = new URL(appUrl);
  const q = new URLSearchParams({ join: s.code });
  if (norm(s.serverUrl) !== norm(u.origin)) q.set('server', norm(s.serverUrl));
  return `${u.origin}${u.pathname}?${q.toString()}`;
}
/** Read ?join=CODE&server=URL from the address bar. */
export function readJoinLink(href: string): Session | null {
  const u = new URL(href);
  const code = u.searchParams.get('join');
  if (!code || !/^[a-z0-9]{4,24}$/i.test(code)) return null;
  return { code: code.toLowerCase(), serverUrl: norm(u.searchParams.get('server') ?? u.origin) };
}

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, { cache: 'no-store', ...init, headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) } });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((body as { error?: string }).error ?? `Server error ${r.status}`);
  return body as T;
}
export async function serverAlive(serverUrl: string): Promise<boolean> {
  try { const r = await fetch(`${norm(serverUrl)}/api/health`, { signal: AbortSignal.timeout(2500) }); return r.ok; } catch { return false; }
}
export async function peekGroup(s: Session): Promise<SharedState> {
  return (await call<{ state: SharedState }>(`${norm(s.serverUrl)}/api/shared/${s.code}`)).state;
}

export interface Group {
  session: Session;
  me: Profile;
  state: SharedState;
  pending: number;
  online: boolean;
  /** send a change that is not a trip edit: a vote, a comment, a cost */
  act: (c: Change) => void;
  leave: () => void;
}

interface Local { trip: Trip; update: (f: (t: Trip) => Trip) => void }

export function useGroup(local: Local) {
  const [session, setSession] = useState<Session | null>(() => read<Session>(SESSION_KEY));
  const [me, setMe] = useState<Profile | null>(loadProfile);
  const [state, setState] = useState<SharedState | null>(null);
  const [pending, setPending] = useState<Envelope[]>(() => read<Envelope[]>(PENDING_KEY) ?? []);
  const [online, setOnline] = useState(true);
  const [error, setError] = useState('');
  const sending = useRef(false);
  const latest = useRef({ state, pending });
  latest.current = { state, pending };

  useEffect(() => { write(PENDING_KEY, pending.length ? pending : null); }, [pending]);

  const view = useMemo(() => (state ? applyAll(state, pending.filter((e) => !state.applied.includes(e.id))) : null), [state, pending]);

  // keep the device's own copy equal to the group view, so a reload or a lost connection still shows the trip
  const mirrored = useRef('');
  useEffect(() => {
    if (!view) return;
    const s = JSON.stringify(view.trip);
    if (s === mirrored.current) return;
    mirrored.current = s;
    local.update(() => view.trip);
  }, [view, local]);

  const accept = useCallback((s: SharedState) => {
    setState((cur) => (cur && cur.version > s.version ? cur : s));
    setPending((p) => p.filter((e) => !s.applied.includes(e.id)));
    setOnline(true); setError('');
  }, []);

  const flush = useCallback(async () => {
    const { pending: p } = latest.current;
    if (!session || sending.current || !p.length) return;
    sending.current = true;
    try {
      const r = await call<{ state: SharedState }>(`${norm(session.serverUrl)}/api/shared/${session.code}/changes`, { method: 'POST', body: JSON.stringify({ changes: p }) });
      accept(r.state);
    } catch (e) {
      setOnline(false);
      if ((e as Error).message.includes('not valid')) setError((e as Error).message);
    } finally { sending.current = false; }
    // a change made while this send was on its way goes right after it, not on the next timer tick
    const sent = new Set(p.map((e) => e.id));
    if (latest.current.pending.some((e) => !sent.has(e.id))) window.setTimeout(() => { void flushRef.current(); }, 0);
  }, [session, accept]);
  const flushRef = useRef(flush);
  flushRef.current = flush;

  const pull = useCallback(async () => {
    if (!session) return;
    try {
      const v = latest.current.state?.version ?? -1;
      const r = await call<{ state?: SharedState; unchanged?: boolean }>(`${norm(session.serverUrl)}/api/shared/${session.code}?since=${v}`);
      if (r.state) accept(r.state); else setOnline(true);
    } catch (e) {
      setOnline(false);
      if ((e as Error).message.includes('not valid')) setError((e as Error).message);
    }
  }, [session, accept]);

  // first load, then every few seconds; also right away when the tab comes back
  useEffect(() => {
    if (!session) return;
    pull();
    const t = window.setInterval(() => { flush().then(pull); }, POLL_MS);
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

  const update = useCallback((f: (t: Trip) => Trip) => {
    if (!session || !view || !me) { local.update(f); return; }
    send(diffTrips(view.trip, f(view.trip)));
  }, [session, view, me, local, send]);

  const begin = (s: Session, p: Profile, st: SharedState) => {
    if (!read(SOLO_BACKUP_KEY)) write(SOLO_BACKUP_KEY, local.trip);
    saveProfile(p); setMe(p);
    write(SESSION_KEY, s); setSession(s);
    setPending([]); setState(st);
  };

  /** Start a group from the trip on this device. */
  const start = async (serverUrl: string, p: Profile) => {
    const r = await call<{ code: string; state: SharedState }>(`${norm(serverUrl)}/api/shared`, { method: 'POST', body: JSON.stringify({ trip: local.trip, member: { ...p, joinedAt: '' } }) });
    begin({ serverUrl: norm(serverUrl), code: r.code }, p, r.state);
  };

  /** Join a friend's group from a share link. Your own trip is kept and comes back when you leave. */
  const join = async (s: Session, p: Profile) => {
    const st0 = await peekGroup(s);
    const already = st0.members.some((m) => m.id === p.id);
    const changes = already ? [envelope(p.id, { kind: 'profile', member: { ...p, joinedAt: '' } })] : [envelope(p.id, { kind: 'join', member: { ...p, joinedAt: new Date().toISOString() } })];
    const r = await call<{ state: SharedState }>(`${norm(s.serverUrl)}/api/shared/${s.code}/changes`, { method: 'POST', body: JSON.stringify({ changes }) });
    begin(s, p, r.state);
  };

  const leave = () => {
    write(SESSION_KEY, null); setSession(null); setState(null); setPending([]);
    const backup = read<Trip>(SOLO_BACKUP_KEY);
    if (backup) { local.update(() => backup); write(SOLO_BACKUP_KEY, null); }
  };

  const renameMe = (p: Profile) => { saveProfile(p); setMe(p); if (session) send([{ kind: 'profile', member: { ...p, joinedAt: '' } }]); };

  const group: Group | null = session && me && view ? { session, me, state: view, pending: pending.length, online, act: (c) => send([c]), leave } : null;
  return { trip: view?.trip ?? local.trip, update, group, joining: !!session && !view, error, start, join, renameMe, me };
}
