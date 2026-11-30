// Food search for the app. Searches two databases at once and returns both:
//   - USDA FoodData Central, with Mat Log's API key (which never ships in the
//     app): generic foods plus national brands. Its search fails at random now
//     and then (an HTTP 400 with an empty body), so failed calls are retried.
//   - Open Food Facts: crowd-sourced packaged foods, which covers store brands
//     like Aldi, Kirkwood, or Great Value that USDA mostly lacks.
// API Gateway only lets signed-in users reach this (a Cognito JWT authorizer),
// and recent results are cached so popular searches don't use up USDA's
// hourly limit.

import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';

const USDA_SEARCH_URL = 'https://api.nal.usda.gov/fdc/v1/foods/search';
const OFF_SEARCH_URL = 'https://search.openfoodfacts.org/search';
const OFF_FIELDS = 'code,product_name,generic_name,brands,serving_size,serving_quantity,nutriments';
const USDA_PAGE_SIZE = '25';
const OFF_PAGE_SIZE = '20';
const DATA_TYPES = 'Foundation,SR Legacy,Survey (FNDDS),Branded';
const MAX_QUERY_LENGTH = 100;
const USDA_ATTEMPTS = 3;
const ATTEMPT_TIMEOUT_MS = 4000;
const CACHE_TTL_MS = 60 * 60 * 1000;
const CACHE_MAX_ENTRIES = 500;
/** Open Food Facts asks apps to identify themselves. */
const USER_AGENT = 'MatLog/1.0 (https://yourmatlog.com)';

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization,content-type',
  'access-control-allow-methods': 'GET,OPTIONS',
  'access-control-max-age': '86400',
};

/** Recent results, per warm Lambda instance. Oldest entries go first. */
const cache = new Map<string, { at: number; body: string }>();

/** For tests. */
export function clearCache() {
  cache.clear();
}

/** For tests: no waiting between retries. */
export const timing = { retryDelayMs: 300 };

type OffProduct = {
  code?: string;
  product_name?: string;
  generic_name?: string;
  brands?: string;
  serving_size?: string;
  serving_quantity?: number | string;
  nutriments?: Record<string, unknown>;
};

class UpstreamError extends Error {
  constructor(readonly status: number) {
    super(`upstream ${status}`);
  }
}

function reply(statusCode: number, body: unknown, extra: Record<string, string> = {}) {
  return {
    statusCode,
    headers: { 'content-type': 'application/json', ...CORS, ...extra },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  } satisfies APIGatewayProxyStructuredResultV2;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function searchUsda(query: string): Promise<unknown[]> {
  const params = new URLSearchParams({
    api_key: process.env.USDA_API_KEY || 'DEMO_KEY',
    query,
    pageSize: USDA_PAGE_SIZE,
    dataType: DATA_TYPES,
  });
  let lastStatus = 0;
  for (let attempt = 1; attempt <= USDA_ATTEMPTS; attempt++) {
    try {
      const response = await fetch(`${USDA_SEARCH_URL}?${params}`, {
        signal: AbortSignal.timeout(ATTEMPT_TIMEOUT_MS),
      });
      if (response.ok) {
        const data = (await response.json()) as { foods?: unknown[] };
        return data.foods ?? [];
      }
      lastStatus = response.status;
      // A rate limit or a rejected key won't fix itself on a retry.
      if (response.status === 429 || response.status === 401 || response.status === 403) break;
    } catch {
      lastStatus = 504;
    }
    if (attempt < USDA_ATTEMPTS) await sleep(timing.retryDelayMs * attempt);
  }
  throw new UpstreamError(lastStatus);
}

/** "aldi" -> "Aldi"; leaves names that already have capitals alone. */
function tidyBrand(brand: string): string {
  const clean = brand.replace(/^[a-z]{2}:/, '').trim();
  return clean === clean.toLowerCase() ? clean.replace(/\b\w/g, (c) => c.toUpperCase()) : clean;
}

async function searchOpenFoodFacts(query: string): Promise<OffProduct[]> {
  const params = new URLSearchParams({ q: query, page_size: OFF_PAGE_SIZE, fields: OFF_FIELDS });
  const response = await fetch(`${OFF_SEARCH_URL}?${params}`, {
    headers: { 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(ATTEMPT_TIMEOUT_MS),
  });
  if (!response.ok) throw new UpstreamError(response.status);
  const data = (await response.json()) as {
    hits?: (Omit<OffProduct, 'brands'> & { brands?: string[] | string })[];
  };
  // The same product is often entered several times; keep the first of each.
  const seen = new Set<string>();
  const products: OffProduct[] = [];
  for (const hit of data.hits ?? []) {
    const brands = (Array.isArray(hit.brands) ? hit.brands : (hit.brands ?? '').split(','))
      .map(tidyBrand)
      .filter(Boolean);
    const product = { ...hit, brands: brands.join(', ') };
    const kcal = product.nutriments?.['energy-kcal_100g'];
    const key = `${(product.product_name ?? '').trim().toLowerCase()}|${brands[0]?.toLowerCase()}|${kcal}`;
    if (!product.code || !product.product_name || seen.has(key)) continue;
    seen.add(key);
    products.push(product);
  }
  return products;
}

export async function handler(
  event: APIGatewayProxyEventV2,
): Promise<APIGatewayProxyStructuredResultV2> {
  // The browser asks before sending the Authorization header.
  if (event.requestContext.http.method === 'OPTIONS') {
    return { statusCode: 204, headers: CORS };
  }

  const query = (event.queryStringParameters?.query ?? '').trim();
  if (!query || query.length > MAX_QUERY_LENGTH) {
    return reply(400, { message: `Search for 1 to ${MAX_QUERY_LENGTH} characters.` });
  }

  const key = query.toLowerCase().replace(/\s+/g, ' ');
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
    return reply(200, hit.body, { 'x-cache': 'hit', 'cache-control': 'private, max-age=300' });
  }

  const [usda, off] = await Promise.allSettled([searchUsda(query), searchOpenFoodFacts(query)]);
  if (usda.status === 'rejected') {
    console.error('USDA search failed', String(usda.reason));
  }
  if (off.status === 'rejected') {
    console.error('Open Food Facts search failed', String(off.reason));
  }

  if (usda.status === 'rejected' && off.status === 'rejected') {
    const status = usda.reason instanceof UpstreamError ? usda.reason.status : 0;
    return status === 429
      ? reply(429, { message: 'Too many searches right now. Wait a minute and try again.' })
      : reply(502, { message: 'Food search is unavailable right now. Try again.' });
  }

  const body = JSON.stringify({
    foods: usda.status === 'fulfilled' ? usda.value : [],
    products: off.status === 'fulfilled' ? off.value : [],
  });
  // Only keep complete answers, so a hiccup isn't remembered for an hour.
  const complete = usda.status === 'fulfilled' && off.status === 'fulfilled';
  if (complete) {
    cache.set(key, { at: Date.now(), body });
    if (cache.size > CACHE_MAX_ENTRIES) cache.delete(cache.keys().next().value!);
  }
  return reply(200, body, {
    'x-cache': 'miss',
    'cache-control': complete ? 'private, max-age=300' : 'no-store',
  });
}
