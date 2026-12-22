// The functional audit of 22 Dec 2026: dates, bookings, late nights and costs.
import { describe, expect, it } from 'vitest';
import { emptyTrip, seedTrip } from '../data/seed';
import { CATALOGUE } from '../data/places';
import { applyAll, applyTripChanges, diffTrips, envelope, startShared, type Member } from '../collab/changes';
import { whatComesBack } from '../collab/RestorePoints';
import { nextBatch, overtakenText } from '../collab/useGroup';
import { tripToIcs } from '../features/calendar/ics';
import { applyDates, planDates } from '../ui/TripDates';
import { bookingFromForms, flightFromForm, flightsProblem, formsOf } from '../ui/FlightsPane';
import { formOfStay, overlapsStay, stayFromForm } from '../ui/HotelsPane';
import { dayNow, nextUp } from '../ui/NextUp';
import { countdownText } from './onTheDay';
import { addBookings, movePlace, setDates, shiftTripDates, simulateTrip, updateBooking } from './trip';
import type { Booking, Trip } from '../types';

const flight = (no: string, from: string, to: string, date: string, ref = 'ABC123') => flightFromForm({ flightNo: no, from, to, departDate: date, departTime: '10:00', arriveDate: date, arriveTime: '19:00', ref });
const planned = (): Trip => { const t = seedTrip(); return movePlace(movePlace(t, t.places[0].id, t.start), t.places[1].id, t.end); };
const me: Member = { id: 'me-aaaaaa', name: 'Me', color: '#000000', joinedAt: '' };

describe('changing the trip dates', () => {
  it('AF1 a half-typed year is refused, and leaving a day says how many stops lose it', () => {
    const t = planned();
    expect(planDates(t, '0002-12-03', t.end).problem).toMatch(/up to 30 days/);
    expect(planDates(t, '', t.end).problem).toBeTruthy();
    const c = planDates(t, t.start, t.start);
    expect(c).toMatchObject({ lost: 1, moves: false });
    const after = applyDates(t, c);
    expect(after.wishlist).toContain(t.places[1].id);
    // Undo puts the stop back on its day
    const undone = applyTripChanges(after, diffTrips(after, t));
    expect(undone.end).toBe(t.end);
    expect(undone.days[t.end]).toEqual([t.places[1].id]);
  });
  it('AF2 a start after the end moves the whole trip and keeps each stop on its day', () => {
    const t = planned();
    const c = planDates(t, '2027-05-01', t.end);
    expect(c).toMatchObject({ moves: true, lost: 0, start: '2027-05-01' });
    expect(applyDates(t, c).days['2027-05-01']).toEqual([t.places[0].id]);
  });
  it('AF3 moving the trip moves the day a stop was put on by hand, and where a day starts from', () => {
    const t = { ...planned(), dayBases: { [seedTrip().start]: { name: 'Hotel', lat: 35, lng: 139 } } };
    const id = t.places[0].id;
    expect(t.pinned?.[id]).toBe(t.start);
    const s = shiftTripDates(t, '2027-05-01', '2027-05-03');
    expect(s.pinned?.[id]).toBe('2027-05-01');
    expect(Object.keys(s.dayBases ?? {})).toEqual(['2027-05-01']);
  });
});

describe('bookings', () => {
  it('AF4 a second flight on the same reference is added; the same flight again is not', () => {
    const t = { ...emptyTrip(), start: '2027-03-10', end: '2027-03-20' };
    const r = addBookings(t, [flight('QF25', 'SYD', 'HND', '2027-03-10'), flight('QF26', 'HND', 'SYD', '2027-03-20')]);
    expect(r.skipped).toBe(0);
    expect(addBookings(r.trip, [flight('QF25', 'SYD', 'HND', '2027-03-10')]).skipped).toBe(1);
  });
  it('AF5 a booking with a wrong year does not push every stop off its day', () => {
    const t = planned();
    const r = addBookings(t, [flight('QF25', 'SYD', 'HND', '2031-03-10')]);
    expect([r.trip.start, r.trip.end]).toEqual([t.start, t.end]);
    expect(r.trip.days).toEqual(t.days);
    expect(r.trip.bookings).toHaveLength(1);
  });
  it('AF6 an edited booking travels to the group, and does not touch who is on it', () => {
    const b: Booking = { ...flight('JL915', 'HND', 'OKA', '2026-12-05'), who: ['a', 'b'] };
    const t = { ...seedTrip(), bookings: [b] };
    const next = updateBooking(t, bookingFromForms(b, [{ ...formsOf(b)[0], departTime: '11:50' }], 'NEW1')).trip;
    const cs = diffTrips(t, next);
    expect(cs.map((c) => c.kind)).toContain('updateBooking');
    const s = applyAll({ ...startShared(t), members: [me] }, cs.map((c) => envelope(me.id, c)));
    expect(s.trip.bookings[0]).toMatchObject({ id: b.id, ref: 'NEW1', who: ['a', 'b'] });
    expect(s.trip.bookings[0].events[0].time).toBe('11:50');
    expect(diffTrips(next, next)).toEqual([]);
  });
  it('AF7 a flight booking goes into the form and back unchanged, leg by leg', () => {
    const out = flight('QF25', 'SYD', 'HND', '2027-03-10'), back = flight('QF26', 'HND', 'SYD', '2027-03-20');
    const b: Booking = { ...out, title: 'SYD ⇄ HND', price: 'AUD 900', detail: 'QF25 · QF26', events: [...out.events, ...back.events] };
    const fs = formsOf(b);
    expect(fs.map((f) => f.flightNo)).toEqual(['QF25', 'QF26']);
    expect(bookingFromForms(b, fs, 'ABC123')).toEqual(b);
    expect(flightsProblem([fs[0], { ...fs[1], arriveTime: '' }])).toMatchObject({ at: 1, text: expect.stringMatching(/^Flight 2: /) });
  });
  it('AF8 a stay keeps its price, PIN and place when its times change, and is not in its own way', () => {
    const b: Booking = { id: 'h1', kind: 'hotel', title: 'Kabukicho Airbnb', price: 'AUD 500', pin: '1234', address: '1 Kabukicho', events: [
      { type: 'checkin', date: '2026-12-04', time: '15:00', where: 'Kabukicho Airbnb', pos: { lat: 35.69, lng: 139.7 } },
      { type: 'checkout', date: '2026-12-06', time: '10:00', where: 'Kabukicho Airbnb', pos: { lat: 35.69, lng: 139.7 } }] };
    expect(stayFromForm(formOfStay(b), b)).toEqual(b);
    const next = stayFromForm({ ...formOfStay(b), outTime: '09:05' }, b);
    expect(next).toEqual({ ...b, events: [b.events[0], { ...b.events[1], time: '09:05' }] });
    const t = { ...seedTrip(), bookings: [b] };
    expect(overlapsStay(t, '2026-12-04', '2026-12-06', 'h1')).toBe('');
    expect(overlapsStay(t, '2026-12-04', '2026-12-06')).toBe('Kabukicho Airbnb');
  });
});

