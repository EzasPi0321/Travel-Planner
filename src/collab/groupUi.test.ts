// @vitest-environment jsdom
import { createElement, act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Theme } from '@astryxdesign/core/theme';
import { themes, defaultThemeSlug } from '../astryx-themes';
import { applyAll, diffTrips, envelope, startShared, type Member, type SharedState } from './changes';
import { JoinSheet } from './GroupSheet';
import { useGroup } from './useGroup';
import { emptyTrip, seedTrip } from '../data/seed';
import { useTrip } from '../store';
import { autoPlan, applyPlan } from '../plan/autoplan';
import { movePlace } from '../plan/trip';

let lastPins: { id: string; label: string }[] = [];
vi.mock('../ui/MapView', () => ({
  MapView: ({ pins }: { pins: { id: string; label: string }[] }) => {
    lastPins = pins;
    return createElement('div', { 'data-testid': 'map-stub' });
  },
}));

import { App } from '../App';

const dx: Member = { id: 'member-dx', name: 'Daniel Xie', color: '#65A30D', joinedAt: '2026-11-30T00:00:00Z' };
const ghey: Member = { id: 'member-ghey', name: 'Ghey', color: '#DB2777', joinedAt: '2026-11-30T00:01:00Z' };
const email: Member = { id: 'email', name: 'Forwarded email', color: '#475569', joinedAt: '1970-01-01T00:00:00Z' };

function makeState(opts: { empty?: boolean; removeGhey?: boolean } = {}): SharedState {
  const base = opts.empty ? { ...emptyTrip(), name: 'Japan Trip' } : seedTrip();
  const changes = [
    envelope(email.id, { kind: 'join', member: email }),
    envelope(dx.id, { kind: 'join', member: dx }),
    envelope(ghey.id, { kind: 'join', member: ghey }),
    ...(opts.removeGhey ? [envelope(dx.id, { kind: 'removeMember', id: ghey.id })] : []),
  ];
  return applyAll(startShared(base), changes);
}

const withTheme = (children: ReactNode) => createElement(Theme, { theme: themes[defaultThemeSlug], children });

const flushMicrotasks = async () => {
  for (let i = 0; i < 12; i++) await Promise.resolve();
  await new Promise((r) => setTimeout(r, 10));
};

