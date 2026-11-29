import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';

import { clearCache, handler } from '../lambda/food-search/index';

type Call = { url: string };
let calls: Call[] = [];
let nextResponse: () => Response;
const realFetch = globalThis.fetch;

function event(method: string, query?: string) {
  return {
    requestContext: { http: { method } },
    queryStringParameters: query === undefined ? undefined : { query },
  } as never;
}

describe('food search proxy', () => {
  beforeEach(() => {
    calls = [];
    clearCache();
    process.env.USDA_API_KEY = 'server-key';
    nextResponse = () =>
      Response.json({ foods: [{ fdcId: 1, description: 'Milk' }], totalHits: 1 });
    globalThis.fetch = (async (url: string) => {
      calls.push({ url: String(url) });
      return nextResponse();
    }) as typeof fetch;
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it('searches USDA with the server key and returns only the foods', async () => {
    const res = await handler(event('GET', 'fairlife milk'));
    assert.equal(res.statusCode, 200);
    assert.deepEqual(JSON.parse(res.body!), { foods: [{ fdcId: 1, description: 'Milk' }] });
    const url = new URL(calls[0].url);
    assert.equal(url.searchParams.get('api_key'), 'server-key');
    assert.equal(url.searchParams.get('query'), 'fairlife milk');
    assert.equal(res.headers!['access-control-allow-origin'], '*');
  });

  it('answers repeat searches from its cache, ignoring case and spacing', async () => {
    await handler(event('GET', 'Chicken Breast'));
    const again = await handler(event('GET', '  chicken   breast '));
    assert.equal(calls.length, 1);
    assert.equal(again.headers!['x-cache'], 'hit');
  });

  it('rejects empty or very long searches without calling USDA', async () => {
    assert.equal((await handler(event('GET', '   '))).statusCode, 400);
    assert.equal((await handler(event('GET', 'x'.repeat(101)))).statusCode, 400);
    assert.equal((await handler(event('GET'))).statusCode, 400);
    assert.equal(calls.length, 0);
  });

  it('passes on rate limits and hides key problems behind a 502', async () => {
    nextResponse = () => new Response('slow down', { status: 429 });
    assert.equal((await handler(event('GET', 'rice'))).statusCode, 429);
    nextResponse = () => new Response('bad key', { status: 403 });
    const res = await handler(event('GET', 'beans'));
    assert.equal(res.statusCode, 502);
    assert.doesNotMatch(res.body!, /server-key/);
  });

  it('answers the browser preflight', async () => {
    const res = await handler(event('OPTIONS'));
    assert.equal(res.statusCode, 204);
    assert.match(res.headers!['access-control-allow-headers'] as string, /authorization/);
  });
});