describe('after midnight', () => {
  const night = () => {
    const t = seedTrip();
    const club = { ...CATALOGUE[0], id: 'club', name: 'Club', open: '22:30', close: '04:30', closedDays: undefined, dur: 180, fixed: { date: t.start, time: '22:30' } };
    const next = Object.keys(simulateTrip(t).reduce((o, s) => ({ ...o, [s.date]: 1 }), {}))[1];
    return { t: movePlace({ ...t, places: [...t.places, club], days: { ...t.days, [t.start]: ['club'] } }, t.places[0].id, next), next };
  };
  it('AF9 at 00:30 the club is still on, and in the morning it is the new day', () => {
    const { t, next } = night();
    const sims = simulateTrip(t);
    expect(sims[0].rows.at(-1)!.end).toBe(22 * 60 + 30 + 180);
    const at = dayNow(sims, next, 30);
    expect(at).toEqual({ today: t.start, nowMin: 1470 });
    expect(nextUp(sims, at.today, at.nowMin)).toMatchObject({ kind: 'now', row: { place: { id: 'club' } } });
    expect(dayNow(sims, next, 9 * 60)).toEqual({ today: next, nowMin: 540 });
    expect(dayNow(sims, t.start, 23 * 60)).toEqual({ today: t.start, nowMin: 1380 });
  });
  it('AF10 the calendar ends the club at 01:30 the next day', () => {
    const { t, next } = night();
    expect(tripToIcs(t)).toContain(`DTEND;TZID=Asia/Tokyo:${next.replace(/-/g, '')}T013000`);
  });
  it('AF11 a countdown past midnight reads like a clock', () => {
    expect(countdownText({ kind: 'ticket', name: 'x', at: 1530, leaveBy: 1500, how: 'walk 5 min', ride: 5, left: 20, now: 1480 })).toContain('leave by 01:00');
  });
});

describe('group words and batches', () => {
  it('AF12 says a friend removed the stop, and says nothing when both removed it', () => {
    const s = startShared(seedTrip()), p = s.trip.places[0];
    const now = { ...s, trip: { ...s.trip, places: s.trip.places.slice(1) } };
    expect(overtakenText([envelope(me.id, { kind: 'patchPlace', id: p.id, patch: { dur: 30 } })], s, now)).toBe(`Your change to ${p.name} was not saved: someone in the group removed it.`);
    expect(overtakenText([envelope(me.id, { kind: 'removePlace', id: p.id })], s, now)).toBe('');
  });
  it('AF13 a long queue goes in parts, always at least one', () => {
    const es = Array.from({ length: 400 }, () => envelope(me.id, { kind: 'dayNote', date: '2026-12-04', note: 'x' }));
    expect(nextBatch(es)).toHaveLength(150);
    expect(nextBatch(es, 150, 10)).toHaveLength(1);
    expect(nextBatch([])).toEqual([]);
  });
  it('AF14 a restore point says what it would change, and an identical one says nothing', () => {
    const old = planned();
    expect(whatComesBack(old, old)).toEqual([]);
    const now = setDates(old, old.start, old.start);
    const lines = whatComesBack(now, old).join('\n');
    expect(lines).toContain('Dates go back');
    expect(lines).toContain(old.places[1].name);
    expect(whatComesBack(applyTripChanges(now, diffTrips(now, old)), old)).toEqual([]);
  });
});

describe('changing a cost', () => {
  it('AF15 an edited cost replaces the old one for everyone, in its place', () => {
    const x = { id: 'x-1', what: 'Dinner', amount: 4000, currency: 'JPY' as const, paidBy: me.id, split: [me.id], date: '2027-03-12' };
    const s = applyAll(startShared(seedTrip()), [envelope(me.id, { kind: 'join', member: me }), envelope(me.id, { kind: 'addExpense', expense: x }),
      envelope(me.id, { kind: 'updateExpense', expense: { ...x, amount: 4800, date: '2027-03-11' } })]);
    expect(s.expenses).toEqual([{ ...x, amount: 4800, date: '2027-03-11' }]);
    const gone = envelope(me.id, { kind: 'updateExpense', expense: { ...x, id: 'x-2' } });
    expect(applyAll(s, [gone])).toBe(s);
  });
});
