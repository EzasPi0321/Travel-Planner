// Flying between hotels (Tokyo to Okinawa and back): no ride from last night's hotel is worked out, since no train goes there.
import { describe, expect, it } from 'vitest';
import type { Booking, Trip } from '../types';
import { dayEndpoints } from './schedule';

const stay = (id: string, title: string, inD: string, outD: string, pos: { lat: number; lng: number }): Booking => ({
  id, kind: 'hotel', title, events: [
    { type: 'checkin', date: inD, time: '15:00', where: title, pos },
    { type: 'checkout', date: outD, time: '11:00', where: title, pos },
  ],
});
const TOKYO = { lat: 35.6962, lng: 139.7037 }, NAHA = { lat: 26.2148, lng: 127.6853 }, OSAKA = { lat: 34.6671, lng: 135.5049 }, KYOTO = { lat: 35.0086, lng: 135.7594 };
const trip = (bookings: Booking[]) => ({ bookings } as Pick<Trip, 'base' | 'dayBases' | 'bookings'>);

describe('flying between hotels', () => {
  const t = trip([
    stay('a', 'Tokyo hotel', '2027-03-11', '2027-03-16', TOKYO),
    stay('b', 'Naha hotel', '2027-03-16', '2027-03-20', NAHA),
    stay('c', 'Osaka hotel', '2027-03-20', '2027-03-24', OSAKA),
    stay('d', 'Kyoto hotel', '2027-03-24', '2027-03-28', KYOTO),
  ]);
  it('F1 the day you fly to Okinawa starts at its first stop and ends at the new hotel, with no ride there first', () => {
    const ep = dayEndpoints(t, '2027-03-16');
    expect(ep.start).toBeNull();
    expect(ep.via).toBeUndefined();
    expect(ep.end?.name).toBe('Naha hotel');
  });
  it('F2 the day you fly back from Okinawa does the same', () => {
    const ep = dayEndpoints(t, '2027-03-20');
    expect(ep.start).toBeNull();
    expect(ep.via).toBeUndefined();
    expect(ep.end?.name).toBe('Osaka hotel');
  });
  it('F3 a move by train still rides to the new hotel first, and other days start at the hotel', () => {
    const ep = dayEndpoints(t, '2027-03-24');
    expect(ep.start?.name).toBe('Osaka hotel');
    expect(ep.via).toBeUndefined(); // Osaka to Kyoto is under 100 km
    expect(dayEndpoints(t, '2027-03-18').start?.name).toBe('Naha hotel');
    expect(dayEndpoints(t, '2027-03-13').start?.name).toBe('Tokyo hotel');
    const far = trip([stay('a', 'Tokyo hotel', '2027-03-11', '2027-03-16', TOKYO), stay('d', 'Kyoto hotel', '2027-03-16', '2027-03-20', KYOTO)]);
    expect(dayEndpoints(far, '2027-03-16').via?.name).toBe('Kyoto hotel');
    expect(dayEndpoints(far, '2027-03-16').start?.name).toBe('Tokyo hotel');
  });
  it('F4 a move day with its own booked ride there starts at the old hotel and rides with the booking, not before it', () => {
    const far = { ...trip([stay('a', 'Tokyo hotel', '2027-03-11', '2027-03-16', TOKYO), stay('d', 'Kyoto hotel', '2027-03-16', '2027-03-20', KYOTO)]),
      days: { '2027-03-16': ['shink'] },
      places: [{ id: 'shink', name: 'Shinkansen Tokyo → Kyoto (09:00, 2h15)', lat: 35.68, lng: 139.77, dur: 10, reservation: { kind: 'ride' as const, status: 'todo' as const } }] };
    const ep = dayEndpoints(far, '2027-03-16');
    expect(ep.via).toBeUndefined();
    expect(ep.start?.name).toBe('Tokyo hotel');
    expect(ep.end?.name).toBe('Kyoto hotel');
  });
});
