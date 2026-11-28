import { describe, expect, it } from 'vitest';
import type { Booking, Place, Trip } from '../types';
import { autoPlan, checkPlan, poolOf, applyPlan } from './autoplan';
import { simulateDay, dayWindow } from './schedule';
import { addBookings, addPlace, movePlace, passAdvice, setDates, summarize, removePlace } from './trip';
import { leg, mapsLink } from './geo';
import { seedTrip } from '../data/seed';
import { CATALOGUE } from '../data/places';
import { tripDays } from '../dates';

const base = { name: 'base', lat: 35.68, lng: 139.76 };
const blank = (over: Partial<Trip> = {}): Trip => ({ version: 1, name: 't', start: '2026-12-07', end: '2026-12-07', travellers: 1, places: [], days: {}, wishlist: [], unplaced: [], bookings: [], base, weight: 1, planned: false, ...over });
const place = (id: string, dLat: number, over: Partial<Place> = {}): Place => ({ id, name: id, lat: 35.68 + dLat, lng: 139.76, dur: 60, ...over });

describe('hand count (ask 15)', () => {
  // Points on one meridian, so the distance is R * dLat in radians: 6371 * 0.01 * pi / 180 = 1.11195 km per 0.01 degrees.
  // Street km = crow km * 1.3. Walk = km * 12.5 min. Train = 8 + km * 2.2 min. Fare 180 up to 3 km.
  // Leg 1 base -> A, 0.010 deg: 1.4455 km, walk 18 min, train 11 min.  Leg 2 A -> B, 0.002 deg: 0.2891 km, walk 4 min.
  // Leg 3 B -> base, 0.012 deg: 1.7346 km, walk 22 min, train 12 min.
  const A = place('A', 0.01), B = place('B', 0.012);
  const w = { start: 9 * 60, end: 21 * 60 };
  it('balanced: train 11 + walk 4 + train 12 = 27 min, 360 yen', () => {
    const s = simulateDay('2026-12-07', [A, B], base, w, 1);
    expect(s.rows.map((r) => [r.leg.walk, r.leg.min])).toEqual([[false, 11], [true, 4]]);
    expect(s.back).toMatchObject({ walk: false, min: 12 });
    expect(s.moveMin).toBe(27);
    expect(s.yen).toBe(360);
    expect(s.rows[1].start).toBe(9 * 60 + 11 + 60 + 4);
  });
  it('cheapest walks up to 28 min: 18 + 4 + 22 = 44 min, 0 yen', () => {
    const s = simulateDay('2026-12-07', [A, B], base, w, 2);
    expect(s.moveMin).toBe(44);
    expect(s.yen).toBe(0);
  });
  it('fastest never walks a leg the train does faster', () => {
    expect(leg(base, A, 0)).toMatchObject({ walk: false, min: 11 });
    expect(leg(A, B, 0)).toMatchObject({ walk: true, min: 4 });
  });
});

describe('planted case: a museum closed on Monday (ask 14)', () => {
  const museum = place('museum', 0.005, { closedDays: [1], open: '09:30', close: '17:00' });
  it('is never put on Monday, and says why when Monday is the only day', () => {
    const t = blank({ places: [museum], wishlist: ['museum'] }); // 7 Dec 2026 is a Monday
    const r = autoPlan(t);
    expect(r.days['2026-12-07']).toEqual([]);
    expect(r.unplaced).toEqual([{ id: 'museum', why: 'Closed on every free day of the trip.' }]);
    expect(checkPlan(t, r)).toEqual([]);
  });
  it('goes on Tuesday when the trip has one', () => {
    const t = blank({ end: '2026-12-08', places: [museum], wishlist: ['museum'] });
    const r = autoPlan(t);
    expect(r.days['2026-12-08']).toEqual(['museum']);
  });
  it('the checker catches a museum forced onto Monday', () => {
    const t = blank({ places: [museum] });
    expect(checkPlan(t, { days: { '2026-12-07': ['museum'] }, unplaced: [] }).map((v) => v.rule)).toContain('closed');
  });
});

