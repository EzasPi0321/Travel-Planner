// @vitest-environment jsdom
// A half-filled form survives being closed, and is forgotten once it is saved or cleared.
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Place, Trip } from '../types';
import { seedTrip } from '../data/seed';
import { AddPlaceSheet } from './AddPlaceSheet';
import { ImportSheet } from './ImportSheet';
import { changedFields, clearDrafts, readDraft } from './drafts';

let root: Root, host: HTMLElement;
const onClose = vi.fn(), onAdd = vi.fn();
const label = (t: string) => [...document.querySelectorAll('label')].find((l) => l.textContent!.startsWith(t))!.querySelector('input')!;
const button = (t: string) => [...document.querySelectorAll('button')].find((b) => b.textContent!.startsWith(t))!;
const click = (e: HTMLElement) => act(async () => e.click());
const type = (el: HTMLInputElement | HTMLTextAreaElement, v: string) => act(async () => {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')!.set!.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true }));
});
const close = () => act(async () => root.render(null));
const add = (p: object = {}) => act(async () => root.render(createElement(AddPlaceSheet, { have: new Set<string>(), picked: null, onPickMode: () => {}, onClose, onAdd, ...p })));
const imp = () => act(async () => root.render(createElement(ImportSheet, { onClose, onAdd, samples: true })));

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  clearDrafts(); onClose.mockReset(); onAdd.mockReset();
  host = document.body.appendChild(document.createElement('div')); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

describe('half-filled forms', () => {
  it('DR1 a custom place is still there after a tap outside, and Start again clears it', async () => {
    await add(); await click(button('Custom place')); await type(label('Name'), 'Tiny ramen bar');
    await click(document.querySelector('.scrim')!);
    expect(onClose).toHaveBeenCalledWith(true);
    await close(); await add();
    expect(label('Name').value).toBe('Tiny ramen bar');
    expect(document.querySelector('.kept')).not.toBeNull();
    await click(button('Start again'));
    expect(label('Name').value).toBe('');
    expect(document.querySelector('.kept')).toBeNull();
    await click(document.querySelector('.scrim')!);
    expect(onClose).toHaveBeenLastCalledWith(false);
    await close(); await add();
    expect(button('Custom place')).toBeTruthy();
  });
  it('DR2 an added place is not offered again', async () => {
    await add({ picked: { lat: 35.68, lng: 139.76 } }); await type(label('Name'), 'Tiny ramen bar');
    await click(button('Add to')); expect(onAdd).toHaveBeenCalledOnce();
    await close();
    expect(readDraft('add')).toBeUndefined();
  });
  it('DR3 kept edits go back over the place as it is now, not as it was', async () => {
    const t = seedTrip(), p: Place = t.places[0];
    await add({ editing: p, trip: t }); await type(label('Name'), 'My name for it'); await close();
    const now: Place = { ...p, dur: p.dur + 25 }, later: Trip = { ...t, places: t.places.map((x) => (x.id === p.id ? now : x)) };
    await add({ editing: now, trip: later });
    expect(label('Name').value).toBe('My name for it');
    expect(label('Minutes there').value).toBe(String(p.dur + 25)); // a friend's change stays
  });
  it('DR4 opening a place and closing it untouched keeps nothing', async () => {
    const t = seedTrip(); await add({ editing: t.places[0], trip: t }); await click(document.querySelector('.scrim')!);
    expect(onClose).toHaveBeenCalledWith(false);
    expect(readDraft(`edit:${t.places[0].id}`)).toBeUndefined();
  });
  it('DR5 a pasted email is kept, a sample is not', async () => {
    await imp(); await type(document.querySelector('textarea')!, 'Booking ABC123'); await close(); await imp();
    expect(document.querySelector('textarea')!.value).toBe('Booking ABC123');
    await click(button('Start again')); expect(document.querySelector('textarea')!.value).toBe('');
    await click(button('Ryokan')); await close(); await imp();
    expect(document.querySelector('textarea')!.value).toBe('');
  });
  it('DR6 only fields that differ are kept', () => {
    expect(changedFields({ a: 1, b: [1] }, { a: 1, b: [1] })).toBeUndefined();
    expect(changedFields({ a: 1, b: [1] }, { a: 1, b: [1, 2] })).toEqual({ b: [1, 2] });
  });
});
