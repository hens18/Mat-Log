// Changing how much of a logged food you ate, after logging it. An entry keeps
// its totals plus how many servings they were for, so new totals are the
// per-serving values times the new amount.

import { MAX_ENTRY_GRAMS } from './foodItem';
import type { Micros } from './micros';

export type EntryTotals = {
  calories: number;
  protein_g: number | null;
  carbs_g: number | null;
  fat_g: number | null;
};

const round1 = (n: number) => Math.round(n * 10) / 10;
const round2 = (n: number) => Math.round(n * 100) / 100;

/** Grams in one serving, read from a label like "1 scoop (28.5 g)" or "1 g". Null if it doesn't say. */
export function gramsInLabel(label: string): number | null {
  const matches = [...label.matchAll(/(\d+(?:\.\d+)?)\s*g\b/gi)];
  const grams = matches.length ? Number(matches[matches.length - 1][1]) : NaN;
  return grams > 0 ? grams : null;
}

/** True when the entry is counted in grams (its serving is "1 g"). */
export function isGramEntry(label: string): boolean {
  return label.trim().toLowerCase() === '1 g';
}

/** The most servings one entry may hold: 5 kg of food when the label gives grams, else 100. */
export function maxServingsFor(label: string): number {
  const grams = gramsInLabel(label);
  return grams ? Math.floor((MAX_ENTRY_GRAMS / grams) * 100) / 100 : 100;
}

/** Totals for a new amount, scaled from what was logged. */
export function scaleTotals(totals: EntryTotals, from: number, to: number): EntryTotals {
  const factor = from > 0 ? to / from : 1;
  const scale = (value: number | null) => (value == null ? null : round1(value * factor));
  return {
    calories: Math.round(totals.calories * factor),
    protein_g: scale(totals.protein_g),
    carbs_g: scale(totals.carbs_g),
    fat_g: scale(totals.fat_g),
  };
}

/** Micronutrients for a new amount. */
export function scaleMicros(micros: Micros, from: number, to: number): Micros {
  const factor = from > 0 ? to / from : 1;
  const scaled: Micros = {};
  for (const [key, value] of Object.entries(micros) as [keyof Micros, number][]) {
    scaled[key] = round2(value * factor);
  }
  return scaled;
}
