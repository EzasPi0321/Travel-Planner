// Friends on different flights: each person's day comes from their own flights, and the shared plan fits who is there.
import { describe, expect, it } from 'vitest';
import type { Booking, Trip } from '../types';
import { dayWindow, DAY_END, DAY_START, MIN_SHARED } from './schedule';
import { applyPlan, autoPlan, checkPlan } from './autoplan';
import { seedTrip } from '../data/seed';
import { CATALOGUE } from '../data/places';
import { applyAll, diffTrips, envelope, startShared } from '../collab/changes';
import { checkChange } from '../collab/schema';
import { arrivals } from '../ui/FlightsPane';

const HND = { lat: 35.5494, lng: 139.7798 };
/** a flight into Japan (arrive) or out of it (depart), for the given people */
const fly = (id: string, type: 'arrive' | 'depart', date: string, time: string, who?: string[]): Booking => ({
  id, kind: 'flight', title: id, events: [{ type, date, time, where: 'HND', pos: HND }], ...(who ? { who } : {}),
});
const min = (hm: string) => +hm.slice(0, 2) * 60 + +hm.slice(3);

describe('friends on different flights', () => {
  it('GF1 with no "who" on any flight, every flight is everyone\'s, as before', () => {
    const w = dayWindow('2026-12-07', [fly('a', 'arrive', '2026-12-07', '14:00'), fly('b', 'depart', '2026-12-08', '23:30')]);
    expect(w).toEqual({ start: min('14:00') + 105, end: DAY_END, why: 'you land at 14:00' });
    expect(w.away).toBeUndefined();
  });

  it('GF2 shared time starts when the last person is in and ends before the first has to fly', () => {
    const bs = [fly('a', 'arrive', '2026-12-07', '08:00', ['aki']), fly('b', 'arrive', '2026-12-07', '13:00', ['ben']),
      fly('c', 'depart', '2026-12-09', '20:00', ['aki']), fly('d', 'depart', '2026-12-09', '22:30', ['ben'])];
    const first = dayWindow('2026-12-07', bs);
    expect(first.start).toBe(min('13:00') + 105);
    expect(first.away).toBeUndefined();
    const last = dayWindow('2026-12-09', bs);
    expect(last.end).toBe(min('20:00') - 180);
    expect(dayWindow('2026-12-08', bs)).toMatchObject({ start: DAY_START, end: DAY_END });
  });

  it('GF3 someone not there yet, gone, landing too late or leaving too early is left out of that day and named', () => {
    const bs = [fly('a', 'arrive', '2026-12-07', '10:00', ['aki']), fly('b', 'arrive', '2026-12-08', '19:30', ['ben']),
      fly('c', 'depart', '2026-12-10', '10:00', ['aki']), fly('d', 'depart', '2026-12-11', '20:00', ['ben'])];
    // day 1: Ben has not arrived; the day is Aki's, from her landing
    expect(dayWindow('2026-12-07', bs)).toMatchObject({ start: min('10:00') + 105, away: [{ id: 'ben', why: 'not-yet', date: '2026-12-08', at: '19:30' }] });
    // day 2: Ben lands too late to share two hours, so the day is not held for him
    const d2 = dayWindow('2026-12-08', bs);
    expect(d2).toMatchObject({ start: DAY_START, end: DAY_END, away: [{ id: 'ben', why: 'lands-late', at: '19:30' }] });
    expect(min('19:30') + 105).toBeGreaterThan(DAY_END - MIN_SHARED);
    // day 4: Aki flies at 10:00, too early to share the day; day 5: Aki has gone home
    expect(dayWindow('2026-12-10', bs)).toMatchObject({ start: DAY_START, end: DAY_END, away: [{ id: 'aki', why: 'leaves-early', at: '10:00' }] });
    expect(dayWindow('2026-12-11', bs)).toMatchObject({ end: min('20:00') - 180, away: [{ id: 'aki', why: 'gone' }] });
    // a flight for everyone still counts for each person
    const withShared = [...bs, fly('e', 'arrive', '2026-12-09', '16:00')];
    expect(dayWindow('2026-12-09', withShared).start).toBe(min('16:00') + 105);
  });

  it('GF4 Auto-Plan with different flights keeps every rule, across many random trips', () => {
    let seed = 11;
    const r = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    const hm = () => `${String(6 + Math.floor(r() * 16)).padStart(2, '0')}:${r() < 0.5 ? '00' : '30'}`;
    for (let i = 0; i < 40; i++) {
      const pick = [...CATALOGUE].sort(() => r() - 0.5).slice(0, 6 + Math.floor(r() * 10));
      const bs = [fly('a', 'arrive', '2026-12-07', hm(), ['aki']), fly('b', 'arrive', r() < 0.5 ? '2026-12-07' : '2026-12-08', hm(), ['ben']),
        fly('c', 'depart', '2026-12-09', hm(), ['aki', 'ben'])];
      const t: Trip = { ...seedTrip(), places: pick, wishlist: pick.map((p) => p.id), days: {}, unplaced: [], bookings: bs };
      const plan = autoPlan(t, 1);
      expect(checkPlan(t, plan, 1)).toEqual([]);
      const after = applyPlan(t, plan, 1);
      expect([...Object.values(after.days).flat(), ...after.unplaced].sort()).toEqual(pick.map((p) => p.id).sort());
    }
  });

  it('GF5 who is on a flight reaches the group as one change the server rules accept, and the side-by-side list follows it', () => {
    const t = { ...seedTrip(), bookings: [fly('a', 'arrive', '2026-12-07', '10:00')] };
    const next = { ...t, bookings: [{ ...t.bookings[0], who: ['aki'] }] };
    const cs = diffTrips(t, next);
    expect(cs).toEqual([{ kind: 'bookingWho', id: 'a', who: ['aki'] }]);
    expect(checkChange(cs[0])).toBeTruthy();
    const s = applyAll(startShared(t), [envelope('aki', { kind: 'join', member: { id: 'aki', name: 'Aki', color: '#000000', joinedAt: '' } }), envelope('aki', cs[0])]);
    expect(s.trip.bookings[0].who).toEqual(['aki']);
    expect(diffTrips(next, t)).toEqual([{ kind: 'bookingWho', id: 'a', who: null }]);
    expect(arrivals(next.bookings, ['aki', 'ben'])).toEqual([{ id: 'aki', lands: { date: '2026-12-07', time: '10:00' }, leaves: undefined }, { id: 'ben', lands: undefined, leaves: undefined }]);
  });
});
