// One way to reach Claude for every feature: the user's own key, or, in a group trip whose server has one, the
// host's key through the trip server's relay (members only). Features take an "access" string and never need to
// know which: an access made by groupClaude() points the Anthropic library at the relay instead of api.anthropic.com.
import type Anthropic from '@anthropic-ai/sdk';

const GROUP = 'group-relay:';

/** Access to Claude through a group trip's server, as the member whose secret this is. */
export function groupClaude(serverUrl: string, code: string, token: string): string {
  return GROUP + JSON.stringify({ base: `${serverUrl.replace(/\/+$/, '')}/api/shared/${code}/claude`, token });
}
export const isGroupClaude = (access: string) => access.startsWith(GROUP);

/** True when an answer must be thrown away: cut off at the token limit, or stopped because it never matched the schema.
 *  The library's types do not list the second reason yet, so it is compared as plain text. */
export const answerUnusable = (res: { stop_reason: string | null }) =>
  res.stop_reason === 'max_tokens' || res.stop_reason === 'schema_enforcement_failed';

/** The Anthropic client for an access string: an own key goes straight to Anthropic; a group access goes to the relay. */
export async function claudeClient(access: string): Promise<Anthropic> {
  const { default: Client } = await import('@anthropic-ai/sdk');
  if (isGroupClaude(access)) {
    const { base, token } = JSON.parse(access.slice(GROUP.length)) as { base: string; token: string };
    // the relay adds the host's key on the server; this placeholder is never sent on to Anthropic
    return new Client({ apiKey: 'group', baseURL: base, dangerouslyAllowBrowser: true, defaultHeaders: { 'x-member-token': token } });
  }
  return new Client({ apiKey: access, dangerouslyAllowBrowser: true });
}

/** What went wrong with a Claude request, in words the traveller can act on. */
export async function readableClaudeError(e: unknown): Promise<unknown> {
  const { default: A } = await import('@anthropic-ai/sdk');
  if (e instanceof A.APIUserAbortError) return e;
  if (e instanceof A.AuthenticationError) return new Error('Your Claude key was refused. Check it in Settings.');
  if (e instanceof A.PermissionDeniedError) return new Error('Only members of this trip can use its Claude key.');
  if (e instanceof A.RateLimitError) return new Error(e.message.includes('trip') ? "You've used the trip's Claude key a lot this hour. Try later, or add your own key in Settings." : 'Claude is busy. Try again in a minute.');
  if (e instanceof A.APIConnectionError) return new Error('Could not reach Claude. Check your connection.');
  if (e instanceof A.APIError && e.status === 529) return new Error('Claude is busy. Try again in a minute.');
  if (e instanceof A.APIError) return new Error(`Claude returned an error (${e.status}). Try again.`);
  // the library could not parse the answer (cut off, or it never matched the schema)
  if (e instanceof A.AnthropicError) return new Error("Claude's answer could not be read. Try again.");
  return e;
}
