// @vitest-environment jsdom
// Opening a sheet moves the keyboard into it, closing it goes back to what opened it.
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Sheet } from './Sheet';

let root: Root, host: HTMLElement;
const $ = (q: string) => document.querySelector<HTMLElement>(q)!;
const h = createElement;
const show = (which: string | null, open = true, box = false) => act(async () => root.render(h('div', null,
  h('aside', null, h('button', { id: 'opener' }, 'Settings'), h('button', { id: 'dots', 'aria-controls': 'm1' }, 'More'),
    h('div', { role: 'menu', id: 'm1' }, h('button', { id: 'item' }, 'Edit')),
    h('button', { id: 'phonedots', 'aria-haspopup': 'dialog', 'aria-expanded': true }, 'More'), h('dialog', { open: true }, h('button', { id: 'phoneitem' }, 'Edit'))),
  h('main'),
  which && h(Sheet, { key: which, open, title: which, onClose: () => {}, children: box ? h('input', { autoFocus: true, id: 'box' }) : h('button', { id: 'in' }, 'Inside') }))));

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.body.appendChild(document.createElement('div')); root = createRoot(host); await show(null);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

describe('sheet focus', () => {
  it('SF1 opens with focus inside and the page behind switched off, and gives both back', async () => {
    $('#opener').focus(); await show('Settings');
    expect(document.activeElement).toBe($('.sheet'));
    expect([$('aside').inert, $('main').inert]).toEqual([true, true]);
    expect($('.scrim').inert).toBeFalsy(); // a tap outside still closes it
    await show('Settings', false);
    expect(document.activeElement).toBe($('#opener'));
    expect([$('aside').inert, $('main').inert]).toEqual([false, false]);
  });

  it('SF2 a box that asks for focus gets it, and closing still finds the button', async () => {
    $('#opener').focus(); await show('Add', true, true);
    expect(document.activeElement).toBe($('#box'));
    await show('Add', false, true);
    expect(document.activeElement).toBe($('#opener'));
  });

  it('SF7 Tab goes round past a closed "Advanced" part', async () => {
    // jsdom lays nothing out, so every element says it is not shown
    const was = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetParent')!;
    Object.defineProperty(HTMLElement.prototype, 'offsetParent', { configurable: true, get() { return document.body; } });
    try {
      await act(async () => root.render(h(Sheet, { open: true, title: 'Share', onClose: () => {}, children: h('details', null, h('summary', { id: 'adv' }, 'Advanced'), h('input', { id: 'server' })) })));
      $('#adv').tabIndex = 0; $('#adv').focus();
      await act(async () => { $('#adv').dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })); });
      expect(document.activeElement).toBe($('.sheet [aria-label="Close"]'));
    } finally { Object.defineProperty(HTMLElement.prototype, 'offsetParent', was); }
  });

  it('SF3 opened from a menu, it goes back to the menu’s button', async () => {
    $('#item').focus(); await show('Edit', true, true); await show('Edit', false, true);
    expect(document.activeElement).toBe($('#dots'));
  });

  it('SF5 a phone menu that is still closing does not keep the keyboard', async () => {
    $('#opener').focus(); await show('Edit');
    $('.sheet').blur(); // the menu's dialog had it
    await act(async () => { $('#m1').dispatchEvent(new Event('close')); await new Promise((r) => setTimeout(r, 5)); });
    expect(document.activeElement).toBe($('.sheet'));
  });

  it('SF6 a tap that focuses nothing (Safari), on a button or in a menu, is still remembered', async () => {
    for (const [tap, back] of [['#opener', '#opener'], ['#item', '#dots'], ['#phoneitem', '#phonedots']]) {
      $(tap).dispatchEvent(new MouseEvent('click', { bubbles: true }));
      expect(document.activeElement).toBe(document.body);
      await show('Edit', true, true); await show('Edit', false, true);
      expect(document.activeElement).toBe($(back));
      $(back).blur(); await show(null);
    }
  });

  it('SF4 one sheet leading to another keeps the first button, even when it is taken away at once', async () => {
    $('#opener').focus(); await show('One'); await show('Two');
    expect(document.activeElement).toBe($('.sheet'));
    expect($('aside').inert).toBe(true);
    await show(null);
    expect(document.activeElement).toBe($('#opener'));
    expect($('aside').inert).toBe(false);
  });
});
