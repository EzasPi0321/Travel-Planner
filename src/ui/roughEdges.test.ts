// The smaller things the round 6 judge found: stop tags, the activity list, the no-key text (F8, F9, F13).
import { describe, expect, it } from 'vitest';
import { clock, mealTags } from './DayBlock';
import { activityLines } from '../collab/GroupSheet';
import { noKeyText } from '../features/suggest/IdeasPanel';
import { applyAll, diffTrips, envelope, startShared, type Member } from '../collab/changes';
import { movePlace } from '../plan/trip';
import { autoPlan, applyPlan } from '../plan/autoplan';
import { seedTrip } from '../data/seed';
import { CATALOGUE } from '../data/places';
import type { Place } from '../types';

const member = (id: string, name: string): Member => ({ id, name, color: '#000000', joinedAt: '2026-11-28T00:00:00Z' });
const row = (p: Place, start: number, end: number) => ({ place: p, start, end });

describe('rough edges', () => {
  it('RE1 a day offers at most one lunch and one dinner search, inside meal times', () => {
    const [a, b, c, d, e] = CATALOGUE;
    const lunchy = { ...d, meal: 'lunch' as const };
    // three stops end around lunch, one lunch place ends late at night
    const tags = mealTags([row(a, 600, 700), row(b, 700, 760), row(c, 760, 820), row(lunchy, 1260, 1319), row(e, 1100, 1150)]);
    expect([...tags.values()].filter((m) => m === 'lunch')).toHaveLength(1);
    expect([...tags.values()].filter((m) => m === 'dinner')).toHaveLength(1);
    expect(tags.get(lunchy.id)).toBeUndefined(); // 21:59 is no time for "Lunch nearby"
    expect(tags.get(e.id)).toBe('dinner');
    expect(clock(25 * 60 + 16)).toBe('01:16 (next day)');
    expect(clock(23 * 60 + 5)).toBe('23:05');
  });

  it('RE2 moving one stop reads as one move, never as "changed trip settings"', () => {
    const t0 = seedTrip();
    const ids = t0.places.slice(0, 3).map((p) => p.id);
    const t = { ...t0, days: { [t0.start]: ids }, wishlist: t0.wishlist.filter((x) => !ids.includes(x)), planned: true };
    let s = applyAll(startShared(t), [envelope('mia', { kind: 'join', member: member('mia', 'Mia') })]);
    s = applyAll(s, diffTrips(s.trip, movePlace(s.trip, ids[0], 'wish')).map((c) => envelope('mia', c)));
    const lines = activityLines(s).map((l) => l.text);
    expect(lines.some((x) => x.includes('settings'))).toBe(false);
    expect(lines[0]).toMatch(/^Mia moved .+ to the wishlist$/);
    // the same place moved twice is one place, not "2 places"
    s = applyAll(s, diffTrips(s.trip, movePlace(s.trip, ids[0], t0.start)).map((c) => envelope('mia', c)));
    expect(activityLines(s)[0].text).not.toContain('2 places');
  });

  it('RE3 with no Claude key, a friend is told to ask the host, and the host how to share one', () => {
    const t = seedTrip();
    const s = applyAll(startShared(t), [envelope('dan', { kind: 'join', member: member('dan', 'Dan') }), envelope('mia', { kind: 'join', member: member('mia', 'Mia') })]);
    expect(noKeyText({ state: s, me: { id: 'mia' } })).toContain('Ask Dan');
    expect(noKeyText({ state: s, me: { id: 'mia' } })).not.toContain('Settings');
    expect(noKeyText({ state: s, me: { id: 'dan' } })).toContain('ANTHROPIC_API_KEY');
    expect(noKeyText(null)).toContain('Settings');
  });

  it('RE4 one Auto-Plan is one line, and a hand move made just before it still shows (round 7: F13)', () => {
    const t = seedTrip();
    let s = applyAll(startShared(t), [envelope('mia', { kind: 'join', member: member('mia', 'Mia') })]);
    const hand = envelope('mia', { kind: 'move', id: t.places[0].id, to: t.start, index: 0 });
    s = applyAll(s, [{ ...hand, at: '2026-11-30T10:00:00.000Z' }]);
    const planned = applyPlan(s.trip, autoPlan(s.trip, 1), 1);
    s = applyAll(s, diffTrips(s.trip, planned).map((c) => ({ ...envelope('mia', c), at: '2026-11-30T10:05:00.000Z' })));
    const lines = activityLines(s).map((l) => l.text);
    expect(lines[0]).toBe('Mia ran Auto-Plan');
    expect(lines[1]).toMatch(/^Mia moved .+ to Day 1$/);
  });
});

