import { describe, expect, it } from 'vitest';
import { nameMatch } from '../collab/names';
import { placeSchema } from '../collab/schema';
import { emptyTrip } from '../data/seed';
import { isNetFail, netText } from '../netError';
import { tripToIcs } from '../features/calendar/ics';
import type { Place, Reservation, Trip } from '../types';
import { findInTrip } from './find';
import { countdownText, deadlines, nextDeadline } from './onTheDay';
import { openExtra, openHint, openingOf, openingSoon, openMs, openText, toBookOrder } from './opens';
import { bookingRows, bookingUrl, holdsTicket } from './reservations';
import { simulateTrip } from './trip';

const jst = (s: string) => Date.parse(`${s}:00+09:00`);
const place = (id: string, name: string, x: Partial<Place> = {}): Place => ({ id, name, lat: 35.69, lng: 139.7, dur: 60, ...x } as Place);
const todo = (opens?: string, x: Partial<Reservation> = {}): Reservation => ({ kind: 'ticket', status: 'todo', ...(opens ? { opens } : {}), ...x });
const trip = (places: Place[], days: Record<string, string[]>, x: Partial<Trip> = {}): Trip => ({ ...emptyTrip(), start: '2027-03-10', end: '2027-03-17', places, days, ...x });

describe('when booking opens, from the words typed', () => {
  it('EU1 reads a full date with a time in Japan', () => {
    expect(openingOf('10 Feb 2027, 10:00 JST (sells out fast)', '2027-03-14')).toEqual({ date: '2027-02-10', time: '10:00' });
    expect(openingOf('Feb 10, 2027 at 10am', null)).toEqual({ date: '2027-02-10', time: '10:00' });
    expect(openingOf('2027-02-10', null)).toEqual({ date: '2027-02-10' });
  });
  it('EU2 with no year, takes the last such day before the stop', () => {
    expect(openingOf('10 Feb, 10:00 JST', '2027-03-14')?.date).toBe('2027-02-10');
    expect(openingOf('20 December', '2027-03-14')?.date).toBe('2026-12-20');
  });
  it('EU3 "N ahead" counts back from the stop, and takes the earliest of a range', () => {
    expect(openingOf('about 2 months ahead', '2027-03-17')).toEqual({ date: '2027-01-17', about: true });
    expect(openingOf('4–6 weeks ahead', '2027-03-25')).toEqual({ date: '2027-02-11', about: true });
    expect(openingOf('1 month ahead', '2027-03-31')?.date).toBe('2027-02-28');
    expect(openingOf('2 months ahead', null)).toBeNull();
  });
  it('EU4 says nothing when the words hold no date', () => {
    for (const s of ['', undefined, 'ask the ryokan', 'sells out fast', '31 Feb 2027', '4 people']) expect(openingOf(s, '2027-03-14')).toBeNull();
  });
  it('EU5 the time is Japan time, with yours beside it', () => {
    const o = openingOf('10 Feb 2027, 10:00 JST', null)!;
    expect(openMs(o)).toBe(Date.parse('2027-02-10T01:00:00Z'));
    expect(openText(o, jst('2027-02-09T10:00'), 660)).toBe('Opens Wed, 10 Feb at 10:00 Japan time (12:00 where you are)');
    expect(openText(o, jst('2027-02-10T10:05'), 540)).toBe('Opened Wed, 10 Feb at 10:00 Japan time');
    expect(openText(o, jst('2027-02-09T10:00'), -300)).toContain('Tue, 9 Feb, 20:00 where you are');
  });
  it('EU16 the date is said once, and a reminder promised only for a date still to come', () => {
    const s = '10 Feb 2027, 10:00 JST (sells out fast)', o = openingOf(s, null)!;
    expect(openExtra(s, o)).toBe('sells out fast');
    expect(openExtra('about 2 months ahead', openingOf('about 2 months ahead', '2027-03-17'))).toBe('about 2 months ahead');
    expect(openHint(o, jst('2027-02-01T10:00'))).toContain('will remind you');
    expect(openHint(o, jst('2027-02-11T10:00'))).not.toContain('remind');
    expect(openHint(null, 0)).toContain('No date found');
  });
});

