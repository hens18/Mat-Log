import { router, type Href } from 'expo-router';

/**
 * Goes back, or to `fallback` when there's nothing to go back to: a screen
 * opened from a link or a home screen shortcut has no history, so after
 * deleting what it showed, plain back() would leave you on a dead page.
 */
export function goBackOr(fallback: Href) {
  if (router.canGoBack()) router.back();
  else router.replace(fallback);
}
