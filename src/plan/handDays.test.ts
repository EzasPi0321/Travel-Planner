// A day someone arranged by hand is theirs: Auto-Plan and "Re-order this day" change as little of it as they can.
import { describe, expect, it } from 'vitest';
import type { Booking, Place, Trip } from '../types';
import { seedTrip } from '../data/seed';
import { applyPlan, autoPlan, checkPlan, replanDay } from './autoplan';
import { planChangedNothing, planRunText } from './undoPlan';
import { outsideStay } from './schedule';
import { simulateTrip } from './trip';

const D1 = '2027-03-13', D2 = '2027-03-14', D3 = '2027-03-15';
const P = (id: string, name: string, dur = 60, extra: Partial<Place> = {}): Place => ({ id, name, city: 'Tokyo', lat: 35.68 + id.charCodeAt(0) % 5 / 200, lng: 139.72 + id.charCodeAt(0) % 7 / 200, dur, ...extra });
const hotel: Booking = { id: 'h', kind: 'hotel', title: 'Hotel', events: [
  { type: 'checkin', date: D1, time: '15:00', where: 'Hotel', pos: { lat: 35.69, lng: 139.7 } }, { type: 'checkout', date: D3, time: '11:00', where: 'Hotel', pos: { lat: 35.69, lng: 139.7 } }] };
const make = (days: Record<string, Place[]>, extra: Partial<Trip> = {}, pin = true): Trip => ({ ...seedTrip(), start: D1, end: D3, bookings: [hotel], wishlist: [], unplaced: [], planned: false,
  places: Object.values(days).flat(), days: Object.fromEntries(Object.entries(days).map(([d, ps]) => [d, ps.map((p) => p.id)])),
  ...(pin ? { pinned: Object.fromEntries(Object.entries(days).flatMap(([d, ps]) => ps.map((p) => [p.id, d]))) } : {}), ...extra });
const mine = [P('a', 'Gardens', 60, { open: '09:00', close: '17:00' }), P('b', 'Lunch'), P('c', 'Museum', 90), P('d', 'Hotel break', 90), P('e', 'Dinner', 90), P('f', 'Walk home by the river', 60)];

describe('days arranged by hand', () => {
  it('HD1 Auto-Plan keeps the order of a day that works, even past 21:00, and says it changed nothing', () => {
    const t = make({ [D1]: mine }), r = autoPlan(t), after = applyPlan(t, r, t.weight);
    expect(r.days[D1]).toEqual(mine.map((p) => p.id));
    expect(r.unplaced).toEqual([]);
    expect(planChangedNothing(t, after)).toBe(true);
    expect(planRunText(after, t)).toBe('Auto-plan found nothing to change. Your days stay as they are.');
  });
  it('HD2 a new wishlist place goes in a gap and the rest keep their order', () => {
    const extra = P('n', 'Small shrine', 30), t0 = make({ [D1]: mine.slice(0, 4) }), t = { ...t0, places: [...t0.places, extra], wishlist: ['n'], lockedDays: { [D2]: true as const, [D3]: true as const } };
    const r = autoPlan(t);
    expect(r.days[D1]).toContain('n');
    expect(r.days[D1].filter((id) => id !== 'n')).toEqual(['a', 'b', 'c', 'd']);
    expect(checkPlan(t, r)).toEqual([]);
  });
  it('HD3 an all-day ticket that ends at 21:00 is planned, whoever put it there', () => {
    const park = P('s', 'Theme park', 750, { fixed: { date: D2, time: '08:30' } });
    for (const pin of [true, false]) {
      const r = autoPlan(make({ [D2]: [park] }, { dayStarts: { [D2]: '07:20' } }, pin));
      expect(r.days[D2]).toEqual(['s']); expect(r.unplaced).toEqual([]);
    }
  });
  it('HD4 a stop closed on its day still leaves it, with the reason, and only that stop', () => {
    const shut = { ...mine[2], closedDays: [new Date(`${D1}T00:00:00Z`).getUTCDay()] };
    const r = autoPlan(make({ [D1]: [mine[0], mine[1], shut, mine[3]] }));
    expect(r.days[D1]).toEqual(['a', 'b', 'd']);
    expect(r.unplaced).toEqual([{ id: 'c', why: expect.stringContaining('no longer fits that day') }]);
  });
  it('HD5 re-ordering moves the one stop that is late, and leaves a day that cannot work alone', () => {
    const late = make({ [D1]: [mine[1], mine[2], mine[3], mine[4], mine[0]] });
    const r = replanDay(late, D1);
    expect(r.stuck).toEqual([]);
    expect(r.order.filter((id) => id !== 'a')).toEqual(['b', 'c', 'd', 'e']);
    const shut = { ...mine[0], closedDays: [new Date(`${D1}T00:00:00Z`).getUTCDay()] };
    const none = replanDay(make({ [D1]: [...mine.slice(1, 5), shut] }), D1);
    expect(none.changed).toBe(false); expect(none.stuck).toEqual(['a']);
  });
  it('HD6 re-ordering never puts dinner after midnight to make room', () => {
    const t = make({ [D1]: [...mine.slice(0, 5), P('g', 'Club', 180, { open: '22:30', close: '04:30', fixed: { date: D1, time: '22:30' } }), P('z', 'Tower', 90, { open: '10:00', close: '21:00' })] });
    const r = replanDay(t, D1), rows = simulateTrip({ ...t, days: { [D1]: r.order } }).find((s) => s.date === D1)!.rows;
    expect(rows.find((x) => x.place.id === 'e')!.start).toBeLessThan(22 * 60);
  });
  it('HD7 nothing is planned before anyone lands or after they fly home, whatever one person has not entered', () => {
    const fly = (type: 'arrive' | 'depart', date: string, time: string) => ({ type, date, time, where: 'HND', pos: { lat: 35.549, lng: 139.78 } });
    const flight: Booking = { id: 'f', kind: 'flight', title: 'f', who: ['x', 'y'], events: [fly('arrive', D2, '09:00')] };
    const hop: Booking = { id: 'g', kind: 'flight', title: 'g', who: ['x', 'y', 'z'], events: [fly('depart', D3, '11:00'), { ...fly('arrive', D3, '13:00'), pos: { lat: 26.2, lng: 127.65 } }] };
    const stay: Booking = { ...hotel, events: [{ ...hotel.events[0], date: D2 }, hotel.events[1]] };
    const t = { ...make({}, { bookings: [flight, hop, stay] }), places: mine, wishlist: mine.map((p) => p.id) };
    expect([D1, D2, D3].map((d) => outsideStay(t, d))).toEqual([true, false, false]);
    expect(autoPlan(t).days[D1]).toEqual([]);
    // a hotel that night means someone is there
    expect(outsideStay({ bookings: [flight, hop, hotel] }, D1)).toBe(false);
  });
});
