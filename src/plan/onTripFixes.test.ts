// The on-trip phone audit of 24 Dec 2026: what the app says on the day has to match the plan. Made-up trips only.
import { describe, expect, it } from 'vitest';
import type { Booking, Place, Trip } from '../types';
import { airportText, countdownText, deadlines, dueToLeave, flightAhead, flightsLeaving, missedBy, missedText, nearestStop, nextDeadline, shortName, skipToSave } from './onTheDay';
import { leaveTime } from './schedule';
import { simulateTrip } from './trip';
import { toMin } from '../dates';
import { nextUp } from '../ui/NextUp';
import { cardText } from '../ui/cardText';
import { bookingFromForms, flightFromForm, formsOf } from '../ui/FlightsPane';
import { stayFromForm, formOfStay } from '../ui/HotelsPane';
import { placeSchema } from '../collab/schema';

const D1 = '2027-05-10', D2 = '2027-05-11', D3 = '2027-05-12';
const p = (id: string, lat: number, lng: number, dur: number, extra: Partial<Place> = {}): Place => ({ id, name: id, lat, lng, dur, ...extra });
const at = (date: string, time: string) => ({ fixed: { date, time } });
const trip = (places: Place[], days: Record<string, string[]>, bookings: Booking[] = [], extra: Partial<Trip> = {}): Trip => ({
  version: 1, name: 't', start: D1, end: D3, travellers: 2, places, days: { [D1]: [], [D2]: [], [D3]: [], ...days }, wishlist: [], unplaced: [], bookings, weight: 1, planned: true,
  base: { name: 'Hotel', lat: 35.6938, lng: 139.7034 }, ...extra });
const HND = { lat: 35.5494, lng: 139.7798 }, OKA = { lat: 26.1958, lng: 127.6459 };
const hop: Booking = { id: 'f', kind: 'flight', title: 'HND → OKA', events: [
  { type: 'depart', date: D1, time: '11:50', where: 'JL915 from Tokyo Haneda (HND)', pos: HND, terminal: '1' }, { type: 'arrive', date: D1, time: '14:45', where: 'JL915 lands at Okinawa Naha (OKA)', pos: OKA }] };
const home: Booking = { id: 'h', kind: 'flight', title: 'HND → CAN', events: [
  { type: 'depart', date: D3, time: '15:40', where: 'CZ386 from Tokyo Haneda (HND)', pos: HND }, { type: 'arrive', date: D3, time: '19:15', where: 'CZ386 lands at CAN' }] };
const inn: Booking = { id: 'inn', kind: 'hotel', title: 'Inn', events: [
  { type: 'checkin', date: '2027-05-09', time: '15:00', where: 'Inn', pos: { lat: 35.6938, lng: 139.7034 } }, { type: 'checkout', date: D3, time: '11:00', where: 'Inn', pos: { lat: 35.6938, lng: 139.7034 } }] };
const sim = (t: Trip, d: string) => simulateTrip(t).find((s) => s.date === d)!;
const card = (t: Trip, d: string, hhmm: string) => {
  const sims = simulateTrip(t), nowMin = toMin(hhmm), up = nextUp(sims, d, nowMin)!, s = sims.find((x) => x.date === d)!;
  const f = flightsLeaving(t, d)[0], due = f && deadlines(s, [f]).find((x) => x.kind === 'flight');
  return cardText(up, { sim: s, nowMin, flight: f && toMin(f.time) > nowMin ? { ...f, at: toMin(f.time), beBy: due?.beBy, leaveBy: due?.leaveBy } : null, ahead: flightAhead(t, d), stay: 'Hotel' });
};

