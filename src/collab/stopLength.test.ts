import { describe, expect, it } from 'vitest';
import { placeSchema } from './schema';

const base = { id: 'p1', name: 'Ramen', lat: 35.6, lng: 139.7 };

describe('stop length on the server', () => {
  it('refuses a stop shorter than 5 minutes', () => {
    expect(placeSchema.safeParse({ ...base, dur: 0 }).success).toBe(false);
    expect(placeSchema.safeParse({ ...base, dur: 4 }).success).toBe(false);
  });
  it('accepts 5 minutes up to a whole day', () => {
    expect(placeSchema.safeParse({ ...base, dur: 5 }).success).toBe(true);
    expect(placeSchema.safeParse({ ...base, dur: 24 * 60 }).success).toBe(true);
    expect(placeSchema.safeParse({ ...base, dur: 24 * 60 + 1 }).success).toBe(false);
  });
});
