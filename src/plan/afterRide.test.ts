import { describe, expect, it } from 'vitest';
import { afterRide } from './schedule';
import { NO_LEG } from './geo';

describe('the leg after a booked ride', () => {
  it('AR1 a ride that covers the whole way leaves no leg and no fare', () => {
    expect(afterRide({ walk: false, mode: 'express', min: 150, yen: 5730, km: 180 }, 0)).toBe(NO_LEG);
  });
  it('AR2 a hop after a long ride is a local train with no long-distance fare', () => {
    expect(afterRide({ walk: false, mode: 'shinkansen', min: 120, yen: 14000, km: 400 }, 20)).toMatchObject({ mode: 'train', min: 20, yen: 0 });
  });
  it('AR3 a walk stays a walk', () => {
    expect(afterRide({ walk: true, mode: 'walk', min: 30, yen: 0, km: 2 }, 10)).toMatchObject({ mode: 'walk', min: 10, yen: 0 });
  });
});
