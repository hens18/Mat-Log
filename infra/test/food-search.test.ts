import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';

import { clearCache, handler, searchWords, timing } from '../lambda/food-search/index';

const USDA = 'https://api.nal.usda.gov/';
const OFF = 'https://search.openfoodfacts.org/';

let calls: string[] = [];
/** Responses to hand out per host, in order; the last one repeats. */
let usdaReplies: (() => Response)[];
let offReplies: (() => Response)[];
const realFetch = globalThis.fetch;

const usdaOk = () => Response.json({ foods: [{ fdcId: 1, description: 'Chicken thigh' }] });
const offOk = () =>
  Response.json({
    hits: [
      {
        code: '1',
        product_name: 'Chicken Thighs',
        brands: ['aldi'],
        nutriments: { 'energy-kcal_100g': 161 },
      },
      // A duplicate entry of the same product.
      {
        code: '2',
        product_name: 'Chicken thighs',
        brands: ['aldi'],
        nutriments: { 'energy-kcal_100g': 161 },
      },
      {
        code: '3',
        product_name: 'Chicken Thighs',
        brands: ['xx:Kirkwood'],
        nutriments: { 'energy-kcal_100g': 170 },
      },
      { code: '', product_name: 'No barcode', brands: [] },
    ],
  });
const fail = (status: number) => () => new Response('', { status });

function event(method: string, query?: string) {
  return {
    requestContext: { http: { method } },
    queryStringParameters: query === undefined ? undefined : { query },
  } as never;
}

function next(replies: (() => Response)[]) {
  return (replies.length > 1 ? replies.shift()! : replies[0])();
}

