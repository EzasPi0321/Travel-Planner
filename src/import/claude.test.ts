import { describe, expect, it } from 'vitest';
import { fromAi, type AiOutput } from './claude';
import { HOTEL_KIRI } from './fixtures/emails';

describe('Claude reader mapping (no network)', () => {
  const out: AiOutput = {
    flights: [],
    hotels: [{
      name: { value: 'Hotel Kiri Tokyo Station', quote: 'Hotel Kiri Tokyo Station', sure: true },
      ref: { value: '58821947', quote: '58821947', sure: true },
      price: null,
      checkIn: { date: '2026-12-07', time: '15:00', quote: 'Mon 7 Dec 2026 from 15:00', sure: true },
      checkOut: { date: '2026-12-10', time: '11:00', quote: 'this text is not in the email', sure: true },
    }],
    notes: [],
  };
  it('maps fields and locates quotes for highlighting', () => {
    const r = fromAi(HOTEL_KIRI, out);
    const h = r.bookings[0];
    expect(h.kind).toBe('hotel');
    if (h.kind !== 'hotel') return;
    expect(HOTEL_KIRI.slice(...h.checkIn.source!)).toBe('Mon 7 Dec 2026 from 15:00');
    expect(h.checkOut.source).toBeUndefined(); // a made-up quote gets no highlight
  });
  it('marks a malformed date unsure so it must be fixed before adding', () => {
    const bad = { ...out, hotels: [{ ...out.hotels[0], checkIn: { ...out.hotels[0].checkIn, date: '7/12/26' } }] };
    const h = fromAi(HOTEL_KIRI, bad).bookings[0];
    expect(h.kind === 'hotel' && h.checkIn.sure).toBe(false);
  });
  it('an empty answer adds nothing and says so', () => {
    expect(fromAi('hi', { flights: [], hotels: [], notes: [] }).notes[0]).toMatch(/Nothing was added/);
  });
});
