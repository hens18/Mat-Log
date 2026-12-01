import { Platform } from 'react-native';

import { env } from '@/lib/env';
import { getIdToken } from '@/lib/session';

import {
  fromOpenFoodFacts,
  fromUsda,
  rankResults,
  type FoodItem,
  type OffProduct,
  type UsdaFood,
} from './foodItem';

const OFF_PRODUCT_URL = 'https://world.openfoodfacts.org/api/v2/product';

export type FoodDatabaseErrorCode = 'rate_limited' | 'signed_out' | 'network';

export class FoodDatabaseError extends Error {
  constructor(
    readonly code: FoodDatabaseErrorCode,
    message: string,
  ) {
    super(message);
  }
}

async function request(url: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch {
    throw new FoodDatabaseError('network', 'Check your connection and try again.');
  }
}

/**
 * Searches USDA FoodData Central (generic reference foods plus branded products)
 * through Mat Log's API, which holds the USDA key (infra/lambda/food-search).
 */
export async function searchFoods(query: string, signal?: AbortSignal): Promise<FoodItem[]> {
  const token = await getIdToken();
  if (!token) throw new FoodDatabaseError('signed_out', 'Sign in again to search foods.');
  const response = await request(`${env.apiUrl}/food/search?${new URLSearchParams({ query })}`, {
    signal,
    headers: { Authorization: `Bearer ${token}` },
  });

  if (response.status === 429) {
    throw new FoodDatabaseError(
      'rate_limited',
      'Too many searches right now. Wait a minute and try again.',
    );
  }
  if (response.status === 401 || response.status === 403) {
    throw new FoodDatabaseError('signed_out', 'Sign in again to search foods.');
  }
  if (!response.ok) {
    throw new FoodDatabaseError('network', `Food search failed (${response.status}). Try again.`);
  }

  // USDA's generic and national-brand foods, then Open Food Facts' packaged foods
  // (store brands like Aldi), ranked together by how well they match.
  const body = (await response.json()) as { foods?: UsdaFood[]; products?: OffProduct[] };
  const items = [
    ...(body.foods ?? []).map(fromUsda),
    ...(body.products ?? []).map((product) => fromOpenFoodFacts(product, product.code ?? '')),
  ].filter((item): item is FoodItem => item !== null);
  return rankResults(items, query);
}

/** Looks up a packaged food by barcode in Open Food Facts. Null when not found. */
export async function lookupBarcode(barcode: string): Promise<FoodItem | null> {
  const fields = 'code,product_name,generic_name,brands,nutriments,serving_size,serving_quantity';
  const response = await request(
    `${OFF_PRODUCT_URL}/${encodeURIComponent(barcode)}?fields=${fields}`,
    {
      // Open Food Facts asks apps to identify themselves. Browsers don't allow
      // setting User-Agent, so only send it from the native apps.
      headers: Platform.OS === 'web' ? undefined : { 'User-Agent': 'MatLog/1.0 (mobile app)' },
    },
  );
  if (response.status === 404) return null;
  if (response.status === 429) {
    throw new FoodDatabaseError(
      'rate_limited',
      'Too many scans right now. Wait a minute and try again.',
    );
  }
  if (!response.ok) {
    throw new FoodDatabaseError(
      'network',
      `Barcode lookup failed (${response.status}). Try again.`,
    );
  }
  const body = (await response.json()) as {
    status?: number;
    product?: Parameters<typeof fromOpenFoodFacts>[0];
  };
  if (body.status === 0 || !body.product) return null;
  return fromOpenFoodFacts(body.product, barcode);
}
