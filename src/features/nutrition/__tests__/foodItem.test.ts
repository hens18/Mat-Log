import {
  fromOpenFoodFacts,
  fromUsda,
  matchScore,
  nutritionFor,
  matchesBrand,
  parseQuantity,
  maxServings,
  quantityStep,
  convertQuantity,
  amountLabel,
  rankResults,
  tidyName,
  withStandardServings,
  type FoodItem,
  type UsdaFood,
} from '../foodItem';
// Real API responses, trimmed to the fields the app reads.
import offProduct from './fixtures/off-product.json';
import usdaBranded from './fixtures/usda-search-branded.json';

// Generic foods, modeled on USDA's documented search result format for the
// SR Legacy and Foundation datasets.
const greekYogurt: UsdaFood = {
  fdcId: 170894,
  description: 'Yogurt, Greek, plain, nonfat',
  dataType: 'SR Legacy',
  foodMeasures: [
    { disseminationText: '1 cup', gramWeight: 245, rank: 2 },
    { disseminationText: '1 container (6 oz)', gramWeight: 170, rank: 1 },
    { disseminationText: 'Quantity not specified', gramWeight: 150, rank: 3 },
  ],
  foodNutrients: [
    { nutrientId: 1008, unitName: 'KCAL', value: 59 },
    { nutrientId: 1003, unitName: 'G', value: 10.2 },
    { nutrientId: 1004, unitName: 'G', value: 0.39 },
    { nutrientId: 1005, unitName: 'G', value: 3.6 },
  ],
};

const foundationBanana: UsdaFood = {
  fdcId: 1105314,
  description: 'Bananas, ripe and slightly ripe, raw',
  dataType: 'Foundation',
  foodNutrients: [
    { nutrientId: 2047, unitName: 'KCAL', value: 97.5 },
    { nutrientId: 1003, unitName: 'G', value: 0.74 },
  ],
};

describe('tidyName', () => {
  it('title-cases all-caps names', () => {
    expect(tidyName('CHICKEN BREAST')).toBe('Chicken Breast');
    expect(tidyName('  GIANT  EAGLE ')).toBe('Giant Eagle');
  });

  it('leaves mixed-case names alone', () => {
    expect(tidyName('Yogurt, Greek, plain')).toBe('Yogurt, Greek, plain');
  });
});

describe('fromUsda', () => {
  const [giantEagle, tyson] = (usdaBranded.foods as UsdaFood[]).map((f) => fromUsda(f)!);

  it('reads branded foods with their serving size', () => {
    expect(giantEagle).toMatchObject({
      key: 'usda:2187885',
      name: 'Chicken Breast',
      brand: 'Giant Eagle',
      generic: false,
      per100g: { calories: 165, protein: 20.4, carbs: 1.06, fat: 8.1 },
    });
    expect(giantEagle.servings[0]).toEqual({ label: '1 Chicken Breast · 284 g', grams: 284 });
    expect(tyson.servings[0]).toEqual({ label: '1 Slice · 28 g', grams: 28 });
  });

  it('reads generic foods with household measures in rank order', () => {
    const yogurt = fromUsda(greekYogurt)!;
    expect(yogurt.generic).toBe(true);
    expect(yogurt.brand).toBeNull();
    expect(yogurt.servings.map((s) => s.label)).toEqual([
      '1 container (6 oz) · 170 g',
      '1 cup · 245 g',
      '100 g',
      '1 oz · 28.35 g',
      '1 g',
    ]);
  });

  it('falls back to Atwater energy for Foundation foods', () => {
    const banana = fromUsda(foundationBanana)!;
    expect(banana.per100g).toEqual({
      calories: 97.5,
      protein: 0.74,
      carbs: null,
      fat: null,
      micros: {},
    });
  });

  it('skips foods without calories', () => {
    expect(fromUsda({ fdcId: 1, description: 'Water', foodNutrients: [] })).toBeNull();
  });

  it('puts generic foods first among equal matches, keeping USDA order', () => {
    const items = [giantEagle, fromUsda(greekYogurt)!, tyson, fromUsda(foundationBanana)!];
    expect(rankResults(items, '').map((i) => i.sourceId)).toEqual([
      '170894',
      '1105314',
      '2187885',
      '2092152',
    ]);
  });
});

