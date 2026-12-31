// Everyday names for foods whose labels say something else. Food databases
// match the words on the label, so "happy farms cheese sticks" found nothing
// from Happy Farms: Aldi calls them "Mozzarella String Cheese".
//
// Shared by the app (ranking results) and the food search Lambda (what it
// searches for), so this file must stay plain TypeScript with no imports.

/** [what people type, what labels say]. Whole words only; case doesn't matter. */
export const SEARCH_SYNONYMS: readonly (readonly [string, string])[] = [
  ['cheese sticks', 'string cheese'],
  ['cheese stick', 'string cheese'],
  ['mac and cheese', 'macaroni and cheese'],
  ['mac & cheese', 'macaroni and cheese'],
  ['mac n cheese', 'macaroni and cheese'],
  ['mac cheese', 'macaroni and cheese'],
  ['pb&j', 'peanut butter and jelly'],
  ['pbj', 'peanut butter and jelly'],
  ['pb', 'peanut butter'],
  ['oj', 'orange juice'],
];

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const byPhrase = new Map(SEARCH_SYNONYMS);

// One pass, longest phrase first, so "pb&j" wins over "pb" and a replacement
// is never replaced again.
const pattern = new RegExp(
  `(^|[^a-z0-9])(${[...byPhrase.keys()]
    .sort((a, b) => b.length - a.length)
    .map(escape)
    .join('|')})(?=$|[^a-z0-9])`,
  'g',
);

/** The search in label wording: "Happy Farms cheese sticks" -> "happy farms string cheese". */
export function withSynonyms(query: string): string {
  return query
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
    .replace(pattern, (_match, before: string, phrase: string) => before + byPhrase.get(phrase));
}