describe('Auto-Plan on the starter trip', () => {
  const t = seedTrip();
  const r = autoPlan(t);
  it('keeps every rule and loses nothing', () => { expect(checkPlan(t, r)).toEqual([]); });
  it('puts the teamLab ticket on its day', () => { expect(r.days['2026-12-07']).toContain('teamlab'); });
  it('keeps Monday-closed places off Monday and Wednesday-closed Tsukiji off Wednesday', () => {
    expect(r.days['2026-12-07']).not.toContain('tnm');
    expect(r.days['2026-12-07']).not.toContain('gyoen');
    expect(r.days['2026-12-09'] ?? []).not.toContain('tsukiji');
  });
  it('moves less than the baseline', () => {
    const s = summarize(applyPlan(t, r, 1));
    expect(s.savedMin).toBeGreaterThan(0);
  });
  it('is the same every time', () => { expect(autoPlan(t)).toEqual(r); });
});

describe('flights shape the days', () => {
  const flight: Booking = { id: 'f', kind: 'flight', title: 'x', events: [
    { type: 'arrive', date: '2026-12-07', time: '06:15', where: 'HND', pos: { lat: 35.549, lng: 139.78 } },
    { type: 'depart', date: '2026-12-09', time: '12:00', where: 'HND', pos: { lat: 35.549, lng: 139.78 } }] };
  it('the landing day starts after landing, the flight day ends 3 hours before it', () => {
    expect(dayWindow('2026-12-07', [flight]).start).toBe(9 * 60); // 06:15 + 1h45 is 08:00, before the normal 09:00 start
    const late = { ...flight, events: [{ ...flight.events[0], time: '11:30' }] };
    expect(dayWindow('2026-12-07', [late]).start).toBe(11 * 60 + 30 + 105);
    expect(dayWindow('2026-12-09', [flight]).end).toBe(9 * 60);
  });
  it('a morning flight day gets no sightseeing', () => {
    const t = { ...seedTrip(), bookings: [flight] };
    const r = autoPlan(t);
    expect(r.days['2026-12-09']).toEqual([]);
    expect(checkPlan(t, r)).toEqual([]);
  });
});

describe('random trips never break a rule (properties, sampled)', () => {
  let seed = 12345;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  it('200 trips: 1 to 6 days, 1 to 30 places, random tickets and flights', () => {
    for (let n = 0; n < 200; n++) {
      const days = 1 + Math.floor(rnd() * 6);
      const start = `2026-12-${String(1 + Math.floor(rnd() * 20)).padStart(2, '0')}`;
      const ds = tripDays(start, start); const end = (() => { const d = new Date(start + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + days - 1); return d.toISOString().slice(0, 10); })();
      const all = tripDays(start, end);
      const picks = CATALOGUE.filter(() => rnd() < 0.6).slice(0, 1 + Math.floor(rnd() * 30));
      const places = picks.map((p) => (rnd() < 0.08 ? { ...p, fixed: { date: all[Math.floor(rnd() * all.length)] ?? ds[0], time: ['09:30', '11:00', '14:00', '18:30'][Math.floor(rnd() * 4)] } } : p));
      const bookings: Booking[] = rnd() < 0.5 ? [{ id: 'f', kind: 'flight', title: 'f', events: [
        { type: 'arrive', date: all[0], time: ['06:00', '11:30', '16:00'][Math.floor(rnd() * 3)], where: 'HND', pos: { lat: 35.549, lng: 139.78 } },
        { type: 'depart', date: all[all.length - 1], time: ['10:00', '15:00', '22:00'][Math.floor(rnd() * 3)], where: 'HND', pos: { lat: 35.549, lng: 139.78 } }] }] : [];
      const t = blank({ start, end, places, wishlist: places.map((p) => p.id), bookings, travellers: 2 });
      const r = autoPlan(t, (Math.floor(rnd() * 3) as 0 | 1 | 2));
      void r;
      for (const w of [0, 1, 2] as const) {
        const rw = autoPlan(t, w);
        expect(checkPlan(t, rw, w), `trip ${n} weight ${w}`).toEqual([]);
      }
      expect(poolOf(t).length).toBe(places.length);
    }
  });
});

