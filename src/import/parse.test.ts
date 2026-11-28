import { describe, expect, it } from 'vitest';
import { parseEmail, findDates, findTimes, type ParsedFlight, type ParsedHotel } from './parse';
import * as E from './fixtures/emails';

const TODAY = new Date(Date.UTC(2026, 10, 28)); // 28 Nov 2026
const flight = (t: string) => parseEmail(t, TODAY).bookings.find((b) => b.kind === 'flight') as ParsedFlight;
const hotel = (t: string) => parseEmail(t, TODAY).bookings.find((b) => b.kind === 'hotel') as ParsedHotel;
const src = (t: string, f: { source?: [number, number] }) => (f.source ? t.slice(f.source[0], f.source[1]) : '');

describe('dates and times', () => {
  it('reads the formats people write', () => {
    expect(findDates('Mon 7 Dec 2026', 2026)[0].value).toBe('2026-12-07');
    expect(findDates('December 3, 2026', 2026)[0].value).toBe('2026-12-03');
    expect(findDates('3rd December 2026', 2026)[0].value).toBe('2026-12-03');
    expect(findDates('2026-12-07', 2026)[0].value).toBe('2026-12-07');
    expect(findDates('08DEC', 2026)[0]).toMatchObject({ value: '2026-12-08', sure: false });
  });
  it('rejects impossible dates and times', () => {
    expect(findDates('31 Feb 2026', 2026)).toHaveLength(0);
    expect(findTimes('25:10 and 13:00 PM')).toHaveLength(0);
    expect(findTimes('11:45 AM, 12:05 am, 4:20 PM').map((t) => t.value)).toEqual(['11:45', '00:05', '16:20']);
  });
});

describe('flight emails', () => {
  it('reads an outbound and return pair (Southern Cross style)', () => {
    const f = flight(E.FLIGHT_SOUTHERN_CROSS);
    expect(f.ref?.value).toBe('K7QX2M');
    expect(f.legs).toHaveLength(2);
    expect(f.legs[0]).toMatchObject({
      flightNo: { value: 'SX 121' }, from: { value: 'SYD' }, to: { value: 'HND' },
      depart: { value: { date: '2026-12-06', time: '21:30' }, sure: true },
      arrive: { value: { date: '2026-12-07', time: '06:15' }, sure: true },
    });
    expect(f.legs[1]).toMatchObject({ flightNo: { value: 'SX 122' }, from: { value: 'HND' }, to: { value: 'SYD' }, depart: { value: { date: '2026-12-10', time: '22:05' } } });
    expect(f.price?.value).toBe('AUD 2,184.60');
  });

  it('reads US wording with 12-hour times and dates on other lines', () => {
    const f = flight(E.FLIGHT_US_STYLE);
    expect(f.ref?.value).toBe('PQ8T4L');
    expect(f.legs.map((l) => [l.flightNo.value, l.from.value, l.to.value])).toEqual([['PC 7', 'LAX', 'NRT'], ['PC 8', 'NRT', 'LAX']]);
    expect(f.legs[0].depart.value).toEqual({ date: '2026-12-02', time: '11:45' });
    expect(f.legs[0].arrive.value).toEqual({ date: '2026-12-03', time: '16:20' });
    expect(f.legs[1].depart.value).toEqual({ date: '2026-12-12', time: '18:10' });
  });

  it('reads a ticket receipt and marks guessed years as unsure', () => {
    const r = parseEmail(E.FLIGHT_GDS_STYLE, TODAY);
    const f = r.bookings[0] as ParsedFlight;
    expect(f.ref?.value).toBe('QWE7RT');
    expect(f.legs.map((l) => `${l.flightNo.value} ${l.from.value}-${l.to.value} ${l.depart.value.date} ${l.depart.value.time}`))
      .toEqual(['ZX 33 HND-ITM 2026-12-08 08:15', 'ZX 46 KIX-HND 2026-12-10 19:40']);
    expect(f.legs.every((l) => l.depart.sure === false)).toBe(true);
    expect(r.notes.join(' ')).toMatch(/year was guessed/);
  });

  it('points every field at the text it came from', () => {
    const f = flight(E.FLIGHT_SOUTHERN_CROSS);
    expect(src(E.FLIGHT_SOUTHERN_CROSS, f.ref!)).toBe('K7QX2M');
    expect(src(E.FLIGHT_SOUTHERN_CROSS, f.legs[0].flightNo)).toBe('SX 121');
    expect(src(E.FLIGHT_SOUTHERN_CROSS, f.legs[0].to)).toBe('HND');
    expect(src(E.FLIGHT_SOUTHERN_CROSS, f.legs[0].arrive)).toBe('Mon 7 Dec 2026, 06:15');
  });
});

