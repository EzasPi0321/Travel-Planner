// Places from a screenshot or caption: what is sent, which map result is chosen, and what is added. No network.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CLAUDE_RELAY, relayRequestProblem } from './app';
import { seedTrip } from '../src/data/seed';
import { fitSize, MAX_CHARS } from '../src/ui/shrinkPicture';
import type { PlaceHit } from '../src/search/placesSearch';
import { alreadyIn, matchPlace, MAX_PLACES, onlyLinks, placeOnMap, readPost, sameName, toPlace, type Named } from '../src/features/suggest/fromPost';

const named = (over: Partial<Named> = {}): Named => ({ name: 'Gotokuji Temple', search: 'Gotokuji Temple', area: 'Setagaya', city: 'Tokyo', said: 'the lucky cats', manyBranches: false, minutes: 60, lat: 35.6486, lng: 139.6473, ...over });
const hit = (over: Partial<PlaceHit> = {}): PlaceHit => ({ id: 'h1', name: 'Gōtoku-ji', subtitle: 'Setagaya, Tokyo', lat: 35.6488, lng: 139.6474, source: 'google', ...over });

function stubAnswer(answer: unknown, stop_reason = 'end_turn') {
  const sent: Record<string, unknown>[] = [];
  vi.stubGlobal('fetch', async (_u: unknown, init: RequestInit) => {
    sent.push(JSON.parse(String(init.body)));
    return new Response(JSON.stringify({ id: 'm', type: 'message', role: 'assistant', model: 'claude-opus-5-6', content: [{ type: 'text', text: JSON.stringify(answer) }], stop_reason, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } }), { status: 200, headers: { 'content-type': 'application/json' } });
  });
  return sent;
}
afterEach(() => vi.unstubAllGlobals());

