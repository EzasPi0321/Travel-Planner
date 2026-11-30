// Ideas for your cities: what is kept, what is dropped, and how passing on an idea steers the next ones.
import { describe, expect, it } from 'vitest';
import { acceptIdeas, avoidedKinds, ideasPrompt, NOT_MY_KIND, type IdeasAnswer } from './cityIdeas';
import { seedTrip } from '../../data/seed';
import { applyAll, diffTrips, envelope, startShared } from '../../collab/changes';
import { checkChange } from '../../collab/schema';
import type { Trip } from '../../types';

type Raw = IdeasAnswer['ideas'][number];
const idea = (over: Partial<Raw>): Raw => ({
  name: 'Fushimi Inari Taisha', city: 'Kyoto', area: 'Fushimi', lat: 34.9671, lng: 135.7727, minutes: 120,
  open: '', close: '', kind: 'temple or shrine', why: 'Thousands of red gates up a forested hill.', dateNote: '', ...over,
});
const trip = (over: Partial<Trip> = {}): Trip => ({ ...seedTrip(), cities: ['Kyoto'], ...over });

describe('ideas for your cities', () => {
  it('I1 a place passed on, or already in the trip, is never suggested again, under any capitalisation', () => {
    const t = trip({ notInterested: [{ name: 'Kinkaku-ji', city: 'Kyoto', kind: 'temple or shrine', reason: 'Been before' }] });
    const inTrip = t.places[0];
    const out = acceptIdeas(t, { ideas: [
      idea({ name: 'KINKAKU-JI ', lat: 35.0394, lng: 135.7292 }),
      idea({ name: inTrip.name.toUpperCase(), lat: inTrip.lat + 0.05, lng: inTrip.lng }),
      idea({}),
    ] });
    expect(out.map((x) => x.place.name)).toEqual(['Fushimi Inari Taisha']);
  });

  it('I2 a kind passed on as "not my kind of thing", or passed on twice, is left out from then on', () => {
    expect(avoidedKinds([{ name: 'A', kind: 'nightlife', reason: NOT_MY_KIND }])).toEqual(['nightlife']);
    expect(avoidedKinds([{ name: 'A', kind: 'shopping', reason: 'Too far' }])).toEqual([]);
    expect(avoidedKinds([{ name: 'A', kind: 'shopping', reason: 'Too far' }, { name: 'B', kind: 'shopping', reason: 'Been before' }])).toEqual(['shopping']);
    const t = trip({ notInterested: [{ name: 'Pontocho bars', city: 'Kyoto', kind: 'nightlife', reason: NOT_MY_KIND }] });
    const out = acceptIdeas(t, { ideas: [idea({ name: 'Gion bar crawl', kind: 'nightlife', lat: 35.0037, lng: 135.7756 }), idea({})] });
    expect(out.map((x) => x.kind)).toEqual(['temple or shrine']);
    const prompt = ideasPrompt(t);
    expect(prompt).toContain('Pontocho bars');
    expect(prompt).toContain('suggest none of these kinds: nightlife');
    expect(prompt).toContain(`${t.start} to ${t.end}`);
    expect(prompt).toContain('Cities: Kyoto');
  });

  it('I3 only places the planner can use are kept: real coordinates, real hours, one per spot', () => {
    const out = acceptIdeas(trip(), { ideas: [
      idea({ name: 'Nowhere', lat: 123, lng: 500 }),
      idea({ name: 'Late bar', kind: 'nightlife', lat: 35.01, lng: 135.77, open: '18:00', close: '02:00' }),
      idea({ name: 'Backwards hours', kind: 'museum or gallery', lat: 35.02, lng: 135.76, open: '17:00', close: '09:00' }),
      idea({}),
      idea({ name: 'Fushimi Inari (same gate)', lat: 34.9672, lng: 135.7727 }),
      idea({ name: 'x'.repeat(200), kind: 'viewpoint', lat: 35.03, lng: 135.78, minutes: 9999 }),
    ] });
    expect(out.map((x) => x.place.name.slice(0, 10))).toEqual(['Late bar', 'Fushimi In', 'x'.repeat(10)]);
    expect(out[0].place.close).toBe('23:59');
    expect(out[2].place.name).toHaveLength(120);
    expect(out[2].place.dur).toBe(600);
  });

  it('I4 in a group, cities and passed-on ideas travel as a trip change and pass the server rules', () => {
    const a = seedTrip();
    const b: Trip = { ...a, cities: ['Kyoto', 'Osaka'], notInterested: [{ name: 'Pontocho bars', city: 'Kyoto', kind: 'nightlife', reason: NOT_MY_KIND }] };
    const cs = diffTrips(a, b);
    expect(cs.every((c) => checkChange(c))).toBe(true);
    const s = applyAll(startShared(a), [envelope('aki', { kind: 'join', member: { id: 'aki', name: 'Aki', color: '#000000', joinedAt: '' } }), ...cs.map((c) => envelope('aki', c))]);
    expect(s.trip.cities).toEqual(['Kyoto', 'Osaka']);
    expect(s.trip.notInterested?.[0].name).toBe('Pontocho bars');
  });
});
