// Ideas for the cities the traveller lists: Claude suggests places in and near them that suit the trip's dates.
// Ideas the traveller passes on are kept with the trip (trip.notInterested) and steer every later request:
// Claude is told what was passed on and why, and the app itself drops anything already passed on and any
// kind of place the traveller has said is not their thing.
import { z } from 'zod';
import { placeSchema } from '../../collab/schema';
import { AI_MODEL } from '../../import/model';
import { newId } from '../../import/toBookings';
import { crowKm } from '../../plan/geo';
import type { NotInterested, Place, Trip } from '../../types';

export const IDEA_KINDS = [
  'temple or shrine', 'museum or gallery', 'park or garden', 'nature or hike', 'viewpoint', 'food or market',
  'nightlife', 'shopping', 'theme park', 'neighbourhood walk', 'hot spring', 'experience or class', 'day trip', 'other',
] as const;
export type IdeaKind = (typeof IDEA_KINDS)[number];

/** Why someone passed on an idea. "Not my kind of thing" means: stop suggesting that kind of place. */
export const PASS_REASONS = ['Not my kind of thing', 'Been before', 'Too far', 'Just not this one'] as const;
export const NOT_MY_KIND = PASS_REASONS[0];

const ideasSchema = z.object({
  ideas: z.array(z.object({
    name: z.string(),
    city: z.string(),
    area: z.string(),
    lat: z.number(),
    lng: z.number(),
    minutes: z.number(),
    open: z.string(),
    close: z.string(),
    kind: z.enum(IDEA_KINDS),
    why: z.string(),
    dateNote: z.string(),
  })),
});
export type IdeasAnswer = z.infer<typeof ideasSchema>;

export interface Idea { place: Place; kind: IdeaKind; why: string; dateNote: string }

const norm = (s: string) => s.trim().toLowerCase();
const HM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Kinds of place to leave out: any kind passed on as "not my kind of thing", or passed on twice for any reason. */
export function avoidedKinds(passed: NotInterested[] = []): string[] {
  const count = new Map<string, number>();
  const out = new Set<string>();
  for (const p of passed) {
    if (!p.kind) continue;
    count.set(p.kind, (count.get(p.kind) ?? 0) + 1);
    if (p.reason === NOT_MY_KIND || (count.get(p.kind) ?? 0) >= 2) out.add(p.kind);
  }
  return [...out];
}

const SYSTEM = `You suggest places to visit for a trip. You know the cities well, including seasonal events, festivals, blooms, closures and opening hours.
Rules:
- Suggest real places only, in the listed cities or an easy day trip from them. Give each its real coordinates.
- Fit the trip dates: prefer what is at its best then (blossoms, autumn leaves, illuminations, festivals, markets), and leave out anything closed or out of season on those dates. Say in dateNote why the dates suit it and everything to watch for on them (closed days, booking ahead, last entry, crowds). Leave it empty when the dates make no difference.
- why is two or three plain sentences: what the traveller will see or do there, and what makes it worth the time over similar places. No hype.
- The traveller decides from why and dateNote alone, so keep each point tight but do not leave a useful one out to save space.
- Never suggest a place already in the trip or one the traveller passed on, and stay away from places like the ones they passed on as not their kind of thing.
- minutes is a sensible visit length. open and close are 24-hour HH:MM local times; use empty strings when a place is always open or has no fixed hours.
- Spread the ideas across the listed cities and across different kinds of place.`;

/** The request, in words. Pure, so the learning rules are tested without a network. */
export function ideasPrompt(trip: Trip, count = 8): string {
  const cities = (trip.cities ?? []).join(', ');
  const have = trip.places.map((p) => p.name).join('; ') || 'nothing yet';
  const passed = trip.notInterested ?? [];
  const avoid = avoidedKinds(passed);
  return [
    `Cities: ${cities}`,
    `Trip dates: ${trip.start} to ${trip.end}, ${trip.travellers} traveller${trip.travellers === 1 ? '' : 's'}.`,
    `Already in the trip: ${have}.`,
    passed.length ? `Passed on (do not suggest again): ${passed.map((p) => `${p.name}${p.city ? ` (${p.city})` : ''}${p.kind ? `, ${p.kind}` : ''}${p.reason ? `: ${p.reason}` : ''}`).join('; ')}.` : '',
    avoid.length ? `Not their kind of thing, suggest none of these kinds: ${avoid.join(', ')}.` : '',
    `Suggest ${count} places.`,
  ].filter(Boolean).join('\n');
}

