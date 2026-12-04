import { describe, expect, it } from 'vitest';
import { seedTrip } from '../../data/seed';
import { autoPlan, applyPlan } from '../../plan/autoplan';
import type { Trip } from '../../types';
import { itineraryHtml } from './printItinerary';

const planned = (): Trip => applyPlan(seedTrip(), autoPlan(seedTrip(), 1), 1);

describe('printable itinerary', () => {
  it('has the title, an at-a-glance row per day and a section per day', () => {
    const t = planned();
    const html = itineraryHtml(t, new Date('2026-12-04T00:00:00Z'));
    expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(html).toContain(`<h1>${t.name}</h1>`);
    const days = (html.match(/<section class=day>/g) ?? []).length;
    expect(days).toBeGreaterThan(0);
    expect((html.match(/<td class=n>/g) ?? []).length).toBe(days);
    expect(html).toContain('Day 1');
    expect(html).toContain('4 Dec 2026');
  });

  it('lists TO BOOK stops in the checklist, marks meal placeholders, and escapes names', () => {
    const t = planned();
    const day = Object.keys(t.days).find((d) => t.days[d].length)!;
    const first = t.places.find((p) => p.id === t.days[day][0])!;
    const extra = [
      { ...first, id: 'x-book', name: 'TO BOOK · Shinkansen <Kyoto> & back', fixed: undefined, open: undefined, close: undefined, dur: 10 },
      { ...first, id: 'x-lunch', name: 'Lunch', fixed: undefined, open: undefined, close: undefined, dur: 45 },
    ];
    const trip: Trip = { ...t, places: [...t.places, ...extra], days: { ...t.days, [day]: ['x-book', ...t.days[day], 'x-lunch'] }, dayLabels: { [day]: 'Kyoto & co' } };
    const html = itineraryHtml(trip);
    expect(html).toContain('<h2>Still to book</h2>');
    expect(html).toContain('Shinkansen &lt;Kyoto&gt; &amp; back');
    expect(html).not.toContain('<Kyoto>');
    expect(html).toContain('<span class=tag>TO BOOK</span>');
    expect(html).toMatch(/<tr class="meal">.*?Lunch/);
    expect(html).toContain('Kyoto &amp; co');
  });

  it('says who is on each flight in a group trip', () => {
    const t = planned();
    const day = Object.keys(t.days)[0];
    const flight = { id: 'f1', kind: 'flight' as const, title: 'SYD → HND', who: ['m2'], events: [{ type: 'arrive' as const, date: day, time: '07:00', where: 'Haneda (HND)' }] };
    const html = itineraryHtml({ ...t, bookings: [...t.bookings, flight] }, new Date(), { m1: 'Daniel', m2: 'Sami' });
    expect(html).toContain('✈ Land · Haneda (HND) · Sami');
    expect(html).toMatch(/SYD → HND<\/b>.* · Sami<\/li>/);
    expect(itineraryHtml({ ...t, bookings: [...t.bookings, flight] })).not.toContain('· Sami');
  });

  it('leaves out the checklist when nothing is marked to book', () => {
    expect(itineraryHtml(planned())).not.toContain('Still to book');
  });
});