describe('rankResults', () => {
  const food = (id: string, name: string, brand: string | null): FoodItem => ({
    key: `usda:${id}`,
    source: 'usda',
    sourceId: id,
    name,
    brand,
    generic: brand === null,
    per100g: { calories: 60, protein: null, carbs: null, fat: null, micros: {} },
    servings: [{ label: '100 g', grams: 100 }],
  });
  // What USDA returns for "fairlife milk": brand matches mixed with generic milks.
  const results = [
    food('1', 'Fairlife Milk, Ultra-Filtered', 'fairlife'),
    food('2', 'Coconut milk', null),
    food('3', 'Fairlife Whole Ultra-Filtered Milk', 'fairlife'),
    food('4', 'Milk, whole', null),
    food('5', 'Fairlife Yogurt, Ultra-Filtered, Peach', 'fairlife'),
  ];

  it('ranks by label wording, so "cheese sticks" finds string cheese first', () => {
    const aldi = [
      food('1', 'Cream cheese', 'Happy farms'),
      food('2', 'Mozzarella String Cheese', 'Happy Farms'),
      food('3', 'Cheddar cheese sticks', 'Crystal Farms'),
    ];
    expect(rankResults(aldi, 'happy farms cheese sticks')[0].sourceId).toBe('2');
  });

  it('keeps the brand on top once the last word is fully typed', () => {
    // Then other Fairlife products, since the brand was typed, then generic milks.
    expect(rankResults(results, 'fairlife milk').map((i) => i.sourceId)).toEqual([
      '1',
      '3',
      '5',
      '2',
      '4',
    ]);
  });

  it('puts the brand you typed ahead of generic foods that match as many words', () => {
    const shakes = [
      food('10', 'Nutritional drink or shake, high protein', null),
      food('11', 'Clear Protein', 'Ryse'),
      food('12', 'Protein shake, chocolate', 'Premier Protein'),
    ];
    // Ryse and Premier Protein both match two words and a brand; Ryse came first.
    expect(rankResults(shakes, 'ryse protein shake').map((i) => i.sourceId)).toEqual([
      '11',
      '12',
      '10',
    ]);
    expect(matchesBrand(shakes[1], 'ryse protein')).toBe(true);
    expect(matchesBrand(shakes[0], 'ryse protein')).toBe(false);
    // One word is just the food: real bananas stay ahead of a brand named Banana.
    const bananas = [food('20', 'Cider vinegar', 'Banana'), food('21', 'Bananas, raw', null)];
    expect(rankResults(bananas, 'banana').map((i) => i.sourceId)).toEqual(['21', '20']);
  });

  it('gives the same leaders while the word is still being typed', () => {
    expect(
      rankResults(results, 'fairlife mil')
        .map((i) => i.sourceId)
        .slice(0, 2),
    ).toEqual(['1', '3']);
  });

  it('still leads with generic foods for a plain search', () => {
    expect(rankResults(results, 'milk')[0].sourceId).toBe('2');
  });

  it('matches brand names, plurals, and ignores case and punctuation', () => {
    expect(matchScore(results[0], 'FAIRLIFE')).toBe(1);
    expect(matchScore(food('6', 'Egg, whole, raw', null), 'eggs')).toBe(1);
    expect(matchScore(food('7', 'Milk, 2% fat', null), '2% milk')).toBe(2);
    expect(matchScore(results[1], 'fairlife')).toBe(0);
  });
});

