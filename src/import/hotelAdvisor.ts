// Optional Claude hotel advisor: suggests neighbourhoods and hotels for Trip.com / Booking.com
// based on the user's activities when no hotel is booked yet. Dynamically imported only when a key is saved.
import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';
import type { Trip } from '../types';
import { addDays } from '../dates';
import { AI_MODEL } from './model';
import { answerUnusable, claudeClient } from './claudeClient';
import { bookingSearchUrl, tripComSearchUrl, type HotelSuggestion } from './hotelSearch';

const Schema = z.object({
  recommendations: z.array(z.object({
    city: z.string(),
    area: z.string(),
    hotelNameOrQuery: z.string(),
    why: z.string(),
    checkIn: z.string(),
    checkOut: z.string(),
    lat: z.number(),
    lng: z.number(),
  })),
});

export async function aiHotelSuggestions(apiKey: string, trip: Trip): Promise<HotelSuggestion[]> {
  const client = await claudeClient(apiKey);
  const placesList = trip.places.slice(0, 40).map((p) => `- ${p.name} (${p.city ?? 'Japan'}, ${p.area ?? ''}, ${p.lat.toFixed(4)},${p.lng.toFixed(4)})`).join('\n');
  let res;
  try {
    res = await client.messages.parse({
      model: AI_MODEL,
      // thinking counts toward this limit, so a small one cuts the answer off
      max_tokens: 16000,
      system: 'You recommend practical hotel areas and well-known hotel names in Japan to search on Booking.com and Trip.com based on the user\'s planned activities. Never invent live prices. Split nights across cities when activities span multiple cities (e.g. Tokyo and Kyoto). Dates must be YYYY-MM-DD within the trip.',
      output_config: { effort: 'low', format: zodOutputFormat(Schema) },
      messages: [{
        role: 'user',
        content: `Trip: ${trip.name}, ${trip.start} to ${trip.end}, ${trip.travellers} travellers.\nActivities:\n${placesList || 'General Tokyo visit'}`,
      }],
    });
  } catch (e) {
    // the library could not parse the answer (cut off, or it never matched the schema)
    if (e instanceof Anthropic.AnthropicError && !(e instanceof Anthropic.APIError)) throw new Error("Claude's answer could not be read. Try again.");
    throw e;
  }
  if (res.stop_reason === 'refusal') throw new Error('Claude declined this request.');
  if (answerUnusable(res) || !res.parsed_output) throw new Error("Claude's answer could not be read. Try again.");
  const recs = res.parsed_output.recommendations;
  if (!recs.length) throw new Error('Claude had no hotel ideas for this trip.');
  const fallbackCo = trip.end > trip.start ? trip.end : addDays(trip.start, 1);
  return recs.map((r) => {
    const ci = /^\d{4}-\d{2}-\d{2}$/.test(r.checkIn) ? r.checkIn : trip.start;
    const co = /^\d{4}-\d{2}-\d{2}$/.test(r.checkOut) && r.checkOut > ci ? r.checkOut : fallbackCo;
    const query = `${r.hotelNameOrQuery}, ${r.city}`;
    return {
      city: r.city,
      area: r.area,
      hotelIdea: r.hotelNameOrQuery,
      why: r.why,
      checkIn: ci,
      checkOut: co,
      lat: r.lat,
      lng: r.lng,
      bookingUrl: bookingSearchUrl(query, ci, co, trip.travellers),
      tripUrl: tripComSearchUrl(r.city, r.hotelNameOrQuery, ci, co, trip.travellers),
      ai: true,
    };
  });
}
