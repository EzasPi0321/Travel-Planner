import { describe, expect, it } from 'vitest';
import { tripToIcs } from './ics';
import { seedTrip } from '../../data/seed';
import { autoPlan, applyPlan } from '../../plan/autoplan';

describe('calendar export', () => {
  const t = (() => { const s = seedTrip(); return applyPlan(s, autoPlan(s), 1); })();
  const ics = tripToIcs(t, new Date(Date.UTC(2026, 10, 28, 9, 0, 0)));
  it('has one event per planned stop, in Tokyo time', () => {
    const planned = Object.values(t.days).flat().length;
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(planned);
    expect(ics).toContain('DTSTART;TZID=Asia/Tokyo:20261207T103000');
    expect(ics).toContain('SUMMARY:teamLab Planets');
  });
  it('uses CRLF line ends, folds long lines and escapes commas', () => {
    expect(ics.split('\r\n').every((l) => l.length <= 75)).toBe(true);
    expect(ics).toMatch(/LOCATION:35\.\d+\\,139\.\d+/);
    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
    expect(ics).toContain('BEGIN:VTIMEZONE\r\nTZID:Asia/Tokyo');
  });
});
