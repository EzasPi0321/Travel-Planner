import { describe, expect, it } from 'vitest';
import { bookingTitle, routeTitle } from './toBookings';
import type { Booking } from '../types';

const leg = (from: string, to: string, depart: string, arrive: string) => ({ from, to, depart, arrive });

describe('flight titles', () => {
  it('names a round trip after where you stay, not the connection', () => {
    expect(routeTitle([
      leg('SYD', 'CAN', '2027-03-10T22:05', '2027-03-11T05:05'),
      leg('CAN', 'HND', '2027-03-11T08:50', '2027-03-11T13:35'),
      leg('HND', 'CAN', '2027-04-02T15:40', '2027-04-02T19:30'),
      leg('CAN', 'SYD', '2027-04-02T21:00', '2027-04-03T09:00'),
    ])).toBe('SYD ⇄ HND');
  });
  it('shows a one-way trip with its stops', () => {
    expect(routeTitle([leg('SYD', 'CAN', '2027-03-10T22:05', '2027-03-11T05:05'), leg('CAN', 'HND', '2027-03-11T08:50', '2027-03-11T13:35')])).toBe('SYD → CAN → HND');
  });
  it('renames a round trip saved under its connection', () => {
    const b: Booking = { id: 'b1', kind: 'flight', title: 'SYD ⇄ CAN', events: [
      { type: 'depart', date: '2027-03-10', time: '22:05', where: 'CZ302 from Sydney (SYD)' },
      { type: 'arrive', date: '2027-03-11', time: '05:05', where: 'CZ302 lands at CAN' },
      { type: 'depart', date: '2027-03-11', time: '08:50', where: 'CZ385 from CAN' },
      { type: 'arrive', date: '2027-03-11', time: '13:35', where: 'CZ385 lands at Tokyo Haneda (HND)' },
      { type: 'depart', date: '2027-04-02', time: '15:40', where: 'CZ386 from Tokyo Haneda (HND)' },
      { type: 'arrive', date: '2027-04-02', time: '19:30', where: 'CZ386 lands at CAN' },
      { type: 'depart', date: '2027-04-02', time: '21:00', where: 'CZ301 from CAN' },
      { type: 'arrive', date: '2027-04-03', time: '09:00', where: 'CZ301 lands at Sydney (SYD)' },
    ] };
    expect(bookingTitle(b)).toBe('SYD ⇄ HND');
  });
});
