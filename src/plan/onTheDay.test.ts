import { describe, expect, it } from 'vitest';
import type { Place, Trip } from '../types';
import type { DaySim, Row } from './schedule';
import type { Leg } from './geo';
import { countdownText, deadlines, dueToLeave, flightsLeaving, nextDeadline, pushBack } from './onTheDay';

const leg = (min: number, mode: Leg['mode'] = 'train', none = false): Leg => ({ walk: mode === 'walk', mode, min, yen: 0, km: 1, ...(none ? { none: true as const } : {}) });
const place = (id: string, extra: Partial<Place> = {}): Place => ({ id, name: id, lat: 35.7, lng: 139.6, dur: 60, ...extra }) as Place;
const row = (p: Place, arrive: number, l: Leg = leg(15)): Row => ({ place: p, leg: l, arrive, start: arrive, end: arrive + p.dur, wait: 0, problems: [] });
const sim = (rows: Row[]): DaySim => ({ date: '2027-03-15', rows, back: null, backAt: 0, moveMin: 0, yen: 0, window: { start: 540, end: 1260 }, ok: true });

describe('leave by', () => {
  const park = place('Inokashira Park');
  const ghibli = place('Ghibli Museum', { fixed: { date: '2027-03-15', time: '12:00' } });
  const day = sim([row(park, 630), row(ghibli, 720, leg(17))]);

  it('OD1 a ticketed stop: leave the stop before in time for the ride plus 10 minutes', () => {
    const [d] = deadlines(day);
    expect(d).toMatchObject({ kind: 'ticket', name: 'Ghibli Museum', at: 720, leaveBy: 720 - 17 - 10, how: 'train 17 min' });
  });

  it('OD2 a ticket on another day is not today\'s deadline; a flight leaving today is, 3 hours before', () => {
    const other = sim([row(place('x', { fixed: { date: '2027-03-16', time: '12:00' } }), 700)]);
    expect(deadlines(other)).toEqual([]);
    expect(deadlines(other, [{ name: 'your flight from Haneda', time: '22:05' }])[0]).toMatchObject({ kind: 'flight', leaveBy: 22 * 60 + 5 - 180 });
  });

  it('OD3 the countdown turns amber at 45 min, red at 10, and says how far behind once passed', () => {
    const list = deadlines(day); // leave by 11:33
    expect(nextDeadline(list, 600)?.tone).toBe('calm'); // 10:00, 93 min
    expect(nextDeadline(list, 660)?.tone).toBe('soon'); // 33 min
    expect(nextDeadline(list, 685)?.tone).toBe('now'); // 8 min
    const late = nextDeadline(list, 705)!; // 11:45: the train gets there 12:02
    expect(late.tone).toBe('late');
    expect(countdownText(late)).toBe('Ticket 12:00 · leave now, there 12:02 (2 min late) · train 17 min');
    expect(countdownText(nextDeadline(list, 700)!)).toBe('Ticket 12:00 · leave now, there 11:57 (just in time) · train 17 min');
    expect(countdownText(nextDeadline(list, 600)!)).toBe('Ticket 12:00 · leave by 11:33, in 1h 33m (train 17 min)');
    expect(nextDeadline(list, 721)).toBeNull(); // the entry time has passed
    expect(nextDeadline(list, 693 - 181)).toBeNull(); // over 3 hours to go: not yet
    expect(nextDeadline(list, 693 - 180)?.tone).toBe('calm');
  });
});

describe('running late', () => {
  const a = place('a'), b = place('b');
  const rows = [row(a, 600), row(b, 690, leg(20))]; // leave a at 11:10

  it('OD4 asks once you are 5 min past when you should have left, not before, and not after you said you left', () => {
    expect(dueToLeave(rows, 1, 674)).toBeNull();
    expect(dueToLeave(rows, 1, 680)).toMatchObject({ leaveAt: 670, lateBy: 10 });
    expect(dueToLeave(rows, 1, 680, new Set(['a']))).toBeNull();
    expect(dueToLeave(rows, 0, 700)).toBeNull(); // the first stop has none before it
  });

  it('OD5 pushing back lengthens the stop you are at, so the rest of the day moves', () => {
    const t = { places: [a, b] } as unknown as Trip;
    expect(pushBack(t, 'a', 30).places[0].dur).toBe(90);
    expect(pushBack(t, 'a', 30).places[1].dur).toBe(60);
  });

  it('OD6 flights leaving today, only yours when you are in a group', () => {
    const t = { bookings: [
      { kind: 'flight', who: ['me'], events: [{ type: 'depart', date: '2027-04-03', time: '10:00', where: 'Haneda' }] },
      { kind: 'flight', who: ['sami'], events: [{ type: 'depart', date: '2027-04-03', time: '15:00', where: 'Narita' }] },
    ] } as unknown as Trip;
    expect(flightsLeaving(t, '2027-04-03', 'me').map((f) => f.time)).toEqual(['10:00']);
    expect(flightsLeaving(t, '2027-04-03').length).toBe(2);
  });
});
