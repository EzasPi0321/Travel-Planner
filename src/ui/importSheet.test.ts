// @vitest-environment jsdom
// The import form says where the email's text goes, before it goes, and "on this device" means it.
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseEmail } from '../import/parse';
import { clearDrafts } from './drafts';
import { ImportSheet } from './ImportSheet';

let root: Root, host: HTMLElement;
const reader = vi.fn(async (t: string) => parseEmail(t));
const text = () => document.querySelector('.sheet')!.textContent!;
const button = (t: string) => [...document.querySelectorAll('button')].find((b) => b.textContent!.startsWith(t))!;
const click = (t: string) => act(async () => button(t).click());
const show = (p: object = {}) => act(async () => root.render(createElement(ImportSheet, { onClose: () => {}, onAdd: () => {}, samples: true, ...p })));

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  clearDrafts(); reader.mockClear();
  const kept = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); }, removeItem: (k: string) => { kept.delete(k); } });
  host = document.body.appendChild(document.createElement('div')); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

describe('where an imported email goes', () => {
  it('IM1 with a Claude key it says the text is sent to Anthropic, before anything is read', async () => {
    await show({ aiReader: reader });
    expect(text()).toContain('its text is sent to Anthropic, which keeps it for 30 days.');
    expect(text()).not.toMatch(/locally/i);
    expect(reader).not.toHaveBeenCalled();
    await click('Ryokan');
    expect(reader).toHaveBeenCalledOnce();
    expect(text()).toContain('read by Claude');
  });
  it('IM2 with the group key it says it goes through the trip server', async () => {
    await show({ aiReader: reader, viaGroup: true });
    expect(text()).toContain('sent through the trip server to Anthropic');
  });
  it('IM3 "Read it on this device instead" never calls Claude, and is remembered until changed back', async () => {
    await show({ aiReader: reader }); await click('Read it on this device');
    await act(async () => root.render(null)); await show({ aiReader: reader });
    expect(text()).toContain('not sent to Claude');
    await click('Ryokan');
    expect(reader).not.toHaveBeenCalled();
    expect(text()).toContain('read on this device');
    await click('Paste another'); await click('Use Claude'); await click('Ryokan');
    expect(reader).toHaveBeenCalledOnce();
  });
  it('IM4 without a key nothing is sent', async () => {
    await show(); expect(text()).toContain('not sent to Claude'); await click('Ryokan'); expect(text()).toContain('read on this device');
  });
});
