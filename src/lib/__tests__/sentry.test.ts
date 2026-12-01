const mockInit = jest.fn();
jest.mock('@sentry/react-native', () => ({
  init: mockInit,
  captureException: jest.fn(),
  wrap: (c: unknown) => c,
}));

describe('error tracking', () => {
  beforeEach(() => {
    jest.resetModules();
    mockInit.mockClear();
  });

  it('stays off without a DSN', () => {
    delete process.env.EXPO_PUBLIC_SENTRY_DSN;
    // Loaded fresh in each test so the DSN read at import time can differ.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const sentry = require('../sentry');
    sentry.initErrorTracking();
    expect(sentry.errorTrackingEnabled).toBe(false);
    expect(mockInit).not.toHaveBeenCalled();
  });

  it('sends nothing that identifies the person', () => {
    process.env.EXPO_PUBLIC_SENTRY_DSN = 'https://key@o1.ingest.sentry.io/1';
    // Loaded fresh in each test so the DSN read at import time can differ.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const sentry = require('../sentry');
    sentry.initErrorTracking();
    const options = mockInit.mock.calls[0][0];
    expect(options.sendDefaultPii).toBe(false);
    expect(options.tracesSampleRate).toBe(0);

    const event = options.beforeSend({
      user: { id: 'abc', email: 'kid@example.com', ip_address: '1.2.3.4' },
      request: { url: 'https://yourmatlog.com/food/new?meal=snack', query_string: 'meal=snack' },
    });
    expect(event.user).toBeUndefined();
    expect(event.request).toEqual({ url: 'https://yourmatlog.com/food/new' });

    const crumb = options.beforeBreadcrumb({
      category: 'fetch',
      data: { url: 'https://api.example.com/food/search?query=aldi%20chicken', status_code: 200 },
    });
    expect(crumb.data).toEqual({ url: 'https://api.example.com/food/search', status_code: 200 });
    const nav = options.beforeBreadcrumb({
      category: 'navigation',
      data: { from: '/food/new?meal=lunch', to: '/food/scan?meal=lunch' },
    });
    expect(nav.data).toEqual({ from: '/food/new', to: '/food/scan' });
  });
});
