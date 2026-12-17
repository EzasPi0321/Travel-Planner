// A flight inside Japan (Haneda → Naha) is a hop on a day the stops plan: it must not cut the day or end the trip.
import { describe, expect, it } from 'vitest';
import type { Booking } from '../types';
import { dayWindow, DAY_END, DAY_START } from './schedule';
import { arrivals, flightFromForm } from '../ui/FlightsPane';

const HND = { lat: 35.5494, lng: 139.7798 };
const who = ['aki', 'ben'];
/** into Japan on 11 Mar and home on 2 Apr, both legs abroad at the far end */
const trip: Booking = {
  id: 'intl', kind: 'flight', title: 'SYD ⇄ HND', who, events: [
    { type: 'depart', date: '2027-03-10', time: '22:05', where: 'XX1 from Sydney (SYD)' },
    { type: 'arrive', date: '2027-03-11', time: '13:35', where: 'XX1 lands at Tokyo Haneda (HND)', pos: HND },
    { type: 'depart', date: '2027-04-02', time: '15:40', where: 'XX2 from Tokyo Haneda (HND)', pos: HND },
    { type: 'arrive', date: '2027-04-02', time: '23:15', where: 'XX2 lands at Sydney (SYD)' },
  ],
};
const form = (flightNo: string, from: string, to: string, date: string, dep: string, arr: string) =>
  flightFromForm({ flightNo, from, to, departDate: date, departTime: dep, arriveDate: date, arriveTime: arr, ref: '' });
const hops = [form('JL915', 'HND', 'OKA', '2027-03-16', '11:50', '14:45'), form('NU264', 'OKA', 'ITM', '2027-03-20', '11:35', '13:25')];

describe('a flight inside Japan', () => {
  it('DH1 both ends of a domestic leg are in Japan', () => {
    expect(hops[0].events.every((e) => !!e.pos)).toBe(true);
  });

  it('DH2 cuts nothing from its day, with or without "who" on the flights', () => {
    for (const bs of [[trip, ...hops], [{ ...trip, who: undefined }, ...hops]]) {
      for (const d of ['2027-03-16', '2027-03-20']) {
        const w = dayWindow(d, bs, DAY_START);
        expect(w, d).toMatchObject({ start: DAY_START, end: DAY_END });
        expect(w.away, d).toBeUndefined();
      }
    }
  });

  it('DH3 the landing in and the flight home still bound the trip', () => {
    const bs = [trip, ...hops];
    expect(dayWindow('2027-03-11', bs).start).toBe(13 * 60 + 35 + 105);
    expect(dayWindow('2027-04-02', bs).end).toBe(15 * 60 + 40 - 180);
    expect(dayWindow('2027-04-03', bs).away?.map((a) => a.why)).toEqual(['gone', 'gone']);
  });

  it('DH4 a trip with only domestic flights has no days before landing or after flying home', () => {
    const w = dayWindow('2027-03-15', hops, DAY_START);
    expect(w.notHere).toBeUndefined();
    expect(dayWindow('2027-03-21', hops, DAY_START).notHere).toBeUndefined();
  });

  it('DH5 "Who lands and leaves when" never calls a domestic flight a landing in Japan or the flight home', () => {
    const bs = [trip, ...hops.map((h) => ({ ...h, who: [...who, 'ying'] }))];
    expect(arrivals(bs, ['aki', 'ying'])).toEqual([
      { id: 'aki', lands: { date: '2027-03-11', time: '13:35' }, leaves: { date: '2027-04-02', time: '15:40' } },
      { id: 'ying', lands: undefined, leaves: undefined },
    ]);
  });
});
