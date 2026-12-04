// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { seedTrip } from '../../data/seed';
import { printItinerary } from './printItinerary';

afterEach(() => vi.restoreAllMocks());

describe('Save (.pdf)', () => {
  it('writes the itinerary into a tab of its own, which prints itself once loaded', () => {
    let written = '';
    const doc = { open: vi.fn(), write: (h: string) => { written += h; }, close: vi.fn() };
    vi.spyOn(window, 'open').mockReturnValue({ document: doc } as unknown as Window);
    printItinerary(seedTrip());
    expect(written).toContain('<h1>');
    expect(written).toContain('window.print()');
    expect(doc.close).toHaveBeenCalled();
    expect(document.querySelector('iframe')).toBeNull();
  });
  it('prints from a hidden frame when the browser blocks the new tab', () => {
    vi.spyOn(window, 'open').mockReturnValue(null);
    printItinerary(seedTrip());
    expect(document.querySelector('iframe')).not.toBeNull();
  });
});
