import { describe, expect, it } from 'vitest';
import { cityOffers } from './IdeasPanel';

describe('city offers', () => {
  it('CO1 offers the cities with the most stops first, never one already listed', () => {
    const places: { city?: string }[] = ['Kusatsu', 'Kusatsu', 'Osaka', 'Osaka', 'Osaka', 'Tokyo', undefined].map((city) => ({ city }));
    expect(cityOffers(places, ['tokyo'])).toEqual(['Osaka', 'Kusatsu']);
  });
});
