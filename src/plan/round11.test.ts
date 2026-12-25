import { describe, expect, it } from 'vitest';
import { replanDay } from './autoplan';
import { isLunchStop } from './schedule';
import { moveTargets } from './moveTargets';
import { flightsLeaving } from './onTheDay';
import { seedTrip } from '../data/seed';

describe('round 11: the day warning, lunch names, lived days, flying days', () => {
  const s = seedTrip();
  const P = (id: string, name: string, lat: number, lng: number, extra: object = {}) => ({ id, name, city: 'Tokyo', lat, lng, dur: 90, ...extra });

  it('R11-1 re-ordering one day keeps every stop on it and leaves the other days alone', () => {
    // the caves close at 17:00 and come last: a better order exists, and nothing may leave the day
    const places = [
      P('a', 'Senso-ji', 35.7148, 139.7967),
      P('b', 'Tokyo Tower', 35.6586, 139.7454),
      P('c', 'Meiji Jingu', 35.6764, 139.6993, { hours: { open: '09:00', close: '12:00' } }),
      P('x', 'Elsewhere', 35.6895, 139.6917),
    ];
    const trip = { ...s, start: '2027-03-14', end: '2027-03-15', places, days: { '2027-03-14': ['a', 'b', 'c'], '2027-03-15': ['x'] } };
    const r = replanDay(trip, '2027-03-14');
    expect([...r.order].sort()).toEqual(['a', 'b', 'c']);
    expect(trip.days['2027-03-15']).toEqual(['x']);
  });

  it('R11-2 today, the stops already done keep their place', () => {
    const places = [P('a', 'Senso-ji', 35.7148, 139.7967), P('b', 'Tokyo Tower', 35.6586, 139.7454), P('c', 'Ueno Park', 35.7156, 139.7745)];
    const trip = { ...s, start: '2027-03-14', end: '2027-03-14', places, days: { '2027-03-14': ['b', 'a', 'c'] } };
    expect(replanDay(trip, '2027-03-14', 1, 1).order[0]).toBe('b');
  });

  it('R11-3 a stop named for lunch counts as lunch, "after lunch" does not', () => {
    expect(isLunchStop({ name: 'Nishiki Market food crawl (lunch)' })).toBe(true);
    expect(isLunchStop({ name: 'Lunch · Kichijoji' })).toBe(true);
    expect(isLunchStop({ name: 'Ramen · lunch' })).toBe(true);
    expect(isLunchStop({ name: 'Walk after lunch' })).toBe(false);
    expect(isLunchStop({ name: 'Senso-ji' })).toBe(false);
  });

  it('R11-4 during the trip, days already lived go under "Other days"', () => {
    const days = ['2027-03-10', '2027-03-11', '2027-03-12', '2027-03-13', '2027-03-14', '2027-03-15', '2027-03-16'];
    const r = moveTargets(days, '2027-03-14', () => 'Tokyo', 'Tokyo', 6, '2027-03-13');
    expect(r.near.every((d) => d >= '2027-03-13')).toBe(true);
    expect(r.rest).toEqual(['2027-03-10', '2027-03-11', '2027-03-12']);
  });

  it('R11-5 a flying day finds its flight with no stops on it', () => {
    const trip = { ...s, start: '2027-03-10', end: '2027-03-11', places: [], days: {}, bookings: [
      { id: 'f', kind: 'flight' as const, title: 'SYD ⇄ HND', events: [{ type: 'depart' as const, date: '2027-03-10', time: '22:05', where: 'Sydney (SYD)' }] },
    ] };
    expect(flightsLeaving(trip as never, '2027-03-10')).toMatchObject([{ name: 'your flight from Sydney (SYD)', time: '22:05' }]);
  });
});
