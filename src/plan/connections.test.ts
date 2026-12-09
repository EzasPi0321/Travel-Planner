import { describe, expect, it } from 'vitest';
import { airportOf, connections } from './connections';
import type { BookingEvent } from '../types';

const legs: BookingEvent[] = [
  { type: 'depart', date: '2027-03-10', time: '22:05', where: 'CZ302 from Sydney (SYD)' },
  { type: 'arrive', date: '2027-03-11', time: '05:05', where: 'CZ302 lands at CAN' },
  { type: 'depart', date: '2027-03-11', time: '08:50', where: 'CZ385 from CAN' },
  { type: 'arrive', date: '2027-03-11', time: '13:35', where: 'CZ385 lands at Tokyo Haneda (HND)' },
  { type: 'depart', date: '2027-04-02', time: '15:40', where: 'CZ386 from Tokyo Haneda (HND)' },
];

describe('connections', () => {
  it('CN1 reads the airport from either kind of leg', () => {
    expect(airportOf(legs[1])).toBe('CAN');
    expect(airportOf(legs[2])).toBe('CAN');
    expect(airportOf(legs[3])).toBe('HND');
    expect(airportOf({ type: 'checkin', where: 'Hotel' })).toBeNull();
  });

  it('CN2 a landing and the next flight out of the same airport that day become one change of planes', () => {
    const { byArrive, hidden } = connections(legs);
    expect(byArrive.get(1)).toEqual({ at: '05:05', leaves: '08:50', airport: 'CAN', flight: 'CZ385', wait: 225 });
    expect([...hidden]).toEqual([2]);
    // landing in Tokyo and flying home weeks later is not a connection
    expect(byArrive.has(3)).toBe(false);
  });
});

describe('connections in the exports', () => {
  it('CN3 the text and print itineraries show one "Change planes" line, not the flight out of CAN', async () => {
    const { seedTrip } = await import('../data/seed');
    const { formatTripItinerary } = await import('../features/export/routeExport');
    const { itineraryHtml } = await import('../features/export/printItinerary');
    const t = { ...seedTrip(), start: '2027-03-10', end: '2027-03-12', bookings: [{ id: 'cz', kind: 'flight' as const, title: 'SYD ⇄ HND', events: legs.slice(0, 4) }] };
    const md = formatTripItinerary(t);
    expect(md).toContain('05:05 Change planes at CAN · CZ385 leaves 08:50, 3h 45m later');
    expect(md).not.toContain('CZ385 from CAN');
    const html = itineraryHtml(t, new Date('2026-12-09'));
    expect(html).toContain('Change planes at CAN');
    expect(html).not.toContain('CZ385 from CAN');
  });
});
