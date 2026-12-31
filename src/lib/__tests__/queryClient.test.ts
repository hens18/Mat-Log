import type { QueryClient } from '@tanstack/react-query';

import { createQueryClient, STALE_TIME_MS } from '../queryClient';

// jest.mock calls are hoisted above the imports.
jest.mock('@react-native-async-storage/async-storage', () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('expo-network', () => ({}));
jest.mock('@/features/weigh-ins/api', () => ({ createWeighIn: jest.fn() }));

const clients: QueryClient[] = [];
function newClient() {
  const client = createQueryClient();
  clients.push(client);
  return client;
}

// Clearing drops the cache's cleanup timers, which would keep Jest running.
afterEach(() => clients.splice(0).forEach((c) => c.clear()));

describe('query client', () => {
  it('treats fetched data as fresh for a couple of minutes', () => {
    expect(STALE_TIME_MS).toBe(2 * 60 * 1000);
    expect(newClient().getDefaultOptions().queries?.staleTime).toBe(STALE_TIME_MS);
  });

  it('does not refetch fresh data when a screen opens again', async () => {
    const client = newClient();
    const queryFn = jest.fn().mockResolvedValue(['a']);
    await client.fetchQuery({ queryKey: ['k'], queryFn });
    await client.fetchQuery({ queryKey: ['k'], queryFn });
    expect(queryFn).toHaveBeenCalledTimes(1);
  });

  it('refetches after a save invalidates the data', async () => {
    const client = newClient();
    const queryFn = jest.fn().mockResolvedValue(['a']);
    await client.fetchQuery({ queryKey: ['k'], queryFn });
    await client.invalidateQueries({ queryKey: ['k'] });
    await client.fetchQuery({ queryKey: ['k'], queryFn });
    expect(queryFn).toHaveBeenCalledTimes(2);
  });
});
