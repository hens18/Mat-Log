// Food search for the app: forwards a search to USDA FoodData Central with
// Mat Log's API key, so the key never ships inside the app. API Gateway only
// lets signed-in users reach this (a Cognito JWT authorizer), and recent
// results are cached so popular searches don't use up USDA's hourly limit.

import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';

const USDA_SEARCH_URL = 'https://api.nal.usda.gov/fdc/v1/foods/search';
const PAGE_SIZE = '25';
const DATA_TYPES = 'Foundation,SR Legacy,Survey (FNDDS),Branded';
const MAX_QUERY_LENGTH = 100;
const CACHE_TTL_MS = 60 * 60 * 1000;
const CACHE_MAX_ENTRIES = 500;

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

function reply(statusCode: number, body: unknown, extra: Record<string, string> = {}) {
  return {
    statusCode,
    headers: { 'content-type': 'application/json', ...CORS, ...extra },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  } satisfies APIGatewayProxyStructuredResultV2;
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

  const params = new URLSearchParams({
    api_key: process.env.USDA_API_KEY || 'DEMO_KEY',
    query,
    pageSize: PAGE_SIZE,
    dataType: DATA_TYPES,
  });
  let response: Response;
  try {
    response = await fetch(`${USDA_SEARCH_URL}?${params}`, { signal: AbortSignal.timeout(8000) });
  } catch {
    return reply(502, { message: 'Food search is unavailable right now. Try again.' });
  }

  if (response.status === 429) {
    return reply(429, { message: 'Too many searches right now. Wait a minute and try again.' });
  }
  if (!response.ok) {
    // Includes a rejected key (401/403): that's the server's problem, not the user's.
    console.error('USDA search failed', response.status);
    return reply(502, { message: `Food search failed (${response.status}). Try again.` });
  }

  const data = (await response.json()) as { foods?: unknown[] };
  const body = JSON.stringify({ foods: data.foods ?? [] });
  cache.set(key, { at: Date.now(), body });
  if (cache.size > CACHE_MAX_ENTRIES) cache.delete(cache.keys().next().value!);
  return reply(200, body, { 'x-cache': 'miss', 'cache-control': 'private, max-age=300' });
}