describe('honest reasons (build challenge S3)', () => {
  it('a place in Kyoto is too far for a day from a Tokyo hotel', () => {
    const t = addPlace(seedTrip(), { id: 'kyoto', name: 'Fushimi Inari', lat: 34.9671, lng: 135.7727, dur: 90, open: '06:00', close: '18:00' });
    const r = autoPlan(t);
    expect(r.unplaced.find((u) => u.id === 'kyoto')?.why).toBe('Too far from where you stay to fit in one day.');
    expect(checkPlan(t, r)).toEqual([]);
  });
});

describe('trip edits', () => {
  const t = seedTrip();
  it('moving keeps each place in exactly one spot', () => {
    let x = movePlace(t, 'tower', '2026-12-08');
    x = movePlace(x, 'tower', '2026-12-09', 0);
    x = movePlace(x, 'tower', 'wish');
    expect(poolOf(x).filter((id) => id === 'tower')).toHaveLength(1);
    expect(x.wishlist.filter((id) => id === 'tower')).toHaveLength(1);
  });
  it('refuses a move to a date outside the trip', () => { expect(movePlace(t, 'tower', '2027-01-01')).toBe(t); });
  it('shrinking the dates sends places back to the wishlist, not into the void', () => {
    const x = setDates(movePlace(t, 'tower', '2026-12-09'), '2026-12-07', '2026-12-08');
    expect(x.wishlist).toContain('tower');
    expect(poolOf(x)).toHaveLength(poolOf(t).length);
  });
  it('adding a place twice does not duplicate it; removing takes it out everywhere', () => {
    const p = CATALOGUE.find((c) => c.id === 'ghibli')!;
    const x = addPlace(addPlace(t, p), p);
    expect(x.wishlist.filter((id) => id === 'ghibli')).toHaveLength(1);
    expect(poolOf(removePlace(x, 'ghibli'))).not.toContain('ghibli');
  });
  it('bookings stretch the dates and skip duplicates', () => {
    const b: Booking = { id: 'h', kind: 'hotel', title: 'H', ref: 'R1', events: [{ type: 'checkin', date: '2026-12-06', time: '15:00', where: 'H' }, { type: 'checkout', date: '2026-12-10', time: '11:00', where: 'H' }] };
    const r1 = addBookings(t, [b]);
    expect([r1.trip.start, r1.trip.end]).toEqual(['2026-12-06', '2026-12-10']);
    expect(addBookings(r1.trip, [{ ...b, id: 'h2' }]).skipped).toBe(1);
  });
});

describe('pass advice', () => {
  it('pay as you go when rides are few', () => { expect(passAdvice([360, 180, 0]).best.label).toMatch(/Pay as you go/); });
  it('the 72-hour ticket when three busy days cost more than 1,500 yen', () => {
    const a = passAdvice([900, 800, 700]);
    expect(a.best.yen).toBe(1500);
    expect(a.save).toBe(900);
  });
  it('the 24-hour ticket for one busy day among quiet ones', () => {
    const a = passAdvice([180, 1400, 180, 0]);
    expect(a.best).toEqual({ label: 'Tokyo Subway 24-hour Ticket (¥800)', yen: 180 + 800 + 180 });
  });
});

describe('directions link', () => {
  it('starts from the phone (no origin) and goes to the place by transit', () => {
    expect(mapsLink({ lat: 35.7148, lng: 139.7967 })).toBe('https://www.google.com/maps/dir/?api=1&destination=35.7148%2C139.7967&travelmode=transit');
  });
});
