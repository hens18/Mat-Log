// Error tracking with Sentry. Off unless EXPO_PUBLIC_SENTRY_DSN is set (the DSN
// only lets the app send reports, so it's fine to ship).
//
// Mat Log is used by teenagers and holds weights and food logs, so reports
// carry the error, the screen, and the device or browser, and nothing about
// the person: no IP address, no email, no user ID, no screen recordings, and
// search terms are stripped from logged web requests.

import * as Sentry from '@sentry/react-native';

const dsn = process.env.EXPO_PUBLIC_SENTRY_DSN;

export const errorTrackingEnabled = !!dsn;

/** Removes ?query=... and the like, which can hold what someone searched for. */
export function stripQuery(url: string): string {
  const index = url.indexOf('?');
  return index === -1 ? url : url.slice(0, index);
}

export function initErrorTracking() {
  if (!dsn) return;
  Sentry.init({
    dsn,
    sendDefaultPii: false,
    environment: __DEV__ ? 'development' : 'production',
    // Errors only: no performance tracing, profiling, or session replay.
    tracesSampleRate: 0,
    beforeBreadcrumb(breadcrumb) {
      // Request URLs and page changes (from/to) can carry search terms.
      if (breadcrumb.data) {
        const data = { ...breadcrumb.data };
        for (const key of ['url', 'from', 'to']) {
          if (typeof data[key] === 'string') data[key] = stripQuery(data[key]);
        }
        breadcrumb.data = data;
      }
      return breadcrumb;
    },
    beforeSend(event) {
      delete event.user;
      if (event.request?.url) event.request.url = stripQuery(event.request.url);
      if (event.request) delete event.request.query_string;
      return event;
    },
  });
}

/** Reports an error you caught and handled, so it still shows up in Sentry. */
export function reportError(error: unknown) {
  if (dsn) Sentry.captureException(error);
}

export { Sentry };