describe('hotel emails', () => {
  it('reads a hotel confirmation', () => {
    const h = hotel(E.HOTEL_KIRI);
    expect(h.name.value).toBe('Hotel Kiri Tokyo Station');
    expect(h.ref?.value).toBe('58821947');
    expect(h.checkIn.value).toEqual({ date: '2026-12-07', time: '15:00' });
    expect(h.checkOut.value).toEqual({ date: '2026-12-10', time: '11:00' });
    expect(h.price?.value).toBe('JPY 96,600');
  });
  it('reads a booking-site confirmation with time ranges', () => {
    const h = hotel(E.HOTEL_BOOKING_SITE);
    expect(h.name).toMatchObject({ value: 'Ryokan Asakusa Hana', sure: true });
    expect(h.ref?.value).toBe('4410.228.931');
    expect(h.checkIn.value).toEqual({ date: '2026-12-08', time: '15:00' });
    expect(h.checkOut.value).toEqual({ date: '2026-12-11', time: '10:00' });
    expect(h.price?.value).toBe('¥ 84,000');
  });
});

describe('emails written differently (core challenge S2 to S4)', () => {
  it('reads an e-ticket with colons', () => {
    const t = `Your e-ticket\nFlight: JL 5\nDeparture: 12 December 2026 at 10:05, Tokyo Haneda (HND)\nArrival: 12 December 2026 at 22:30, Sydney (SYD)\nBooking reference: ABC123`;
    const f = flight(t);
    expect(f.ref?.value).toBe('ABC123');
    expect(f.legs.map((l) => `${l.flightNo.value} ${l.from.value}>${l.to.value} ${l.depart.value.time} ${l.arrive.value.time}`)).toEqual(['JL 5 HND>SYD 10:05 22:30']);
  });
  it('reads a hotel email whose dates have no year, and marks them unsure', () => {
    const r = parseEmail(`Your reservation at Shinjuku Granbell Hotel is confirmed\nCheck-in: Mon, Dec 7\nCheck-out: Thu, Dec 10\nConfirmation code: HMX55`, TODAY);
    const h = r.bookings[0] as ParsedHotel;
    expect(h.name.value).toBe('Shinjuku Granbell Hotel');
    expect(h.checkIn.value.date).toBe('2026-12-07');
    expect(h.checkOut.value.date).toBe('2026-12-10');
    expect(h.checkIn.sure).toBe(false);
  });
  it('rolls a yearless date into next year when it has already passed', () => {
    const h = hotel(`Booking at Hotel Uni\nCheck-in: 3 Jan\nCheck-out: 5 Jan`);
    expect(h.checkIn.value.date).toBe('2027-01-03');
  });
  it('never runs a hotel name across a line break', () => {
    const h = hotel(`Booking at Hotel Sakura\nCheck-in date: 2026-12-07\nCheck-out date: 2026-12-10\nReservation number: 77881`);
    expect(h.name.value).toBe('Hotel Sakura');
    expect(h.ref?.value).toBe('77881');
  });
});

describe('hotel names (review round 1, F3)', () => {
  it('keeps the words after "Hotel" in a name', () => {
    const t = `Subject: Your stay is confirmed - Sakura Hotel Jimbocho\n\nThanks for booking Sakura Hotel Jimbocho.\nConfirmation code: SKR88812\nCheck-in: Friday, December 11, 2026 after 3:00 PM\nCheck-out: Monday, December 14, 2026 before 10:00 AM`;
    const h = hotel(t);
    expect(h.name.value).toBe('Sakura Hotel Jimbocho');
    expect([h.checkIn.value, h.checkOut.value]).toEqual([{ date: '2026-12-11', time: '15:00' }, { date: '2026-12-14', time: '10:00' }]);
  });
});

describe('control', () => {
  it('finds nothing in a newsletter and says so', () => {
    const r = parseEmail(E.NEWSLETTER, TODAY);
    expect(r.bookings).toHaveLength(0);
    expect(r.notes[0]).toMatch(/No flight or hotel booking found/);
  });
  it('finds nothing in an empty or huge paste', () => {
    expect(parseEmail('', TODAY).bookings).toHaveLength(0);
    expect(parseEmail('x'.repeat(60_000), TODAY).notes[0]).toMatch(/too long/);
  });
});
