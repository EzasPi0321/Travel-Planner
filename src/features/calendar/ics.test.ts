import { describe, expect, it } from 'vitest';
import { tripToIcs } from './ics';
import { seedTrip } from '../../data/seed';
import { autoPlan, applyPlan } from '../../plan/autoplan';

describe('calendar export', () => {
  const t = (() => { const s = seedTrip(); return applyPlan(s, autoPlan(s), 1); })();
  const ics = tripToIcs(t, new Date(Date.UTC(2026, 10, 28, 9, 0, 0)));
  it('has one event per planned stop and per planner lunch break, in Tokyo time', () => {
    const planned = Object.values(t.days).flat().length;
    const lunches = (ics.match(/SUMMARY:Lunch break/g) ?? []).length;
    expect(lunches).toBeGreaterThan(0);
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(planned + lunches);
    expect(ics).toContain('DTSTART;TZID=Asia/Tokyo:20261207T103000');
    expect(ics).toContain('SUMMARY:teamLab Planets');
  });
  it('lists every flight, abroad ones in their own clock time', () => {
    const f = { ...t, bookings: [{ id: 'f', kind: 'flight' as const, title: 'CZ302', events: [
      { type: 'depart' as const, date: '2026-12-06', time: '22:05', where: 'CZ302 from Sydney (SYD)' },
      { type: 'arrive' as const, date: '2026-12-07', time: '13:35', where: 'CZ385 lands at Tokyo Haneda (HND)', pos: { lat: 35.55, lng: 139.78 } }] }] };
    const out = tripToIcs(f, new Date(Date.UTC(2026, 10, 28)));
    expect(out).toContain('DTSTART:20261206T220500');
    expect(out).toContain('DTSTART;TZID=Asia/Tokyo:20261207T133500');
  });
  it('uses CRLF line ends, folds long lines and escapes commas', () => {
    expect(ics.split('\r\n').every((l) => l.length <= 75)).toBe(true);
    expect(ics).toMatch(/LOCATION:35\.\d+\\,139\.\d+/);
    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
    expect(ics).toContain('BEGIN:VTIMEZONE\r\nTZID:Asia/Tokyo');
  });
});