describe('the Bookings list', () => {
  const t = trip([
    place('a', 'teamLab', { reservation: todo() }),
    place('b', 'Ghibli Museum', { reservation: todo('10 Feb 2027, 10:00 JST') }),
    place('c', 'Ferry', { reservation: todo('about 2 months ahead', { kind: 'ride' }) }),
    place('d', 'Done', { reservation: { kind: 'ticket', status: 'booked' } }),
  ], { '2027-03-13': ['a'], '2027-03-14': ['b'], '2027-03-17': ['c'], '2027-03-15': ['d'] });
  const names = (now: string) => { const g = toBookOrder(bookingRows(t), jst(now)); return [g.open, g.any, g.later].map((x) => x.map((r) => r.place.name)); };
  it('EU6 what is open now comes first, then no date given, then by opening date', () => {
    expect(names('2026-12-26T09:00')).toEqual([[], ['teamLab'], ['Ferry', 'Ghibli Museum']]);
    expect(names('2027-02-10T10:05')).toEqual([['Ghibli Museum', 'Ferry'], ['teamLab'], []]);
  });
  it('EU7 reminds from 3 days before to 7 days after, and never about something booked', () => {
    const soon = (now: string) => openingSoon(bookingRows(t), jst(now)).map((r) => r.place.name);
    expect(soon('2027-02-07T09:00')).toEqual([]);
    expect(soon('2027-02-07T11:00')).toEqual(['Ghibli Museum']);
    expect(soon('2027-02-10T10:05')).toEqual(['Ghibli Museum']);
    expect(soon('2027-02-18T10:05')).toEqual([]);
    const done = { ...t, places: t.places.map((p) => (p.id === 'b' ? { ...p, reservation: { ...p.reservation!, status: 'booked' as const } } : p)) };
    expect(openingSoon(bookingRows(done), jst('2027-02-10T10:05'))).toEqual([]);
  });
  it('EU8 the calendar file gets an alert for a known opening day only', () => {
    const ics = tripToIcs(t);
    expect(ics.match(/BEGIN:VALARM/g)).toHaveLength(1);
    expect(ics).toContain('SUMMARY:Book Ghibli Museum');
    expect(ics).toContain('DTSTART;TZID=Asia/Tokyo:20270210T100000');
    expect(ics.match(/BEGIN:VEVENT/g)!.length).toBe(ics.match(/END:VEVENT/g)!.length);
    expect(ics.indexOf('END:VALARM')).toBeLessThan(ics.indexOf('END:VEVENT', ics.indexOf('BEGIN:VALARM')));
  });
  it('EU9 a booking link must be a web page', () => {
    expect(bookingUrl('ghibli-museum.jp/en')).toBe('https://ghibli-museum.jp/en');
    for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'mailto:a@b.jp', 'not a link', 'word', '', undefined]) expect(bookingUrl(bad)).toBeUndefined();
    const p = (url: string) => placeSchema.safeParse({ ...place('a', 'A'), reservation: todo(undefined, { url }) }).success;
    expect(p('https://ghibli-museum.jp')).toBe(true);
    expect(p('javascript:alert(1)')).toBe(false);
  });
});

describe('a ticket nobody has bought', () => {
  it('EU10 is not called a ticket until it is booked', () => {
    const at = (status: 'todo' | 'booked') => {
      const p = place('g', 'Ghibli Museum', { booked: true, fixed: { date: '2027-03-14', time: '14:00' }, reservation: { kind: 'ticket', status } });
      expect(holdsTicket(p)).toBe(status === 'booked');
      const t = trip([p], { '2027-03-14': ['g'] });
      return countdownText(nextDeadline(deadlines(simulateTrip(t).find((s) => s.date === '2027-03-14')!), 750)!);
    };
    expect(at('todo')).toMatch(/^Not booked yet · 14:00 · /);
    expect(at('booked')).toMatch(/^Ticket 14:00 · /);
    expect(holdsTicket(place('x', 'X', { booked: true }))).toBe(true);
  });
});

describe('find in this trip', () => {
  const t = trip([place('a', 'Tōdai-ji Temple', { city: 'Nara' }), place('b', 'Ramen bar', { area: 'Shinjuku' }), place('c', 'Ramen later'), place('w', 'Ramen wish')],
    { '2027-03-11': ['b'], '2027-03-12': ['a'], '2027-03-16': ['c'] }, { wishlist: ['w'],
      bookings: [{ id: 'h', kind: 'hotel', title: 'Hotel Sora', ref: 'AB12', events: [{ type: 'checkin', date: '2027-03-11', time: '15:00', where: 'Hotel Sora' }, { type: 'checkout', date: '2027-03-13', time: '10:00', where: 'Hotel Sora' }] }] } as Partial<Trip>);
  const find = (q: string, today?: string) => findInTrip(t, simulateTrip(t), q, today).map((h) => h.name);
  it('EU11 ignores accents, hyphens and spaces, and needs every word', () => {
    for (const q of ['todaiji', 'Todai-ji', 'tōdai', 'temple nara']) expect(find(q)).toEqual(['Tōdai-ji Temple']);
    expect(find('ramen nara')).toEqual([]);
    expect(find('  ')).toEqual([]);
  });
  it('EU12 finds hotels by booking number, and says where a stop is', () => {
    expect(find('ab12')).toEqual(['Hotel Sora']);
    expect(findInTrip(t, simulateTrip(t), 'ramen').map((h) => h.when.split(' · ')[0])).toEqual(['Day 2', 'Day 7', 'Wishlist']);
  });
  it('EU13 during the trip, what is ahead comes first', () => { expect(find('ramen', '2027-03-14')).toEqual(['Ramen later', 'Ramen wish', 'Ramen bar']); });
});

describe('people and errors', () => {
  it('EU14 catches a near name, not only the same one', () => {
    expect(nameMatch('Kate', ' kate ')).toBe('same');
    for (const [a, b] of [['Kat', 'Kate'], ['Kate', 'Kat'], ['Kate K', 'Kate'], ['Rob', 'Robert']]) expect(nameMatch(a, b)).toBe('close');
    for (const [a, b] of [['Marta', 'Mia'], ['Al', 'Alex'], ['Kat Lee', 'Kat Wong'], ['', 'Kat'], ['Rose', 'Ross']]) expect(nameMatch(a, b)).toBeNull();
  });
  it('EU15 a lost connection reads the same in every browser', () => {
    for (const m of ['Failed to fetch', 'Load failed', 'NetworkError when attempting to fetch resource.']) expect(netText(new TypeError(m), "the search can't run")).toBe("No connection, so the search can't run. Try again when you're back online.");
    expect(isNetFail(new Error('Search is busy'))).toBe(false);
    expect(netText(new Error('Search is busy'))).toBe('Search is busy');
  });
});
