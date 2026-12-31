import { createClient } from '@supabase/supabase-js';

import { fetchWithTimeout } from '../fetchWithTimeout';

it('a save to a server that never answers fails with the timeout message', async () => {
  const hanging: typeof fetch = (_input, init) =>
    new Promise((_resolve, reject) =>
      init?.signal?.addEventListener('abort', () => reject(new Error('aborted'))),
    );
  const db = createClient('https://api.test', 'key', {
    accessToken: async () => 'token',
    global: { fetch: (input, init) => fetchWithTimeout(input, init, 20, hanging) },
  });
  const { error } = await db.from('weigh_ins').insert({ weight: 150 }).select().single();
  expect(error?.message).toBe(
    "Couldn't reach Mat Log: The server took too long to answer. Please try again in a minute.",
  );
});