/** Keep only ideas that are real places the planner can use, new to this trip, and not passed on. */
export function acceptIdeas(trip: Trip, answer: IdeasAnswer, max = 10): Idea[] {
  const passed = trip.notInterested ?? [];
  const avoid = new Set(avoidedKinds(passed));
  const known = new Set([...trip.places.map((p) => norm(p.name)), ...passed.map((p) => norm(p.name))]);
  const out: Idea[] = [];
  for (const raw of answer.ideas) {
    if (avoid.has(raw.kind) || known.has(norm(raw.name))) continue;
    const open = HM.test(raw.open) ? raw.open : undefined;
    let close = HM.test(raw.close) ? raw.close : undefined;
    if (open && close && open >= close) {
      // a place open past midnight (18:00 to 03:00) counts as open to 23:59 for the day planner
      if (close < '06:00') close = '23:59'; else continue;
    }
    const checked = placeSchema.safeParse({
      id: newId('idea'),
      name: raw.name.trim().slice(0, 120),
      city: raw.city.trim().slice(0, 80) || undefined,
      area: raw.area.trim().slice(0, 80) || undefined,
      lat: raw.lat,
      lng: raw.lng,
      dur: Math.min(600, Math.max(15, Math.round(raw.minutes) || 60)),
      open: open && close ? open : undefined,
      close: open && close ? close : undefined,
      custom: true,
    });
    if (!checked.success) continue;
    const place = checked.data as Place;
    // the same spot under another name: a place already in the trip, or an idea already kept
    if ([...trip.places, ...out.map((x) => x.place)].some((p) => crowKm(p, place) < 0.1)) continue;
    known.add(norm(place.name));
    out.push({ place, kind: raw.kind, why: raw.why.trim(), dateNote: raw.dateNote.trim() });
    if (out.length >= max) break;
  }
  return out;
}

/** Ask Claude for ideas, with the traveller's own key, from their browser. */
export async function aiCityIdeas(apiKey: string, trip: Trip): Promise<Idea[]> {
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  const { betaZodOutputFormat } = await import('@anthropic-ai/sdk/helpers/beta/zod');
  const { answerUnusable, claudeClient } = await import('../../import/claudeClient');
  const client = await claudeClient(apiKey);
  let res;
  try {
    res = await client.beta.messages.parse({
      model: AI_MODEL,
      max_tokens: 16000,
      // if a safety check declines, the request is answered by a fallback model instead of failing
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'low', format: betaZodOutputFormat(ideasSchema) },
      system: SYSTEM,
      messages: [{ role: 'user', content: ideasPrompt(trip) }],
    });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) throw new Error('Your Claude key was refused. Check it in Settings.');
    if (e instanceof Anthropic.PermissionDeniedError) throw new Error('Only members of this trip can use its Claude key.');
    if (e instanceof Anthropic.RateLimitError) throw new Error(e.message.includes('trip') ? "You've used the trip's Claude key a lot this hour. Try later, or add your own key in Settings." : 'Claude is busy. Try again in a minute.');
    if (e instanceof Anthropic.APIConnectionError) throw new Error('Could not reach Claude. Check your connection.');
    if (e instanceof Anthropic.APIError) throw new Error(`Claude returned an error (${e.status}). Try again.`);
    // the library could not parse the answer (cut off, or it never matched the schema)
    if (e instanceof Anthropic.AnthropicError) throw new Error("Claude's answer could not be read. Try again.");
    throw e;
  }
  if (res.stop_reason === 'refusal') throw new Error('Claude declined this request. Try different cities.');
  if (answerUnusable(res) || !res.parsed_output) throw new Error("Claude's answer could not be read. Try again.");
  return acceptIdeas(trip, res.parsed_output);
}
