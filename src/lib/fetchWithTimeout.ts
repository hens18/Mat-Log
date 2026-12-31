// Gives every API request a time limit. Without one, a request to a backend
// that is down (for example while the database restarts) can spin for about
// 30 seconds before API Gateway gives up, with no message for the user.

/** How long an API request may take before the app gives up on it. */
export const REQUEST_TIMEOUT_MS = 10_000;

// supabase-js shows a failed request as "<name>: <message>", so the two parts
// are written to read as one sentence in the app.
export const TIMEOUT_NAME = "Couldn't reach Mat Log";
export const TIMEOUT_MESSAGE = 'The server took too long to answer. Please try again in a minute.';

/** fetch with a time limit; a caller's own abort signal still works. */
export async function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit = {},
  timeoutMs: number = REQUEST_TIMEOUT_MS,
  fetchImpl: typeof fetch = fetch,
): Promise<Response> {
  const controller = new AbortController();
  const outer = init.signal;
  const abort = () => controller.abort();
  if (outer?.aborted) abort();
  else outer?.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(abort, timeoutMs);
  try {
    // React Native's fetch doesn't take a URL object.
    const target = input instanceof URL ? input.toString() : input;
    return await fetchImpl(target, { ...init, signal: controller.signal });
  } catch (error) {
    // Only our own timer gets the friendly message; a caller's abort stays an abort.
    if (controller.signal.aborted && !outer?.aborted) {
      const timeout = new Error(TIMEOUT_MESSAGE);
      timeout.name = TIMEOUT_NAME;
      throw timeout;
    }
    throw error;
  } finally {
    clearTimeout(timer);
    outer?.removeEventListener('abort', abort);
  }
}