describe('flights on the day', () => {
  it('OT1 inside Japan: be there 90 minutes before, leave in time for the ride, and never "later than planned"', () => {
    const t = trip([p('x', 26.21, 127.68, 60)], { [D1]: ['x'] }, [hop]);
    const d = deadlines(sim(t, D1), flightsLeaving(t, D1), t.base)[0];
    expect(d).toMatchObject({ kind: 'flight', beBy: 620, airport: 'Tokyo Haneda, Terminal 1' });
    expect(d.leaveBy).toBe(620 - d.ride);
    expect(d.ride).toBeGreaterThan(20);
    expect(countdownText(nextDeadline([deadlines(sim(t, D1), flightsLeaving(t, D1))[0]], 500)!)).not.toContain('leave by');
    const say = (m: number) => { const n = nextDeadline([d], m)!; return [countdownText(n), n.tone] as const; };
    expect(say(d.leaveBy - 30)[0]).toBe(`Flight 11:50 · be at Tokyo Haneda, Terminal 1 by 10:20 · leave by ${countdownText(nextDeadline([d], 500)!).match(/leave by (\S+),/)![1]}, in 30 min (${d.how})`);
    for (const m of [d.leaveBy + 5, 630, 690]) { expect(say(m)[0]).not.toMatch(/later than planned|late/); expect(say(m)[1]).toBe('soon'); }
  });
  it('OT2 the ride to the airport is counted from the last stop before the flight', () => {
    const t = trip([p('near', 35.55, 139.78, 30, at(D1, '09:25'))], { [D1]: ['near'] }, [hop]);
    const d = deadlines(sim(t, D1), flightsLeaving(t, D1), t.base).find((x) => x.kind === 'flight')!;
    expect(d.ride).toBeLessThan(5);
  });
  it('OT3 with no stop left before it, the flight is the headline; before that, the stop is', () => {
    const t = trip([p('return the car', 35.55, 139.78, 30, at(D1, '09:25')), p('lunch', 26.21, 127.68, 60)], { [D1]: ['return the car', 'lunch'] }, [hop]);
    expect(card(t, D1, '09:10').title).toBe('return the car');
    expect(card(t, D1, '10:10')).toMatchObject({ title: '11:50 · JL915 to Okinawa Naha', when: 'Be at Tokyo Haneda, Terminal 1 by 10:20' });
    expect(card(t, D1, '12:00').title).toBe('lunch');
  });
  it('OT4 a terminal typed on a flight is kept, also when another field is changed', () => {
    expect(airportText({ airport: 'Haneda', terminal: 'T3' })).toBe('Haneda, Terminal 3');
    expect(airportText({ airport: 'Haneda', terminal: 'Domestic' })).toBe('Haneda, Domestic');
    const f = { ...formsOf(hop)[0], terminal: '2' };
    expect(flightFromForm(f).events[0].terminal).toBe('2');
    expect(flightFromForm(f).events[1].terminal).toBeUndefined();
    expect(bookingFromForms(hop, [{ ...formsOf(hop)[0], departTime: '12:00' }], '').events[0]).toMatchObject({ time: '12:00', terminal: '1' });
  });
});

describe('rides that take you to the next stop', () => {
  const pier = p('Village boat A → B (11:45, about 15 min)', 26.229, 127.303, 15, at(D1, '11:45'));
  it('OT5 a boat named with an arrow and its length is not counted again after it lands', () => {
    const plain = trip([{ ...pier, name: 'Pier' }, p('lunch', 26.1985, 127.2905, 60)], { [D1]: [pier.id, 'lunch'] });
    const boat = trip([pier, p('lunch', 26.1985, 127.2905, 60)], { [D1]: [pier.id, 'lunch'] });
    expect(sim(boat, D1).rows[1].leg.min).toBeLessThan(sim(plain, D1).rows[1].leg.min);
    expect(sim(boat, D1).rows[1].leg.none || sim(boat, D1).rows[1].leg.soft).toBe(true);
  });
  it('OT6 a stop marked as letting you off at the next one has no journey after it', () => {
    const t = (carries?: true) => trip([p('river boat', 35.013, 135.586, 120, { ...at(D1, '10:00'), ...(carries ? { carries } : {}) }), p('lunch', 35.013, 135.678, 60)], { [D1]: ['river boat', 'lunch'] });
    expect(sim(t(), D1).rows[1].leg.min).toBeGreaterThan(20);
    expect(sim(t(true), D1).rows[1].leg).toMatchObject({ min: 0, none: true });
    expect(placeSchema.safeParse(t(true).places[0]).success).toBe(true);
  });
  it('OT7 changing from a train to a booked bus is never "late" and never asks if you are still on the train', () => {
    const t = trip([p('Shinkansen A → B (8:30, 2h10)', 34.9858, 135.7588, 10, { ...at(D1, '08:30'), reservation: { kind: 'ride', status: 'booked' } }),
      p('Bus B → C (11:20, 1h30)', 35.1265, 138.911, 10, { ...at(D1, '11:20'), booked: true, reservation: { kind: 'ride', status: 'booked' } })], { [D1]: ['Shinkansen A → B (8:30, 2h10)', 'Bus B → C (11:20, 1h30)'] });
    const s = sim(t, D1), n = nextDeadline(deadlines(s), 660)!;
    expect(countdownText(n)).toBe('Ticket 11:20 · be there by 11:10, in 10 min');
    expect(countdownText(nextDeadline(deadlines(s), 675)!)).toBe('Ticket 11:20 · be there now, it starts in 5 min');
    expect(dueToLeave(s.rows, 1, 675)).toBeNull();
  });
});

