/** The database gives up on a query itself after 8 seconds, so an answer later than this isn't coming. */
const answerMs = 10_000;
/** For stored files, which take longer. */
const fileMs = 60_000;

/**
 * fetch for every Supabase client on the server, with a time limit, so a stuck database can't hold a page open.
 * It ends as an "AbortError": supabase-js tries most other failures again, which would make the wait four times as long.
 */
export const timedFetch: typeof fetch = async (input, init) => {
  const address = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  const timer = AbortSignal.timeout(address.includes("/storage/v1/") ? fileMs : answerMs);
  const signal = init?.signal ? AbortSignal.any([init.signal, timer]) : timer;
  try {
    return await fetch(input, { ...init, signal });
  } catch (error) {
    if (timer.aborted) throw new DOMException("Supabase didn't answer in time.", "AbortError");
    throw error;
  }
};
