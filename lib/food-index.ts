import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import MiniSearch, { type SearchResult } from "minisearch";
import type { AnalyzedFood, NutrientValues } from "./types";

export interface FoodIndexEntry {
  id: string;
  name: string;
  aliases: string[];
  source: string;
  per100g: NutrientValues;
  servings: { unit: string; label: string; grams: number }[];
}

export interface FoodIndex {
  entries: Map<string, FoodIndexEntry>;
  search: MiniSearch | null;
}

const DEFAULT_PATH = path.join(process.cwd(), "data", "food-index", "index.json");

let cached: { file: string; index: FoodIndex } | null = null;
let warned = false;

/** Loads (and memoizes) the built index. Missing file → empty index + one warning. */
export function loadFoodIndex(file: string = DEFAULT_PATH): FoodIndex {
  if (cached?.file === file) {
    // Degraded-cache recheck: if we cached an empty index but the file now exists, reload.
    if (cached.index.search === null && existsSync(file)) {
      cached = null;
    } else {
      return cached.index;
    }
  }
  let entries: FoodIndexEntry[] = [];
  try {
    entries = (JSON.parse(readFileSync(file, "utf8")).entries ?? []) as FoodIndexEntry[];
  } catch {
    if (!warned) {
      console.warn(`food-index: ${file} not found or unreadable — run \`npm run build:food-index\``);
      warned = true;
    }
    const empty: FoodIndex = { entries: new Map(), search: null };
    cached = { file, index: empty };
    return empty;
  }
  const search = new MiniSearch<FoodIndexEntry>({
    fields: ["name", "aliases"],
    storeFields: [],
    searchOptions: { boost: { name: 2 }, prefix: true, fuzzy: 0.2, weights: { fuzzy: 0.2, prefix: 0.75 } },
    extractField: (doc: FoodIndexEntry, field: string) =>
      field === "aliases" ? doc.aliases.join(" ") : (doc as unknown as Record<string, string>)[field],
  });
  search.addAll(entries);
  const index: FoodIndex = { entries: new Map(entries.map((e) => [e.id, e])), search };
  cached = { file, index };
  return index;
}

export function searchFoodIndex(index: FoodIndex, query: string, limit = 6): FoodIndexEntry[] {
  if (!index.search || !query.trim()) return [];
  const q = query.trim();
  // AND-first: require every term (precise — kills single-token noise).
  const and = index.search.search(q, { combineWith: "AND" });
  let results: SearchResult[] = and;
  if (and.length === 0) {
    // No entry contains all terms (e.g. a dish not in the index like
    // "coconut milkshake"). Widen to OR, but rank so the user's most
    // *distinctive* word wins: by how many query terms a hit matched, then by
    // the rarity of those matched terms (a hit on the rare "milkshake" beats a
    // hit on the common "coconut"), then by relevance score.
    const or = index.search.search(q, { combineWith: "OR" });
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (or.length && terms.length > 1) {
      const df = new Map<string, number>();
      for (const t of terms) {
        df.set(t, index.search.search(t, { combineWith: "OR" }).length || 1);
      }
      const rank = (r: SearchResult): [number, number, number] => [
        r.terms.length,
        r.terms.reduce((s, t) => s + 1 / (df.get(t) ?? 1e6), 0),
        r.score,
      ];
      results = [...or].sort((a, b) => {
        const A = rank(a), B = rank(b);
        for (let i = 0; i < 3; i++) if (B[i] !== A[i]) return B[i] - A[i];
        return 0;
      });
    } else {
      results = or;
    }
  }
  return results
    .slice(0, limit)
    .map((r) => index.entries.get(r.id as string))
    .filter((e): e is FoodIndexEntry => Boolean(e));
}

export function indexEntryToAnalyzedFood(entry: FoodIndexEntry, quantity = 1): AnalyzedFood {
  const serving = entry.servings[0];
  const grams = serving?.grams ?? 100;
  // nutrients = TOTAL for the line item so the log route can sum as-is.
  // nutrition-breakdown.tsx mirrors this: it stores quantity*servingSize in servingSize
  // and scales nutrients by its UI multiplier on top.
  const factor = (grams / 100) * quantity;
  const nutrients = Object.fromEntries(
    Object.entries(entry.per100g).map(([k, v]) => [k, Math.round(v * factor * 10) / 10])
  ) as unknown as NutrientValues;
  return {
    name: entry.name,
    quantity,
    portionDescription: serving?.label ?? "100 g",
    // servingSize = total grams for this line item (quantity × per-serving grams),
    // consistent with how nutrition-breakdown.tsx uses servingSize * multiplier.
    servingSize: grams * quantity,
    nutrients,
    confidence: "high",
    source: "index",
  };
}