describe('the card', () => {
  const museum = p('Museum (level 2; take exit 4, then turn left)', 35.71, 139.80, 60, { ...at(D1, '14:00'), booked: true });
  const t = trip([p('park', 35.70, 139.60, 30), museum], { [D1]: ['park', museum.id], [D2]: [] }, [home, inn], { dayStarts: { [D1]: '11:00' } });
  it('OT8 says when to leave, the same time as the countdown and the list', () => {
    const s = sim(t, D1), leave = leaveTime(s.rows, 1, D1, s.window.start);
    expect(deadlines(s)[0].leaveBy).toBe(leave);
    expect(card(t, D1, '11:50').when).toMatch(/^Leave \d\d:\d\d$/);
    expect(card(t, D1, '10:50').when).toMatch(/^Leave \d\d:\d\d$/);
    expect(leave).toBeGreaterThanOrEqual(s.rows[0].end);
  });
  it('OT9 a free day says what is still to come, never that the trip is over', () => {
    expect(card(t, D2, '11:00')).toMatchObject({ label: 'Free day · Day 2', title: 'Flight home Wed 12 May 15:40'.replace('Wed 12', 'Wed, 12') });
    expect(card(t, D1, '20:00').title).toMatch(/^Flight home/);
    expect(card({ ...t, bookings: [inn] }, D2, '11:00').title).toBe('That was the last stop of the trip');
  });
  it('OT10 tomorrow puts the time first, with when to leave', () => {
    const u = trip([p('a', 35.7, 139.6, 60), p('A very long name for the first stop of the day', 35.70, 139.60, 60, at(D2, '08:30'))], { [D1]: ['a'], [D2]: ['A very long name for the first stop of the day'] }, [inn], { dayStarts: { [D2]: '07:30' } });
    expect(card(u, D1, '22:00')).toMatchObject({ title: 'Tomorrow 08:30 · A very long name for the first stop of the day' });
    expect(card(u, D1, '22:00').when).toMatch(/^Leave at 0[78]:\d\d$/);
  });
  it('OT11 a night that ends after the last train says to take a taxi', () => {
    const u = trip([p('club', 35.6586, 139.6955, 150, at(D1, '22:30'))], { [D1]: ['club'] }, [inn]);
    expect(card(u, D1, '23:00').warn).toMatch(/taxi/);
    expect(card(trip([p('dinner', 35.6586, 139.6955, 90, at(D1, '19:00'))], { [D1]: ['dinner'] }, [inn]), D1, '19:30').warn).toBeUndefined();
  });
  it('OT12 names lose their notes only when something is left', () => {
    expect(shortName(museum.name)).toBe('Museum');
    expect(shortName('Shopping day (big): watches at one shop (4th floor), clothes at another one')).toBe('Shopping day');
    expect(shortName('Lunch: ramen')).toBe('Lunch: ramen');
    expect(shortName('(untitled)')).toBe('(untitled)');
    expect(shortName('Bus A → B (9:00; reserve')).toBe('Bus A → B');
  });
});

describe('running late, and where you are', () => {
  const t = trip([p('park', 35.70, 139.60, 60), p('walk', 35.702, 139.602, 60), p('museum', 35.703, 139.603, 60, { ...at(D1, '14:30'), booked: true })], { [D1]: ['park', 'walk', 'museum'] }, [], { dayStarts: { [D1]: '11:00' } });
  it('OT13 a push says which ticket it would miss, and what to skip to make it', () => {
    expect(missedBy(t, D1, 'park', 15)).toEqual([]);
    const m = missedBy(t, D1, 'park', 60);
    expect(m).toMatchObject([{ name: 'museum', time: '14:30' }]);
    expect(missedText(m)).toMatch(/^museum 14:30 by \d+ min$/);
    expect(skipToSave(t, D1, 'park', 60)).toEqual([{ id: 'walk', name: 'walk' }]);
  });
  it('OT14 close to two stops, the one still ahead is where you are', () => {
    const rows = sim(t, D1).rows, me = { lat: 35.7012, lng: 139.6012 };
    expect(nearestStop(rows, me, 600, rows[0].end + 1)).toMatchObject({ index: 1, there: true });
    expect(nearestStop(rows, { lat: 35.9, lng: 139.6 }, 0, 700)?.there).toBe(false);
  });
});

describe("a hotel's Japanese address", () => {
  const b: Booking = { id: 'b', kind: 'hotel', title: 'Inn', address: '1 Street', addressJa: '東京都1-1', events: [
    { type: 'checkin', date: D1, time: '15:00', where: 'Inn', pos: HND }, { type: 'checkout', date: D2, time: '11:00', where: 'Inn', pos: HND }] };
  it('OT15 stays when the stay is edited, and goes when it becomes another hotel', () => {
    expect(stayFromForm({ ...formOfStay(b), ref: 'X' }, b).addressJa).toBe('東京都1-1');
    expect(stayFromForm({ ...formOfStay(b), lat: '26.2', lng: '127.6' }, b)).not.toHaveProperty('addressJa');
  });
});