describe('group member removal and share link preview/join UI', () => {
  let container: HTMLDivElement;
  let root: Root | null = null;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const store = new Map<string, string>();
    const mockStorage: Storage = {
      get length() { return store.size; },
      clear: () => store.clear(),
      getItem: (k: string) => store.get(k) ?? null,
      key: (i: number) => Array.from(store.keys())[i] ?? null,
      removeItem: (k: string) => { store.delete(k); },
      setItem: (k: string, v: string) => { store.set(k, String(v)); },
    };
    Object.defineProperty(globalThis, 'localStorage', { value: mockStorage, configurable: true, writable: true });
    Object.defineProperty(window, 'localStorage', { value: mockStorage, configurable: true, writable: true });
    localStorage.clear();
    lastPins = [];
    window.history.replaceState(null, '', '/');
    if (!window.matchMedia) {
      window.matchMedia = (() => ({
        matches: false,
        media: '',
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      })) as typeof window.matchMedia;
    }
    if (!globalThis.ResizeObserver) {
      globalThis.ResizeObserver = class {
        observe() {}
        unobserve() {}
        disconnect() {}
      } as typeof ResizeObserver;
    }
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    if (root) {
      await act(async () => { root!.unmount(); });
      root = null;
    }
    container?.remove();
    vi.restoreAllMocks();
  });

  it('hides removed user avatar icon from header group pill and traveller count', async () => {
    let currentState = makeState({ empty: true, removeGhey: false });
    localStorage.setItem('travel-planner.profile.v1', JSON.stringify({ id: dx.id, name: dx.name, color: dx.color }));
    localStorage.setItem('travel-planner.group.v1', JSON.stringify({ serverUrl: 'http://localhost:8787', code: 'trip1234', token: 'tok-dx' }));

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes('/config')) return new Response(JSON.stringify({ claude: false, googleKey: null }), { status: 200 });
      if (url.includes('/changes') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as { changes: ReturnType<typeof envelope>[] };
        currentState = applyAll(currentState, body.changes);
        return new Response(JSON.stringify({ code: 'trip1234', state: currentState, rejected: [] }), { status: 200 });
      }
      return new Response(JSON.stringify({ code: 'trip1234', inboundEmail: 'trip-trip1234@trips.app', state: currentState }), { status: 200 });
    });

    await act(async () => {
      root!.render(withTheme(createElement(App)));
      await flushMicrotasks();
    });

    const avatarsBefore = Array.from(container.querySelectorAll('.group-btn .stack .avatar')).map((el) => el.textContent);
    expect(avatarsBefore).toEqual(['DX', 'G']);
    expect(container.querySelector('.group-btn')?.getAttribute('aria-label')).toBe('Group trip with 2 people');

    // Admin removes Ghey on the server and client pulls the update (or sends removeMember).
    currentState = makeState({ empty: true, removeGhey: true });
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
      await flushMicrotasks();
    });

    const avatarsAfter = Array.from(container.querySelectorAll('.group-btn .stack .avatar')).map((el) => el.textContent);
    expect(avatarsAfter).toEqual(['DX']);
    expect(container.querySelector('.group-btn')?.getAttribute('aria-label')).toBe('Group trip with 1 person');
  });

  it('JoinSheet omits removed members from invite stack and creates a fresh profile if me was removed', async () => {
    const preview = makeState({ empty: true, removeGhey: true });
    const onJoin = vi.fn(async () => {});

    await act(async () => {
      root!.render(withTheme(
        createElement(JoinSheet, {
          open: true,
          preview,
          me: { id: ghey.id, name: ghey.name, color: ghey.color },
          error: '',
          onJoin,
          onClose: () => {},
        })));
      await flushMicrotasks();
    });

    const inviteText = container.querySelector('.invite')?.textContent ?? '';
    expect(inviteText).toContain('Daniel Xie');
    expect(inviteText).not.toContain('Ghey');
    expect(Array.from(container.querySelectorAll('.invite .avatar')).map((el) => el.textContent)).toEqual(['DX']);

    const joinBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === 'Join the trip')!;
    await act(async () => {
      joinBtn.click();
      await flushMicrotasks();
    });

    expect(onJoin).toHaveBeenCalledTimes(1);
    const joinedProfile = (onJoin.mock.calls[0] as unknown as [{ id: string; name: string }])[0];
    expect(joinedProfile.id).not.toBe(ghey.id);
    expect(joinedProfile.name).toBe('Ghey');
  });

  it('opening a share link shows the shared trip instead of the 13 starter wishlist places, both before and after joining', async () => {
    // Seed local storage with the 13 starter wishlist places from seedTrip(), simulating a prior solo/starter state.
    localStorage.setItem('travel-planner.trip.v1', JSON.stringify(seedTrip()));
    window.history.replaceState(null, '', '/?join=trip1234');

    let serverState = makeState({ empty: true, removeGhey: true });
    let resolvePeek!: () => void;
    const peekGate = new Promise<void>((r) => { resolvePeek = r; });

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes('/config')) return new Response(JSON.stringify({ claude: false, googleKey: null }), { status: 200 });
      if (url.endsWith('/api/shared/trip1234') && (!init || !init.method || init.method === 'GET')) {
        await peekGate;
        return new Response(JSON.stringify({ code: 'trip1234', state: serverState }), { status: 200 });
      }
      if (url.endsWith('/api/shared/trip1234/changes') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as { changes: ReturnType<typeof envelope>[] };
        serverState = applyAll(serverState, body.changes);
        return new Response(JSON.stringify({ code: 'trip1234', state: serverState, token: 'tok-new', rejected: [] }), { status: 200 });
      }
      return new Response(JSON.stringify({ code: 'trip1234', state: serverState }), { status: 200 });
    });

    await act(async () => {
      root!.render(withTheme(createElement(App)));
      await flushMicrotasks();
    });

    // While the share link is loading, the 13 starter wishlist items must NOT be shown.
    expect(container.textContent).not.toContain('Tokyo Tower');
    expect(lastPins.some((p) => p.label === 'Tokyo Tower')).toBe(false);

    // Resolve the peekGroup response with the empty shared trip ("Japan Trip", 0 places).
    await act(async () => {
      resolvePeek();
      await flushMicrotasks();
    });

    expect(container.querySelector('h1')?.textContent).toBe('Japan Trip');
    expect(container.textContent).not.toContain('Tokyo Tower');
    expect(container.textContent).not.toContain('Senso-ji');
    expect(lastPins.filter((p) => p.id !== '_base_0')).toHaveLength(0);

    // Fill name in JoinSheet and join the trip.
    const nameInput = container.querySelector('input[placeholder="What friends call you"]') as HTMLInputElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(nameInput, 'Alex');
      nameInput.dispatchEvent(new Event('input', { bubbles: true }));
      nameInput.dispatchEvent(new Event('change', { bubbles: true }));
      await flushMicrotasks();
    });

    const joinBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === 'Join the trip')!;
    expect(joinBtn.disabled).toBe(false);
    await act(async () => {
      joinBtn.click();
      await flushMicrotasks();
    });

    expect(container.querySelector('h1')?.textContent).toBe('Japan Trip');
    expect(container.textContent).not.toContain('Tokyo Tower');
    expect(window.location.search).toBe('');
    expect(container.querySelector('.group-btn')?.getAttribute('aria-label')).toBe('Group trip with 2 people');
    const savedTrip = JSON.parse(localStorage.getItem('travel-planner.trip.v1')!);
    expect(savedTrip.name).toBe('Japan Trip');
    expect(savedTrip.wishlist).toEqual([]);
  });

  it('rejoining the same trip after being removed overwrites restored starter trip in localStorage', async () => {
    const emptyShared = makeState({ empty: true, removeGhey: false });
    const removedShared = makeState({ empty: true, removeGhey: true });
    let serverState = emptyShared;
    localStorage.setItem('travel-planner.trip.v1', JSON.stringify(seedTrip()));

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes('/config')) return new Response(JSON.stringify({ claude: false, googleKey: null }), { status: 200 });
      if (url.endsWith('/api/shared/trip1234/changes') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as { changes: ReturnType<typeof envelope>[] };
        serverState = applyAll(serverState, body.changes);
        return new Response(JSON.stringify({ code: 'trip1234', state: serverState, token: 'tok-g', rejected: [] }), { status: 200 });
      }
      return new Response(JSON.stringify({ code: 'trip1234', state: serverState }), { status: 200 });
    });

    let api!: ReturnType<typeof useGroup>;
    function Harness() {
      const local = useTrip(seedTrip);
      api = useGroup(local);
      return null;
    }

    await act(async () => {
      root!.render(createElement(Harness));
      await flushMicrotasks();
    });

    await act(async () => {
      await api.join({ serverUrl: 'http://localhost:8787', code: 'trip1234' }, { id: ghey.id, name: ghey.name, color: ghey.color });
      await flushMicrotasks();
    });
    expect(JSON.parse(localStorage.getItem('travel-planner.trip.v1')!).wishlist).toEqual([]);

    // Simulate admin removing Ghey -> client reverts localStorage to backup (seedTrip with 13 wishlist items).
    serverState = removedShared;
    await act(async () => {
      Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
      await flushMicrotasks();
    });
    expect(JSON.parse(localStorage.getItem('travel-planner.trip.v1')!).wishlist).toHaveLength(13);

    // Rejoin as a new member on the same empty shared trip: localStorage MUST update back to [].
    await act(async () => {
      await api.join({ serverUrl: 'http://localhost:8787', code: 'trip1234' }, { id: 'member-new-alex', name: 'Alex', color: '#0284C7' });
      await flushMicrotasks();
    });
    expect(JSON.parse(localStorage.getItem('travel-planner.trip.v1')!).wishlist).toEqual([]);
  });

  it('already-active member opening ?join=CODE skips JoinSheet; removed member gets JoinSheet to rejoin', async () => {
    let serverState = makeState({ empty: true, removeGhey: false });
    localStorage.setItem('travel-planner.profile.v1', JSON.stringify({ id: ghey.id, name: ghey.name, color: ghey.color }));
    localStorage.setItem('travel-planner.group.v1', JSON.stringify({ serverUrl: window.location.origin, code: 'trip1234', token: 'tok-g' }));
    window.history.replaceState(null, '', '/?join=trip1234');

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/config')) return new Response(JSON.stringify({ claude: false, googleKey: null }), { status: 200 });
      return new Response(JSON.stringify({ code: 'trip1234', state: serverState }), { status: 200 });
    });

    await act(async () => {
      root!.render(withTheme(createElement(App)));
      await flushMicrotasks();
    });

    expect(window.location.search).toBe('');
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(container.querySelector('h1')?.textContent).toBe('Japan Trip');

    // Now test when Ghey WAS already removed on server before reopening ?join=trip1234.
    await act(async () => { root!.unmount(); });
    root = createRoot(container);
    serverState = makeState({ empty: true, removeGhey: true });
    window.history.replaceState(null, '', '/?join=trip1234');

    await act(async () => {
      root!.render(withTheme(createElement(App)));
      await flushMicrotasks();
    });

    const dialog = container.querySelector('[role="dialog"]');
    expect(dialog).not.toBeNull();
    expect(dialog?.textContent).toContain('Join Japan Trip');
    expect(dialog?.textContent).not.toContain('Ghey');
  });

  it('ignores stale in-flight pull responses from a previous trip after joining a new trip', async () => {
    const tripA = makeState({ empty: false, removeGhey: false }); // has 13 starter wishlist places, version 3
    const tripB = makeState({ empty: true, removeGhey: false }); // empty wishlist, version 3
    let resolveSlowPull!: () => void;
    const slowGate = new Promise<void>((r) => { resolveSlowPull = r; });

    localStorage.setItem('travel-planner.profile.v1', JSON.stringify({ id: dx.id, name: dx.name, color: dx.color }));
    localStorage.setItem('travel-planner.group.v1', JSON.stringify({ serverUrl: 'http://localhost:8787', code: 'tripaaaa', token: 'tok-a' }));

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes('/config')) return new Response(JSON.stringify({ claude: false, googleKey: null }), { status: 200 });
      if (url.includes('/tripaaaa')) {
        await slowGate;
        return new Response(JSON.stringify({ code: 'tripaaaa', state: { ...tripA, version: 99 } }), { status: 200 });
      }
      if (url.endsWith('/api/shared/tripbbbb/changes') && init?.method === 'POST') {
        return new Response(JSON.stringify({ code: 'tripbbbb', state: tripB, token: 'tok-b', rejected: [] }), { status: 200 });
      }
      return new Response(JSON.stringify({ code: 'tripbbbb', state: tripB }), { status: 200 });
    });

    let api!: ReturnType<typeof useGroup>;
    function Harness() {
      const local = useTrip(seedTrip);
      api = useGroup(local);
      return null;
    }

    await act(async () => {
      root!.render(createElement(Harness));
      await flushMicrotasks();
    });

    await act(async () => {
      await api.join({ serverUrl: 'http://localhost:8787', code: 'tripbbbb' }, { id: dx.id, name: dx.name, color: dx.color });
      await flushMicrotasks();
    });
    expect(api.trip.name).toBe('Japan Trip');
    expect(api.trip.wishlist).toEqual([]);

    // Now the slow in-flight pull from tripA resolves with version 99 and 13 wishlist items.
    await act(async () => {
      resolveSlowPull();
      await flushMicrotasks();
    });

    expect(api.group?.session.code).toBe('tripbbbb');
    expect(api.trip.name).toBe('Japan Trip');
    expect(api.trip.wishlist).toEqual([]);
  });

  it('OF1 opening with no signal stays in the group from the saved copy, says so, and queues what you do', async () => {
    const st = makeState({ empty: true });
    localStorage.setItem('travel-planner.profile.v1', JSON.stringify({ id: dx.id, name: dx.name, color: dx.color }));
    localStorage.setItem('travel-planner.group.v1', JSON.stringify({ serverUrl: 'http://localhost:8787', code: 'trip1234', token: 'tok-dx' }));
    // first open, online: the device keeps a copy of the group
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify({ code: 'trip1234', state: st }), { status: 200 }));
    await act(async () => { root!.render(withTheme(createElement(App))); await flushMicrotasks(); });
    expect(container.querySelector('.group-btn .stack')).not.toBeNull();
    await act(async () => { root!.unmount(); });
    // reopen with no signal: every request fails
    vi.restoreAllMocks();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => { throw new TypeError('Failed to fetch'); });
    root = createRoot(container);
    await act(async () => { root!.render(withTheme(createElement(App))); await flushMicrotasks(); });
    expect(Array.from(container.querySelectorAll('.group-btn .stack .avatar')).map((el) => el.textContent)).toEqual(['DX', 'G']);
    expect(container.querySelector('h1')?.textContent).toBe('Japan Trip');
    expect(container.textContent).toContain("Can't reach the trip server");
  });

  it('RP1 in a group, Plan again asks before re-planning everyone, and changes nothing until Re-plan', async () => {
    const planned = (() => { const t = seedTrip(); return { ...applyPlan(t, autoPlan(t, 1), 1), name: 'Japan Trip' }; })();
    let st = applyAll(startShared(planned), [envelope(email.id, { kind: 'join', member: email }), envelope(dx.id, { kind: 'join', member: dx }), envelope(ghey.id, { kind: 'join', member: ghey })]);
    const moved = Object.keys(st.trip.days).sort().find((d) => st.trip.days[d].length)!;
    const hand = st.trip.days[moved][0];
    st = applyAll(st, [envelope(ghey.id, { kind: 'move', id: hand, to: 'wish', index: 0 })]);
    localStorage.setItem('travel-planner.profile.v1', JSON.stringify({ id: dx.id, name: dx.name, color: dx.color }));
    localStorage.setItem('travel-planner.group.v1', JSON.stringify({ serverUrl: 'http://localhost:8787', code: 'trip1234', token: 'tok-dx' }));
    const posts: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      if (String(input).includes('/changes') && init?.method === 'POST') {
        posts.push(String(init.body));
        st = applyAll(st, (JSON.parse(String(init.body)) as { changes: ReturnType<typeof envelope>[] }).changes);
      }
      return new Response(JSON.stringify({ code: 'trip1234', state: st, rejected: [] }), { status: 200 });
    });
    await act(async () => { root!.render(withTheme(createElement(App))); await flushMicrotasks(); });
    const again = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === 'Plan again')!;
    await act(async () => { again.click(); await flushMicrotasks(); });
    expect(container.textContent).toContain("Re-plan everyone's days?");
    expect(posts).toEqual([]);
    expect(st.trip.wishlist).toContain(hand);
    const replan = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === 'Re-plan')!;
    await act(async () => { replan.click(); await flushMicrotasks(); });
    expect(posts.length).toBeGreaterThan(0);
    expect(st.trip.wishlist).not.toContain(hand);
  });

  it('RP2 after a friend moves a stop by hand, Smart Auto-Plan still asks, and the moved stop stays on its day', async () => {
    const planned = (() => { const t = seedTrip(); return { ...applyPlan(t, autoPlan(t, 1), 1), name: 'Japan Trip' }; })();
    let st = applyAll(startShared(planned), [envelope(email.id, { kind: 'join', member: email }), envelope(dx.id, { kind: 'join', member: dx }), envelope(ghey.id, { kind: 'join', member: ghey })]);
    const days = Object.keys(st.trip.days).sort();
    const hand = Object.values(st.trip.days).flat().find((x) => !st.trip.places.find((p) => p.id === x)!.fixed)!;
    const from = days.find((d) => st.trip.days[d].includes(hand))!;
    const target = days.find((d) => d !== from)!;
    // Ghey's hand move, sent the way the app sends it
    st = applyAll(st, diffTrips(st.trip, movePlace(st.trip, hand, target)).map((c) => envelope(ghey.id, c)));
    expect(st.trip.planned).toBe(false);
    localStorage.setItem('travel-planner.profile.v1', JSON.stringify({ id: dx.id, name: dx.name, color: dx.color }));
    localStorage.setItem('travel-planner.group.v1', JSON.stringify({ serverUrl: 'http://localhost:8787', code: 'trip1234', token: 'tok-dx' }));
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      if (String(input).includes('/changes') && init?.method === 'POST') st = applyAll(st, (JSON.parse(String(init.body)) as { changes: ReturnType<typeof envelope>[] }).changes);
      return new Response(JSON.stringify({ code: 'trip1234', state: st, rejected: [] }), { status: 200 });
    });
    await act(async () => { root!.render(withTheme(createElement(App))); await flushMicrotasks(); });
    const btn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === 'Smart Auto-Plan' || b.textContent === 'Auto-plan')!;
    await act(async () => { btn.click(); await flushMicrotasks(); });
    expect(container.textContent).toContain("Re-plan everyone's days?");
    // the confirm names what would leave the plan, not a promise: here nothing does
    expect(container.textContent).not.toContain('would leave the plan');
    const replan = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === 'Re-plan')!;
    await act(async () => { replan.click(); await flushMicrotasks(); });
    expect(st.trip.days[target]).toContain(hand);
  });
});

