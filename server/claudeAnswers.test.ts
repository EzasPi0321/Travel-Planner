// What the Claude features send and what they do with a bad answer, with the network stubbed.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { relayRequestProblem } from './app';
import { seedTrip } from '../src/data/seed';
import { aiCityIdeas } from '../src/features/suggest/cityIdeas';
import { aiPlaceSuggestions } from '../src/features/suggest/placeSuggest';
import { aiReader } from '../src/import/claude';
import { aiHotelSuggestions } from '../src/import/hotelAdvisor';

/** Answers every request with this text and stop reason, and returns the request bodies sent. */
function stubAnswer(text: string, stop_reason = 'end_turn') {
  const sent: Record<string, unknown>[] = [];
  vi.stubGlobal('fetch', async (_url: unknown, init: RequestInit) => {
    sent.push(JSON.parse(String(init.body)));
    return new Response(JSON.stringify({
      id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-6', content: [{ type: 'text', text }],
      stop_reason, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 },
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  });
  return sent;
}
afterEach(() => vi.unstubAllGlobals());

const trip = { ...seedTrip(), cities: ['Tokyo'] };
const hotel = { recommendations: [{ city: 'Tokyo', area: 'Ueno', hotelNameOrQuery: 'Hotel Ueno', why: 'Near the museums.', checkIn: trip.start, checkOut: trip.end, lat: 35.7, lng: 139.77 }] };

describe('Claude features: requests and bad answers', () => {
  it('CA1 place and hotel requests leave room for thinking, and the relay accepts them', async () => {
    const sent = stubAnswer('[]');
    await aiPlaceSuggestions('k', trip);
    const sentHotel = stubAnswer(JSON.stringify(hotel));
    expect(await aiHotelSuggestions('k', trip)).toHaveLength(1);
    for (const body of [sent[0], sentHotel[0]]) {
      expect(body).toMatchObject({ model: 'claude-opus-5-6', max_tokens: 16000, output_config: { effort: 'low' } });
      expect(relayRequestProblem(body, JSON.stringify(body).length)).toBeNull();
    }
  });

  it('CA2 a cut-off or off-schema answer gives a readable message, whether or not its JSON parses', async () => {
    for (const reason of ['max_tokens', 'schema_enforcement_failed']) {
      for (const text of ['{"recommendations":[{"city":"To', JSON.stringify(hotel)]) {
        stubAnswer(text, reason);
        await expect(aiHotelSuggestions('k', trip)).rejects.toThrow("Claude's answer could not be read. Try again.");
      }
      for (const text of ['{"ideas":[', '{"ideas":[]}']) {
        stubAnswer(text, reason);
        await expect(aiCityIdeas('k', trip)).rejects.toThrow("Claude's answer could not be read. Try again.");
      }
      for (const text of ['{"flights":[', '{"flights":[],"hotels":[],"notes":[]}']) {
        stubAnswer(text, reason);
        await expect(aiReader('k')('an email')).rejects.toThrow('the answer did not match the booking format');
      }
    }
  });

  it('CA3 no hotel ideas is said plainly instead of showing an empty list', async () => {
    stubAnswer('{"recommendations":[]}');
    await expect(aiHotelSuggestions('k', trip)).rejects.toThrow('Claude had no hotel ideas for this trip.');
  });
});