describe('food search proxy', () => {
  beforeEach(() => {
    calls = [];
    clearCache();
    timing.retryDelayMs = 0;
    process.env.USDA_API_KEY = 'server-key';
    usdaReplies = [usdaOk];
    offReplies = [offOk];
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      calls.push(String(url));
      if (String(url).startsWith(OFF)) {
        assert.match(new Headers(init?.headers).get('user-agent') ?? '', /MatLog/);
        return next(offReplies);
      }
      return next(usdaReplies);
    }) as typeof fetch;
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it('searches USDA with the server key and Open Food Facts together', async () => {
    const res = await handler(event('GET', 'aldi chicken thighs'));
    assert.equal(res.statusCode, 200);
    const body = JSON.parse(res.body!);
    assert.deepEqual(body.foods, [{ fdcId: 1, description: 'Chicken thigh' }]);
    const usdaUrl = new URL(calls.find((c) => c.startsWith(USDA))!);
    assert.equal(usdaUrl.searchParams.get('api_key'), 'server-key');
    assert.equal(usdaUrl.searchParams.get('query'), 'aldi chicken thighs');
    assert.equal(res.headers!['access-control-allow-origin'], '*');
  });

  it('tidies Open Food Facts results: brands, duplicates, and entries without a barcode', async () => {
    const body = JSON.parse((await handler(event('GET', 'chicken thighs'))).body!);
    assert.deepEqual(
      body.products.map((p: { code: string; brands: string }) => [p.code, p.brands]),
      [
        ['1', 'Aldi'],
        ['3', 'Kirkwood'],
      ],
    );
  });

  it('retries USDA when its search fails at random', async () => {
    usdaReplies = [fail(400), fail(400), usdaOk];
    const res = await handler(event('GET', 'banana'));
    assert.equal(calls.filter((c) => c.startsWith(USDA)).length, 3);
    assert.equal(JSON.parse(res.body!).foods.length, 1);
  });

  it('still answers from Open Food Facts when USDA keeps failing, without caching it', async () => {
    usdaReplies = [fail(400)];
    const res = await handler(event('GET', 'rice'));
    assert.equal(res.statusCode, 200);
    const body = JSON.parse(res.body!);
    assert.deepEqual(body.foods, []);
    assert.equal(body.products.length, 2);
    assert.equal(res.headers!['cache-control'], 'no-store');
    usdaReplies = [usdaOk];
    const again = await handler(event('GET', 'rice'));
    assert.equal(again.headers!['x-cache'], 'miss');
    assert.equal(JSON.parse(again.body!).foods.length, 1);
  });

  it('does not retry a rate limit, and reports it when nothing else answered', async () => {
    usdaReplies = [fail(429)];
    offReplies = [fail(503)];
    const res = await handler(event('GET', 'oats'));
    assert.equal(res.statusCode, 429);
    assert.equal(calls.filter((c) => c.startsWith(USDA)).length, 1);
  });

  it('returns a 502 when both databases are down, never leaking the key', async () => {
    usdaReplies = [fail(500)];
    offReplies = [fail(500)];
    const res = await handler(event('GET', 'beans'));
    assert.equal(res.statusCode, 502);
    assert.doesNotMatch(res.body!, /server-key/);
  });

  it('answers repeat searches from its cache, ignoring case and spacing', async () => {
    await handler(event('GET', 'Chicken Breast'));
    const again = await handler(event('GET', '  chicken   breast '));
    assert.equal(calls.length, 3); // USDA, USDA by brand, and Open Food Facts
    assert.equal(again.headers!['x-cache'], 'hit');
  });

  it('rejects empty or very long searches without calling anyone', async () => {
    assert.equal((await handler(event('GET', '   '))).statusCode, 400);
    assert.equal((await handler(event('GET', 'x'.repeat(101)))).statusCode, 400);
    assert.equal((await handler(event('GET'))).statusCode, 400);
    assert.equal(calls.length, 0);
  });

  it('answers the browser preflight', async () => {
    const res = await handler(event('OPTIONS'));
    assert.equal(res.statusCode, 204);
    assert.match(res.headers!['access-control-allow-headers'] as string, /authorization/);
  });

  it('also searches USDA by brand for multi-word searches, merging without duplicates', async () => {
    usdaReplies = [
      () => Response.json({ foods: [{ fdcId: 1, description: 'Protein shake' }] }),
      () =>
        Response.json({
          foods: [
            { fdcId: 7, description: 'Clear protein' },
            { fdcId: 1, description: 'Protein shake' },
          ],
        }),
    ];
    const body = JSON.parse((await handler(event('GET', 'ryse protein shake'))).body!);
    const brandCall = calls
      .map((c) => new URL(c))
      .find((u) => u.searchParams.get('dataType') === 'Branded');
    assert.equal(
      brandCall!.searchParams.get('query'),
      'brandOwner:(ryse protein shake) OR brandName:(ryse protein shake)',
    );
    assert.deepEqual(
      body.foods.map((f: { fdcId: number }) => f.fdcId),
      [1, 7],
    );
  });

  it('searches in label wording, so "cheese sticks" finds string cheese', async () => {
    const response = await handler(event('GET', 'Happy Farms cheese sticks'));
    assert.equal(response.statusCode, 200);
    const queries = calls.map((url) => new URL(url).searchParams);
    assert.ok(queries.some((q) => q.get('query') === 'happy farms string cheese'));
    assert.ok(queries.some((q) => q.get('q') === 'happy OR farms OR string OR cheese'));
    assert.ok(calls.every((url) => !url.includes('sticks')));
  });

  it('searches Open Food Facts for any of the words', async () => {
    await handler(event('GET', 'ryse protein'));
    const offCall = new URL(calls.find((c) => c.startsWith(OFF))!);
    assert.equal(offCall.searchParams.get('q'), 'ryse OR protein');
  });

  it('keeps query syntax out of the search', async () => {
    assert.deepEqual(searchWords('M&M\'s (peanut) brandName:x OR -"oreo"*'), [
      "m&m's",
      'peanut',
      'brandname',
      'x',
      'oreo',
    ]);
    assert.equal((await handler(event('GET', ' ( ) : '))).statusCode, 400);
  });
});
