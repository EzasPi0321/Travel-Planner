// Optional AI reader: the user's own Claude API key, called straight from their browser.
// The key is kept only in this browser's storage and sent only to api.anthropic.com.
import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';
import type { Field, Parsed, ParseResult, Span, When } from './parse';
import { isISO } from '../dates';

import { AI_MODEL } from './model';
import { answerUnusable, claudeClient } from './claudeClient';
export { AI_MODEL };

const Quoted = z.object({ value: z.string(), quote: z.string(), sure: z.boolean() });
const Moment = z.object({ date: z.string(), time: z.string(), quote: z.string(), sure: z.boolean() });
const Schema = z.object({
  flights: z.array(z.object({
    ref: Quoted.nullable(),
    price: Quoted.nullable(),
    legs: z.array(z.object({ flightNo: Quoted, from: Quoted, to: Quoted, depart: Moment, arrive: Moment })),
  })),
  hotels: z.array(z.object({ name: Quoted, ref: Quoted.nullable(), price: Quoted.nullable(), checkIn: Moment, checkOut: Moment })),
  notes: z.array(z.string()),
});
export type AiOutput = z.infer<typeof Schema>;

const SYSTEM = `You read travel confirmation emails and return the flight and hotel bookings in them.
Rules:
- Copy each field's "quote" exactly as it appears in the email (same characters), so the app can highlight it. Use the shortest text that contains the value.
- Dates are YYYY-MM-DD and times are 24-hour HH:MM in the local time the email shows. Airport codes are three capital letters.
- If a date has no year, use the year given as "today" or the next one after it, and set sure to false. Set sure to false for anything you inferred rather than read.
- A hotel with no check-in time gets 15:00 and no check-out time gets 11:00, with sure false.
- If the email holds no booking (a newsletter, an advert), return empty lists and say so in notes. Never invent a booking.`;

/** Find each quote in the email so the import sheet can light it up; a quote that is not in the email gets no highlight. */
function locate(text: string, quote: string, from = 0): Span | undefined {
  if (!quote) return undefined;
  let at = text.indexOf(quote, from);
  if (at < 0) at = text.indexOf(quote);
  return at < 0 ? undefined : [at, at + quote.length];
}

/** Turn the model's answer into the same shape the local reader returns. Pure, so it is tested without a network. */
export function fromAi(text: string, out: AiOutput): ParseResult {
  const q = (f: z.infer<typeof Quoted>): Field<string> => ({ value: f.value.trim(), source: locate(text, f.quote), sure: f.sure });
  const m = (f: z.infer<typeof Moment>): Field<When> => {
    const ok = isISO(f.date) && /^([01]\d|2[0-3]):[0-5]\d$/.test(f.time);
    return { value: { date: f.date, time: f.time }, source: locate(text, f.quote), sure: f.sure && ok };
  };
  const bookings: Parsed[] = [
    ...out.flights.filter((f) => f.legs.length).map((f): Parsed => ({
      kind: 'flight', ref: f.ref ? q(f.ref) : null, price: f.price ? q(f.price) : null,
      legs: f.legs.map((l) => ({ flightNo: q(l.flightNo), from: { ...q(l.from), value: l.from.value.toUpperCase() }, to: { ...q(l.to), value: l.to.value.toUpperCase() }, depart: m(l.depart), arrive: m(l.arrive) })),
    })),
    ...out.hotels.map((h): Parsed => ({ kind: 'hotel', name: q(h.name), ref: h.ref ? q(h.ref) : null, price: h.price ? q(h.price) : null, checkIn: m(h.checkIn), checkOut: m(h.checkOut) })),
  ];
  const notes = [...out.notes];
  if (!bookings.length && !notes.length) notes.push('No flight or hotel booking found in this email. Nothing was added.');
  return { bookings, notes };
}

export function aiReader(apiKey: string, today = new Date()) {
  // Own key: sent only to Anthropic. Group access: the trip server adds the host's key (see claudeClient.ts).
  const clientP = claudeClient(apiKey);
  return async (text: string): Promise<ParseResult> => {
    const client = await clientP;
    let response;
    try {
      response = await client.messages.parse({
        model: AI_MODEL,
        max_tokens: 16000,
        system: SYSTEM,
        output_config: { effort: 'low', format: zodOutputFormat(Schema) },
        messages: [{ role: 'user', content: `Today is ${today.toISOString().slice(0, 10)}.\n\n<email>\n${text}\n</email>` }],
      });
    } catch (e) {
      if (e instanceof Anthropic.AuthenticationError) throw new Error('the API key was not accepted');
      if (e instanceof Anthropic.RateLimitError) throw new Error('rate limited, try again in a minute');
      if (e instanceof Anthropic.APIConnectionError) throw new Error('no connection to Anthropic');
      if (e instanceof Anthropic.APIError) throw new Error(`Anthropic API error ${e.status}`);
      // the library could not parse the answer (cut off, or it never matched the schema)
      if (e instanceof Anthropic.AnthropicError) throw new Error('the answer did not match the booking format');
      throw e;
    }
    if (response.stop_reason === 'refusal') throw new Error('the model declined this email');
    if (answerUnusable(response) || !response.parsed_output) throw new Error('the answer did not match the booking format');
    return fromAi(text, response.parsed_output);
  };
}
