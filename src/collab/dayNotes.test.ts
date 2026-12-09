// A note for a whole day, shared with the group.
import { describe, expect, it } from 'vitest';
import { applyAll, diffTrips, envelope, startShared, type Member } from './changes';
import { checkChange } from './schema';
import { setDayNote, shiftTripDates, swapDays } from '../plan/trip';
import { seedTrip } from '../data/seed';
import { formatTripItinerary } from '../features/export/routeExport';

const member = (id: string): Member => ({ id, name: id, color: '#000000', joinedAt: '2026-11-28T00:00:00Z' });
const nextDay = (d: string, n = 1) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);

describe('day notes', () => {
  it('DN1 a note keeps its lines, is trimmed and capped, and a blank note clears it', () => {
    const t = seedTrip();
    const noted = setDayNote(t, t.start, '  Collect JR pass\r\n\r\n\r\n\r\nCash for onsen  ');
    expect(noted.dayNotes).toEqual({ [t.start]: 'Collect JR pass\n\nCash for onsen' });
    expect(setDayNote(t, t.start, 'x'.repeat(2000)).dayNotes?.[t.start]).toHaveLength(1000);
    expect(setDayNote(noted, t.start, '  \n ').dayNotes).toBeUndefined();
  });

  it('DN2 two friends writing notes on different days both keep theirs, and the server accepts them', () => {
    const base = seedTrip();
    const d2 = nextDay(base.start);
    const s0 = applyAll(startShared(base), ['dan', 'mia'].map((id) => envelope(id, { kind: 'join', member: member(id) })));
    const dan = diffTrips(s0.trip, setDayNote(s0.trip, base.start, 'Meet in lobby 8:00')).map((c) => envelope('dan', c));
    const mia = diffTrips(s0.trip, setDayNote(s0.trip, d2, 'Bring the Suica')).map((c) => envelope('mia', c));
    for (const e of [...dan, ...mia]) expect(checkChange(e.change)).toBeTruthy();
    const s = applyAll(s0, [...dan, ...mia]);
    expect(s.trip.dayNotes).toEqual({ [base.start]: 'Meet in lobby 8:00', [d2]: 'Bring the Suica' });
    const off = diffTrips(s.trip, setDayNote(s.trip, base.start, '')).map((c) => envelope('dan', c));
    expect(off).toEqual([expect.objectContaining({ change: { kind: 'dayNote', date: base.start, note: null } })]);
    expect(applyAll(s, off).trip.dayNotes).toEqual({ [d2]: 'Bring the Suica' });
  });

  it('DN3 a note moves with its day when days are swapped or the trip shifts', () => {
    const t0 = seedTrip();
    const d2 = nextDay(t0.start);
    const t = setDayNote(t0, t0.start, 'Kyoto tickets');
    expect(swapDays(t, t0.start, d2).dayNotes).toEqual({ [d2]: 'Kyoto tickets' });
    expect(shiftTripDates(t, nextDay(t.start, 2), nextDay(t.end, 2)).dayNotes).toEqual({ [nextDay(t.start, 2)]: 'Kyoto tickets' });
  });

  it('DN4 the itinerary text shows the note under its day', () => {
    const t = setDayNote(seedTrip(), seedTrip().start, 'Collect JR pass\nCash for onsen');
    const text = formatTripItinerary(t);
    expect(text).toMatch(/## Day 1[^\n]*\n> Note: Collect JR pass\n> Cash for onsen/);
  });

  it('DN5 an over-long note is refused by the server rules', () => {
    expect(checkChange({ kind: 'dayNote', date: '2026-12-01', note: 'x'.repeat(1001) })).toBeFalsy();
  });
});
