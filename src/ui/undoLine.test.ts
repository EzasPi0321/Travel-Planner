// @vitest-environment jsdom
// Whatever one tap removes, Undo puts back as it was, where it was.
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyAll, envelope, startShared, type Change, type Member, type SharedState, type Todo } from '../collab/changes';
import { checkChange } from '../collab/schema';
import { describe as say } from '../collab/GroupSheet';
import type { Group } from '../collab/useGroup';
import { seedTrip } from '../data/seed';
import { Checklist } from '../features/checklist/Checklist';
import { CityIdeas } from '../features/suggest/IdeasPanel';
import { GroupContext, TalkSheet } from '../features/talk/PlaceTalk';
import type { Trip } from '../types';

let root: Root, host: HTMLElement;
const all = (sel: string) => [...document.querySelectorAll<HTMLElement>(sel)];
const button = (t: string) => all('button').find((b) => (b.getAttribute('aria-label') ?? b.textContent!).startsWith(t))!;
const click = (e: HTMLElement) => act(async () => { e.click(); await new Promise((r) => requestAnimationFrame(r)); });
const ana: Member = { id: 'ana', name: 'Ana', color: '#111111' } as Member, ben: Member = { id: 'ben', name: 'Ben', color: '#222222' } as Member;
let store: Map<string, string>;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  store = new Map(); vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
  if (!globalThis.CSS?.escape) vi.stubGlobal('CSS', { escape: (x: string) => x.replace(/["\\]/g, '\\$&') });
  host = document.body.appendChild(document.createElement('div')); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

const start = (): SharedState => {
  const s = startShared(seedTrip()), place = s.trip.places[0].id;
  return { ...s, members: [ana, ben],
    todos: [{ id: 't1', text: 'Passport', done: true, addedBy: 'ben', doneBy: 'ben' }, { id: 't2', text: 'Yen', done: false, addedBy: 'ana' }, { id: 't3', text: 'eSIM', done: false, addedBy: 'ben' }],
    comments: ['first', 'second', 'third'].map((text, i) => ({ id: `c${i}`, placeId: place, author: 'ana', text, at: `2026-12-0${i + 1}T10:00:00.000Z` })) };
};
/** a group of one phone: every change goes through the same check and rules as on the server */
const asGroup = (state: SharedState, view: (g: Group) => ReturnType<typeof createElement>) => {
  const box = { state, sent: [] as Change[] };
  const draw = () => root.render(view({ state: box.state, me: ana, session: { code: 'abcd' }, act: (c: Change) => {
    const e = envelope('ana', c); expect(checkChange(c)).toBeTruthy(); box.sent.push(c); box.state = applyAll(box.state, [e]); draw();
  } } as unknown as Group));
  return { box, draw: () => act(async () => draw()) };
};

describe('undo for one-tap deletes', () => {
  it('UL1 a checklist item comes back in its place, ticked as it was, on your own', async () => {
    const own: Todo[] = [{ id: 'a', text: 'Passport', done: true, addedBy: 'me' }, { id: 'b', text: 'Yen', done: false, addedBy: 'me' }];
    store.set('travel-planner.todos.v1', JSON.stringify(own));
    await act(async () => root.render(createElement(Checklist)));
    await click(button('Remove Passport'));
    expect(JSON.parse(store.get('travel-planner.todos.v1')!)).toEqual([own[1]]);
    expect(document.activeElement).toBe(button('Undo'));
    await click(button('Undo'));
    expect(JSON.parse(store.get('travel-planner.todos.v1')!)).toEqual(own);
    expect(document.activeElement).toBe(button('Remove Passport'));
    expect(all('.undo-line')).toEqual([]);
  });
  it('UL2 in a group it comes back the same for everyone, with who added and ticked it', async () => {
    const s = start();
    const { box, draw } = asGroup(s, (g) => createElement(GroupContext.Provider, { value: { group: g, openTalk: () => {}, talk: true } }, createElement(Checklist)));
    await draw(); await click(button('Remove Passport'));
    expect(box.state.todos.map((t) => t.id)).toEqual(['t2', 't3']);
    await click(button('Undo'));
    expect(box.state.todos).toEqual(s.todos);
    expect(say(envelope('ana', box.sent[1]), box.state)).toBe('Ana put "Passport" back on the checklist');
  });
  it('UL3 a comment comes back in its place, also when it was the only one', async () => {
    for (const keep of [3, 1]) {
      const s = start(); s.comments = s.comments.slice(0, keep);
      const { box, draw } = asGroup(s, (g) => createElement(TalkSheet, { place: s.trip.places[0], group: g, onClose: () => {} }));
      await draw(); await click(all('.thread .linkbtn')[0]);
      expect(box.state.comments).toHaveLength(keep - 1);
      expect(all('.thread li')[0].textContent).toContain('Removed “first”');
      await click(button('Undo'));
      expect(all('.thread li p').map((p) => p.textContent)).toEqual(['first', 'second', 'third'].slice(0, keep));
      await act(async () => root.render(null));
    }
  });
  it('UL4 a city comes back in its place', async () => {
    let trip: Trip = { ...seedTrip(), cities: ['Tokyo', 'Kyoto', 'Osaka'] };
    const draw = () => root.render(createElement(CityIdeas, { trip, onAdd: () => {}, onTrip: (f: (t: Trip) => Trip) => { trip = f(trip); draw(); } }));
    await act(async () => draw());
    await click(button('Remove Kyoto')); expect(trip.cities).toEqual(['Tokyo', 'Osaka']);
    await click(button('Undo')); expect(trip.cities).toEqual(['Tokyo', 'Kyoto', 'Osaka']);
  });
});
