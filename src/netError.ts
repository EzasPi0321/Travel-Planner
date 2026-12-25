/** A request that never reached anyone, in each browser's own words (Chrome, Safari, Firefox). */
export const isNetFail = (e: unknown) => /^(TypeError: )?(Failed to fetch|Load failed|NetworkError\b.*|The Internet connection appears to be offline\.?|The network connection was lost\.?)$/i.test(((e as Error)?.message ?? '').trim());

/** An error in words that say what to do; `doing` finishes "so ..." when the connection is the problem. */
export function netText(e: unknown, doing = "that didn't go through"): string {
  return isNetFail(e) ? `No connection, so ${doing}. Try again when you're back online.` : (e as Error)?.message || 'Something went wrong. Try again.';
}
