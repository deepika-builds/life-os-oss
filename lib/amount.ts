/**
 * Amount-entry math for the review step. The canonical unit everywhere is the
 * COUNT (multiplier of an item's base serving); grams are a view over it via
 * the item's per-unit serving weight. Kept pure for tests.
 */

/** Count bounds: generous but finite so a typo can't log a 10,000× meal. */
const MIN = 0.1;
const MAX = 50;

export function clampCount(v: number): number {
  return Math.min(MAX, Math.max(MIN, v));
}

/** Parse user input from the amount field. Null = not a usable positive number. */
export function parseAmountInput(raw: string): number | null {
  const n = Number.parseFloat(raw.trim());
  if (!Number.isFinite(n) || n <= 0) return null;
  return n;
}

/** grams → count. A missing/invalid per-unit weight degrades to count 1. */
export function countFromGrams(grams: number, perUnitGrams: number): number {
  if (!(perUnitGrams > 0)) return 1;
  return grams / perUnitGrams;
}

/** count → grams for display, whole-gram rounded. */
export function gramsFromCount(count: number, perUnitGrams: number): number {
  return Math.round(count * perUnitGrams);
}
