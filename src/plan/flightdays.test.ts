// A flight from Sydney via Guangzhou: the day you leave home shows the flight and has nothing to plan in Japan.
import { describe, expect, it } from 'vitest';
import { dayWindow } from './schedule';
import { autoPlan, checkPlan } from './autoplan';
import { seedTrip } from '../data/seed';
import type { Booking } from '../types';

const HND = { lat: 35.5494, lng: 139.7798 };
const ITM = { lat: 34.7855, lng: 135.4382 };
// like the owner's booking: only the Haneda legs have a position; Sydney and Guangzhou do not
const trip: Booking = { id: 'cz', kind: 'flight', title: 'SYD ⇄ CAN', events: [
  { type: 'depart', date: '2027-03-10', time: '22:05', where: 'CZ302 from Sydney (SYD)' },
  { type: 'arrive', date: '2027-03-11', time: '05:05', where: 'CZ302 lands at CAN' },
  { type: 'depart', date: '2027-03-11', time: '08:50', where: 'CZ385 from CAN' },
  { type: 'arrive', date: '2027-03-11', time: '13:35', where: 'CZ385 lands at Tokyo Haneda (HND)', pos: HND },
  { type: 'depart', date: '2027-04-02', time: '15:40', where: 'CZ386 from Tokyo Haneda (HND)', pos: HND },
  { type: 'arrive', date: '2027-04-03', time: '09:25', where: 'CZ325 lands at Sydney (SYD)' },
] };

describe('the day you leave home', () => {
  it('FD1 the days before you land in Japan have no time to plan; the landing day starts after you land', () => {
    expect(dayWindow('2027-03-10', [trip])).toMatchObject({ notHere: 'before' });
    expect(dayWindow('2027-03-10', [trip]).end - dayWindow('2027-03-10', [trip]).start).toBe(0);
    expect(dayWindow('2027-03-11', [trip]).start).toBe(13 * 60 + 35 + 105);
    expect(dayWindow('2027-04-02', [trip]).end).toBe(15 * 60 + 40 - 180);
  });

  it('FD2 Auto-Plan puts nothing on the day you fly out of Sydney, and every rule holds', () => {
    const s = seedTrip();
    const t = { ...s, start: '2027-03-10', end: '2027-03-14', bookings: [trip] };
    const r = autoPlan(t, 1);
    expect(r.days['2027-03-10'] ?? []).toEqual([]);
    expect(checkPlan(t, r, 1)).toEqual([]);
  });

  it('FD3 a domestic flight mid-trip (Tokyo to Osaka) does not empty the days before it', () => {
    const hop: Booking = { id: 'jl', kind: 'flight', title: 'HND-ITM', events: [
      { type: 'depart', date: '2027-03-13', time: '09:00', where: 'HND', pos: HND },
      { type: 'arrive', date: '2027-03-13', time: '10:10', where: 'ITM', pos: ITM }] };
    expect(dayWindow('2027-03-12', [hop]).notHere).toBeUndefined();
  });
});
