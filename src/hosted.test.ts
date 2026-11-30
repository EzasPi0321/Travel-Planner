// A new browser on a shared copy starts empty, never with the Tokyo sample (owner report after round 6).
import { describe, expect, it } from 'vitest';
import { servedByTripServer } from './hosted';

describe('shared copy', () => {
  it('H1 the trip server (any port, and https with no port) is a shared copy; the dev and preview servers are not', () => {
    expect(servedByTripServer({ port: '8787' })).toBe(true);
    expect(servedByTripServer({ port: '' })).toBe(true); // https://<name>.ngrok-free.app
    expect(servedByTripServer({ port: '5173' })).toBe(false);
    expect(servedByTripServer({ port: '4179' })).toBe(false);
  });
});
