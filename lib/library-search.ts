import MiniSearch from "minisearch";
import { normalizeFoodName } from "./library-match";
import type { FoodItem } from "./types";

// ── Fuzzy search over the user's food library ──────────────────────────────
//
// This mirrors the MiniSearch option family used by the bundled food index
// (lib/food-index.ts:47-53) — same fuzzy/prefix/boost shape — so typing
// "panner" still surfaces the user's own "Paneer bhurji" row, not just exact
// substrings.
//
// NOTE on reuse vs. lib/library-match.ts: that module's MIN_TOKEN_LENGTH_FOR_
// FUZZY=5 guard exists to protect *silent, automatic* dedupe merges on write
// — a false merge there corrupts data with no human in the loop. This module
// is the opposite case: it powers interactive, per-keystroke search results
// that the user reviews before tapping one to log, so MiniSearch's fuzzy 0.2
// matching on short tokens (e.g. "dal") is safe here and intentionally NOT
// gated by that guard. Don't "unify" the two — they trade off correctness
// against convenience in opposite directions for good reason.

/**
 * Fuzzy-search a user's food library by name. Builds a fresh MiniSearch
 * instance per call — libraries are at most a few hundred rows, so this
 * costs single-digit milliseconds and avoids cache-invalidation bugs when
 * the library changes between calls.
 *
 * Ordering: an exact match on the normalized food name (see
 * normalizeFoodName) is always ranked first — a user typing "paneer bhurji"
 * verbatim should never see a fuzzy near-miss above their own saved item —
 * followed by the rest in MiniSearch relevance order.
 */
export function searchLibrary(library: FoodItem[], query: string, limit = 6): FoodItem[] {
  const q = query.trim();
  if (!q || library.length === 0) return [];

  const search = new MiniSearch<FoodItem>({
    idField: "id",
    fields: ["name"],
    storeFields: [],
    searchOptions: { boost: { name: 2 }, prefix: true, fuzzy: 0.2, weights: { fuzzy: 0.2, prefix: 0.75 } },
  });
  search.addAll(library);

  const results = search.search(q);
  const byId = new Map(library.map((item) => [item.id, item]));

  const target = normalizeFoodName(q);
  const ranked = [...results].sort((a, b) => {
    const aExact = target !== "" && normalizeFoodName(byId.get(a.id as string)?.name ?? "") === target;
    const bExact = target !== "" && normalizeFoodName(byId.get(b.id as string)?.name ?? "") === target;
    if (aExact !== bExact) return aExact ? -1 : 1;
    return b.score - a.score;
  });

  return ranked
    .slice(0, limit)
    .map((r) => byId.get(r.id as string))
    .filter((item): item is FoodItem => Boolean(item));
}
