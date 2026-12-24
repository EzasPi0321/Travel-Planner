// The smaller audit fixes: 24-hour times, colours that read, one line for people who arrive together, the map's
// colours and flights, and a date poll that says what it would cost.
import { describe, expect, it } from 'vitest';
import { memberColor, MEMBER_COLORS, COLOR_NAMES } from '../collab/changes';
import { onHostedSite, offlineText } from '../hosted';
import { cityColors } from '../hooks/useTripMapData';
import { dayBases, kmBetween, legLook } from '../plan/stays';
import { emptyTrip } from '../data/seed';
import { setDates, simulateTrip } from '../plan/trip';
import type { Place, Trip } from '../types';
import { awayNotes } from './DayBlock';
import { readTime } from './TimeField';
import { applyDates, datesQuestion, lostText, moveDates } from './TripDates';

const place = (id: string, city: string, lat: number, lng: number, more: Partial<Place> = {}): Place => ({ id, name: id, city, lat, lng, dur: 60, ...more });
const TOKYO = { lat: 35.68, lng: 139.76 }, NAHA = { lat: 26.21, lng: 127.68 }, ITAMI = { lat: 34.78, lng: 135.44 };

describe('times are 24-hour', () => {
  it('AS1 reads what people type', () => {
    expect(['7:35', '735', '0735', '07.35', '7pm', '7:35 pm', '12am', '12:05 pm', '23:59'].map(readTime)).toEqual(['07:35', '07:35', '07:35', '07:35', '19:00', '19:35', '00:00', '12:05', '23:59']);
    expect(['', '7', '24:00', '12:60', '13pm', 'noon'].map(readTime)).toEqual([null, null, null, null, null, null]);
  });
});

describe('colours', () => {
  const light = (hex: string) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  it('AS2 white letters read on every person\'s colour, old ones included', () => {
    for (const c of [...MEMBER_COLORS, '#DB2777', '#EA580C', '#0D9488', '#CA8A04', '#0284C7', '#65A30D']) {
      expect(1.05 / (light(memberColor(c)) + 0.05), c).toBeGreaterThanOrEqual(4.5);
      expect(MEMBER_COLORS).toContain(memberColor(c));
      expect(COLOR_NAMES[memberColor(c)]).toBeTruthy();
    }
    expect(memberColor('#123456')).toBe('#123456');
  });
});

describe('who is not here yet', () => {
  const name = (id: string) => id;
  it('AS3 people on the same flight share one line', () => {
    const at = { why: 'not-yet' as const, date: '2027-03-11', at: '13:35' };
    expect(awayNotes([{ id: 'Ana', ...at }, { id: 'Ben', ...at }, { id: 'Cy', ...at }], name)).toEqual(['Before Ana, Ben and Cy arrive (Thu, 11 Mar, 13:35)']);
    expect(awayNotes([{ id: 'Ana', ...at }, { id: 'Ben', ...at, at: '18:00' }], name)).toHaveLength(2);
    expect(awayNotes([{ id: 'Ana', why: 'gone' }, { id: 'Ben', why: 'gone' }], name)).toEqual(['Ana and Ben have flown home']);
  });
});

describe('the map', () => {
  it('AS4 a long hop is never drawn as a walk', () => {
    expect(kmBetween(NAHA, ITAMI)).toBeGreaterThan(1000);
    expect(legLook(NAHA, ITAMI, true)).toBe('flight');
    expect(legLook(TOKYO, NAHA, false, [{ from: { lat: 35.55, lng: 139.78 }, to: { lat: 26.2, lng: 127.65 } }])).toBe('flight');
    expect(legLook(TOKYO, { lat: 35.9, lng: 139.76 }, true)).toBe('ride');
    expect(legLook(TOKYO, { lat: 35.69, lng: 139.76 }, true)).toBe('walk');
    expect(legLook(TOKYO, { lat: 35.01, lng: 135.76 }, false)).toBe('ride');
  });
  it('AS5 each city has one colour, however many days it takes', () => {
    const t: Trip = { ...setDates(emptyTrip(), '2027-03-10', '2027-03-13'), places: [place('a', 'Tokyo', 35.68, 139.76), place('b', 'Kyoto', 35.01, 135.76), place('c', 'Kyoto', 35.02, 135.77), place('d', 'Tokyo', 35.7, 139.77)],
      days: { '2027-03-10': ['a'], '2027-03-11': ['b'], '2027-03-12': ['c'], '2027-03-13': ['d'] } };
    const bases = dayBases(t, simulateTrip(t));
    expect(Object.values(bases)).toEqual(['Tokyo', 'Kyoto', 'Kyoto', 'Tokyo']);
    const colors = cityColors(bases);
    expect(colors.map((c) => c.name)).toEqual(['Tokyo', 'Kyoto']);
    expect(new Set(colors.map((c) => c.color)).size).toBe(2);
  });
});

describe('dates from the poll', () => {
  it('AS6 say which stops lose their day before anything moves', () => {
    const t: Trip = { ...setDates(emptyTrip(), '2027-03-10', '2027-03-11'), planned: true, places: [place('a', 'Tokyo', 35.68, 139.76), place('tix', 'Tokyo', 35.69, 139.76, { fixed: { date: '2027-03-11', time: '10:00' } })],
      days: { '2027-03-10': ['a'], '2027-03-11': ['tix'] } };
    const c = moveDates(t, '2027-04-01', '2027-04-02');
    expect(datesQuestion(c)).toBe('Move the whole trip to Thu, 1 Apr – Fri, 2 Apr?');
    expect(lostText(c.lost)).toBe('1 stop would lose its day and go to the wishlist.');
    const after = applyDates(t, c);
    expect(after.days['2027-04-01']).toEqual(['a']); // kept its day of the trip, not planned again
    expect(after.wishlist).toContain('tix');
  });
});

describe('the hosted site', () => {
  it('AS7 is a public address, not the host\'s own computer or Wi-Fi', () => {
    const at = (hostname: string, port = '') => onHostedSite({ hostname, port });
    expect([at('trip.example.com'), at('localhost', '8787'), at('192.168.1.20', '8787'), at('10.0.0.5', '8787'), at('trip.example.com', '5173')]).toEqual([true, false, false, false, false]);
    expect(offlineText(0, false, true)).not.toMatch(/server|computer/);
  });
});