describe('fromOpenFoodFacts', () => {
  it('reads a product with per-100 g nutrition and its serving', () => {
    const item = fromOpenFoodFacts(offProduct.product, offProduct.code)!;
    expect(item).toMatchObject({
      key: 'open_food_facts:0737628064502',
      brand: 'Simply Asia',
      per100g: { calories: 385, protein: 9.6, carbs: 71.2, fat: 7.7 },
    });
    expect(item.servings[0]).toEqual({ label: '1 serving, 0.333 PACKAGE (52 g)', grams: 52 });
    // Matches the label's own per-serving calories (200 kcal).
    expect(nutritionFor(item, item.servings[0], 1).calories).toBe(200);
  });

  it('derives per-100 g values from per-serving values', () => {
    const item = fromOpenFoodFacts(
      {
        product_name: 'Protein bar',
        serving_quantity: '60',
        nutriments: { 'energy-kcal_serving': 240, proteins_serving: 20 },
      },
      '123',
    )!;
    expect(item.per100g).toMatchObject({ calories: 400, protein: 33.3 });
  });

  it('converts kilojoules when kcal is missing', () => {
    const item = fromOpenFoodFacts(
      { product_name: 'Juice', nutriments: { energy_100g: 418.4 } },
      '1',
    )!;
    expect(item.per100g.calories).toBe(100);
  });

  it('returns null without a name or calories', () => {
    expect(fromOpenFoodFacts({ nutriments: { 'energy-kcal_100g': 100 } }, '1')).toBeNull();
    expect(fromOpenFoodFacts({ product_name: 'Mystery' }, '1')).toBeNull();
  });
});

describe('nutritionFor', () => {
  const yogurt = fromUsda(greekYogurt) as FoodItem;

  it('scales per-100 g nutrition by serving and quantity', () => {
    expect(nutritionFor(yogurt, { label: '1 cup · 245 g', grams: 245 }, 2)).toEqual({
      calories: 289,
      protein: 50,
      carbs: 17.6,
      fat: 1.9,
      micros: {},
    });
  });

  it('keeps missing macros missing', () => {
    const banana = fromUsda(foundationBanana)!;
    expect(nutritionFor(banana, { label: '100 g', grams: 100 }, 1).fat).toBeNull();
  });
});

describe('withStandardServings', () => {
  it('dedupes labels and drops zero-gram servings', () => {
    expect(
      withStandardServings([
        { label: '100 g', grams: 100 },
        { label: 'Broken', grams: 0 },
      ]).map((s) => s.label),
    ).toEqual(['100 g', '1 oz · 28.35 g', '1 g']);
  });
});

describe('amounts', () => {
  const grams = { label: '1 g', grams: 1 };
  const cup = { label: '1 cup', grams: 240 };
  const scoop = { label: '1 scoop', grams: 112 };

  it('allows up to 5 kg of food in any serving size', () => {
    expect(parseQuantity('185', maxServings(grams))).toBe(185);
    expect(parseQuantity('5000', maxServings(grams))).toBe(5000);
    expect(parseQuantity('5001', maxServings(grams))).toBeNull();
    expect(parseQuantity('20', maxServings(cup))).toBe(20);
    expect(parseQuantity('21', maxServings(cup))).toBeNull();
  });

  it('steps by 10 in grams and by half a serving otherwise', () => {
    expect(quantityStep(grams)).toBe(10);
    expect(quantityStep(cup)).toBe(0.5);
  });

  it('reads amounts the way people say them', () => {
    expect(amountLabel(185, '1 g')).toBe('185 g');
    expect(amountLabel(2, '1 cup')).toBe('2 × 1 cup');
    expect(amountLabel(1, '1 scoop (32 g)')).toBe('1 scoop (32 g)');
  });

  it('keeps the same weight of food when switching serving sizes', () => {
    expect(convertQuantity(1, scoop, grams)).toBe(112);
    expect(convertQuantity(185, grams, scoop)).toBe(1.65);
    expect(convertQuantity(2, { label: '100 g', grams: 100 }, grams)).toBe(200);
  });
});

describe('parseQuantity', () => {
  it('parses decimal servings', () => {
    expect(parseQuantity('1.5')).toBe(1.5);
    expect(parseQuantity('0,25')).toBe(0.25);
    expect(parseQuantity('.5')).toBe(0.5);
  });

  it('rejects zero, junk, and huge amounts', () => {
    expect(parseQuantity('0')).toBeNull();
    expect(parseQuantity('abc')).toBeNull();
    expect(parseQuantity('101')).toBeNull();
  });
});