describe('places from a post', () => {
  it("FP1 the request holds the pictures and text, and the trip server's relay accepts it", async () => {
    const sent = stubAnswer({ places: [named(), named({ name: 'Gōtokuji temple' })] });
    const got = await readPost('k', ['/9j/4AAQ', '/9j/4AAR'], ' my caption ');
    expect(got.map((p) => p.name)).toEqual(['Gotokuji Temple']); // the same place twice is kept once
    const content = (sent[0].messages as { content: { type: string; text?: string }[] }[])[0].content;
    expect(content.map((c) => c.type)).toEqual(['image', 'image', 'text']);
    expect(content[2].text).toContain('my caption');
    expect(relayRequestProblem(sent[0], JSON.stringify(sent[0]).length)).toBeNull();
    expect(MAX_CHARS).toBeLessThanOrEqual(CLAUDE_RELAY.maxPictureChars);
  });

  it('FP2 a cut-off answer or a refusal is said in words, and no more than the most places are kept', async () => {
    stubAnswer({ places: [] }, 'max_tokens');
    await expect(readPost('k', [], 'x')).rejects.toThrow('could not be read');
    stubAnswer({ places: [] }, 'refusal');
    await expect(readPost('k', [], 'x')).rejects.toThrow('declined');
    stubAnswer({ places: Array.from({ length: 30 }, (_, i) => named({ name: `Shop ${String.fromCharCode(65 + i)}` })) });
    expect(await readPost('k', [], 'x')).toHaveLength(MAX_PLACES);
  });

  it('FP3 links alone are not sent; a caption with a link is fine', () => {
    for (const t of ['https://www.tiktok.com/@a/video/1', 'vm.tiktok.com/ZM1/ https://instagram.com/p/x/']) expect(onlyLinks(t)).toBe(true);
    for (const t of ['', 'Gotokuji https://instagram.com/p/x/', 'teamLab']) expect(onlyLinks(t)).toBe(false);
  });

  it('FP4 names match across accents, hyphens and "temple"', () => {
    expect(sameName('Sensō-ji Temple', 'Senso-ji')).toBe(true);
    expect(sameName('Senso-ji lit up at night', 'Sensoji Temple')).toBe(true);
    expect(sameName('豪徳寺', 'Gotokuji')).toBe(false);
    expect(sameName('Bar', 'Barneys Cafe')).toBe(false); // too short to call the same
    expect(sameName('Temple', 'Shrine')).toBe(false);
  });

  it('FP5 picks the right name nearby, else what stands at that spot, else asks, else says it is not found', () => {
    const away = hit({ id: 'osaka', lat: 34.7, lng: 135.5 });
    expect(matchPlace(named(), [away, hit()]).hit?.id).toBe('h1');
    expect(matchPlace(named(), [hit({ id: 'ja', name: '豪徳寺' })]).hit?.id).toBe('ja');
    expect(matchPlace(named(), [away])).toEqual({ options: [away] });
    expect(matchPlace(named(), [])).toEqual({});
  });

  it('FP6 a chain with no branch named is a choice, never picked for you', () => {
    const p = named({ name: 'Ichiran', search: 'Ichiran', manyBranches: true });
    const hits = ['Ichiran Shibuya', 'Ichiran Ueno', 'Some cafe'].map((name, i) => hit({ id: `i${i}`, name }));
    const m = matchPlace(p, hits);
    expect(m.hit).toBeUndefined();
    expect(m.options?.map((h) => h.name)).toEqual(['Ichiran Shibuya', 'Ichiran Ueno']);
    expect(toPlace({ id: 'x', name: 'Ichiran', area: '', city: 'Tokyo', said: '', minutes: 40, ...m })).toBeNull();
    expect(toPlace({ id: 'x', name: 'Ichiran', area: '', city: 'Tokyo', said: '', minutes: 40, ...m, hit: m.options![1] })?.name).toBe('Ichiran Ueno');
  });

  it("FP7 a refused Google key switches to the free search for the rest, one at a time, and every place keeps its order", async () => {
    const keys: (string | undefined)[] = [];
    let now = 0, most = 0;
    const search = async (_q: string, key?: string) => {
      keys.push(key); most = Math.max(most, ++now); await new Promise((r) => setTimeout(r, 2)); now--;
      return { hits: [hit()], note: key ? 'Google said no' : undefined };
    };
    const r = await placeOnMap(['A place', 'B place', 'C place'].map((name) => named({ name })), 'g', undefined, undefined, search, 0);
    expect(keys).toEqual(['g', undefined, undefined]);
    expect(most).toBe(1);
    expect(r.note).toBe('Google said no');
    expect(r.found.map((f) => f.name)).toEqual(['A place', 'B place', 'C place']);
  });

  it('FP8 one failed search leaves that place not found; all failing is an error', async () => {
    const list = [named({ name: 'Good' }), named({ name: 'Broken', search: 'Broken' })];
    const r = await placeOnMap(list, undefined, undefined, undefined, async (q) => { if (q.startsWith('Broken')) throw new Error('x'); return { hits: [hit()] }; }, 0);
    expect(r.found.map((f) => !!f.hit)).toEqual([true, false]);
    await expect(placeOnMap(list, undefined, undefined, undefined, async () => { throw new Error('x'); }, 0)).rejects.toThrow('map search');
  });

  it('FP9 says when the trip already has it and where, but not for a namesake across the country', () => {
    const base = seedTrip();
    const p = { id: 'p1', name: 'Gotokuji and the cats', lat: 35.6487, lng: 139.6474, dur: 60 };
    const trip = { ...base, places: [p], wishlist: [], days: { [base.start]: ['p1'] } };
    expect(alreadyIn(trip, { name: 'Gotokuji Temple', hit: hit() })).toEqual({ name: p.name, where: 'Day 1' });
    expect(alreadyIn({ ...trip, days: {}, wishlist: ['p1'] }, { name: 'Gotokuji Temple' })?.where).toBe('Wishlist');
    expect(alreadyIn(trip, { name: 'Gotokuji Temple', hit: hit({ lat: 34.7, lng: 135.5 }) })).toBeNull();
  });

  it("FP10 the stop gets the map's position and hours and a sensible length", () => {
    const f = { id: 'x', name: 'Gotokuji Temple', area: 'Setagaya', city: 'Tokyo', said: '', minutes: 5000, hit: hit({ open: '06:00', close: '17:00' }) };
    expect(toPlace(f)).toMatchObject({ name: 'Gotokuji Temple', area: 'Setagaya', city: 'Tokyo', lat: 35.6488, open: '06:00', close: '17:00', dur: 600, custom: true });
    expect(toPlace({ ...f, hit: undefined })).toBeNull();
  });

  it('FP11 a tall phone screenshot shrinks to 1568 on its long side; a small one is left alone', () => {
    expect(fitSize(1179, 2556)).toEqual({ w: 723, h: 1568 });
    expect(fitSize(600, 400)).toEqual({ w: 600, h: 400 });
  });
});
