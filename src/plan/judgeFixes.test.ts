import { describe, expect, it } from 'vitest';
import { leg, modeLabel, offRail } from './geo';
import { simulateDay, isLunchStop } from './schedule';
import { plainTripItinerary } from '../features/export/routeExport';
import { seedTrip } from '../data/seed';
import { autoPlan, applyPlan } from './autoplan';
import type { Place } from '../types';

const P = (id: string, name: string, lat: number, lng: number, dur: number, extra: Partial<Place> = {}): Place => ({ id, name, city: 'Tokyo', lat, lng, dur, ...extra });
const win = { start: 9 * 60, end: 23 * 60, why: [] } as unknown as Parameters<typeof simulateDay>[3];

describe('the planner adds no lunch of its own beside a Lunch stop', () => {
  it('a day with a stop named Lunch gets no break', () => {
    const day = [P('a', 'Senso-ji', 35.7148, 139.7967, 150), P('b', 'Lunch', 35.7118, 139.7966, 60), P('c', 'Ueno Park', 35.7156, 139.7745, 90)];
    const sim = simulateDay('2027-03-11', day, null, win, 1);
    expect(sim.rows.some((r) => r.lunch)).toBe(false);
    expect(isLunchStop({ name: 'Lunch · Kichijoji' })).toBe(true);
    expect(isLunchStop({ name: 'Lunchbox shop' })).toBe(false);
  });
  it('a day with no lunch stop still gets one, marked on its row', () => {
    const day = [P('a', 'Senso-ji', 35.7148, 139.7967, 150), P('c', 'Ueno Park', 35.7156, 139.7745, 90)];
    const sim = simulateDay('2027-03-11', day, null, win, 1);
    expect(sim.rows.some((r) => r.lunch)).toBe(true);
  });
});

describe('rides with no train line', () => {
  it('Zamami island and the Fuji lakes are by bus, car or ferry with no fare', () => {
    const zamamiA = { lat: 26.229, lng: 127.303 }, zamamiB = { lat: 26.218, lng: 127.288 };
    expect(offRail(zamamiA)).toBe(true);
    const l = leg(zamamiA, { lat: 26.25, lng: 127.33 }, 0, true);
    expect(l.mode).toBe('road');
    expect(l.yen).toBe(0);
    expect(modeLabel(l.mode)).toBe('bus, car or ferry');
    void zamamiB;
    const kawaguchikoStation = { lat: 35.4988, lng: 138.7686 }, saiko = { lat: 35.4985, lng: 138.6855 };
    expect(offRail(kawaguchikoStation)).toBe(false);
    expect(leg(kawaguchikoStation, saiko, 0, true).mode).toBe('road');
  });
  it('Naha monorail and Tokyo stay on rail', () => {
    expect(offRail({ lat: 26.2147, lng: 127.6853 })).toBe(false);
    expect(leg({ lat: 35.6812, lng: 139.7671 }, { lat: 35.658, lng: 139.7016 }, 0, true).mode).toBe('train');
  });
});

describe('Copy itinerary is plain text', () => {
  it('has no Markdown marks or route links', () => {
    const t = applyPlan(seedTrip(), autoPlan(seedTrip(), 1), 1);
    const text = plainTripItinerary(t);
    expect(text).not.toMatch(/^#/m);
    expect(text).not.toContain('**');
    expect(text).not.toContain('google.com/maps');
    expect(text).toContain('Day 1');
  });
});
