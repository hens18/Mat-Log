import { fetchWithTimeout, TIMEOUT_MESSAGE, TIMEOUT_NAME } from '../fetchWithTimeout';

/** A fetch that never answers until its signal aborts. */
const hangingFetch: typeof fetch = (_input, init) =>
  new Promise((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => {
      const error = new Error('The operation was aborted.');
      error.name = 'AbortError';
      reject(error);
    });
  });

describe('fetchWithTimeout', () => {
  it('passes a quick response through', async () => {
    const response = new Response('ok');
    const quick = jest.fn().mockResolvedValue(response);
    await expect(fetchWithTimeout('https://api.test', {}, 1000, quick)).resolves.toBe(response);
    expect(quick).toHaveBeenCalledWith('https://api.test', expect.objectContaining({ signal: expect.anything() }));
  });

  it('gives up with a readable message when the server is too slow', async () => {
    const promise = fetchWithTimeout('https://api.test', {}, 20, hangingFetch);
    await expect(promise).rejects.toMatchObject({ name: TIMEOUT_NAME, message: TIMEOUT_MESSAGE });
    // supabase-js shows "<name>: <message>"; it should read as a sentence.
    await promise.catch((e: Error) =>
      expect(`${e.name}: ${e.message}`).toBe(
        "Couldn't reach Mat Log: The server took too long to answer. Please try again in a minute.",
      ),
    );
  });

  it("keeps a caller's own abort as an abort", async () => {
    const controller = new AbortController();
    const promise = fetchWithTimeout('https://api.test', { signal: controller.signal }, 10_000, hangingFetch);
    controller.abort();
    await expect(promise).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('passes other network errors through unchanged', async () => {
    const offline = jest.fn().mockRejectedValue(new TypeError('Network request failed'));
    await expect(fetchWithTimeout('https://api.test', {}, 1000, offline)).rejects.toThrow(
      'Network request failed',
    );
  });
});
