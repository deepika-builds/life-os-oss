import { cacheGet, cacheSet } from "./cache";
import { emptyNutrients } from "./constants";
import type { AnalyzedFood, NutrientValues } from "./types";

/**
 * Open Food Facts v2 integration. Pure mapping is exported for tests;
 * `fetchProductByBarcode` adds fetch + cache. OFF nutriments are per-100g;
 * we scale to one labeled serving so the review sheet's count/grams editor
 * starts from a real-world portion.
 */

const OFF_URL = "https://world.openfoodfacts.org/api/v2/product/";
// OFF asks API users to identify themselves.
const USER_AGENT = "Life-OS/1.0 (github.com/deepika-builds/life-os-oss)";
// cacheSet's ttl parameter is in milliseconds (lib/cache.ts `ttlMs`), not seconds.
const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 6000;
const KJ_PER_KCAL = 4.184;
// OFF's own conversion: salt (g) = sodium (g) × 2.5.
const SALT_TO_SODIUM = 2.5;

export interface OffProduct {
  product_name?: string;
  brands?: string;
  serving_quantity?: number | string;
  serving_size?: string;
  nutriments?: Record<string, number | string | undefined>;
}

const r1 = (v: number) => Math.round(v * 10) / 10;

function num(v: number | string | undefined): number | null {
  const n = typeof v === "string" ? Number.parseFloat(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
}

/** Grams/ml out of an OFF serving_size string: "30 g", "250ml", "2 biscuits (25g)". */
function parseServing(s: string | undefined): number | null {
  if (!s) return null;
  const m = s.match(/([\d.]+)\s*(g|ml)\b/i);
  if (!m) return null;
  const n = Number.parseFloat(m[1]);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function mapOffProduct(p: OffProduct): AnalyzedFood | null {
  const n = p.nutriments ?? {};
  const kcalField = num(n["energy-kcal_100g"]);
  const kjField = num(n["energy_100g"]);
  const kcal100 = kcalField ?? (kjField !== null ? kjField / KJ_PER_KCAL : null);
  const name = (p.product_name ?? "").trim();
  if (!name || kcal100 === null) return null;

  // serving_quantity is documented as g/ml, but legacy OFF entries sometimes
  // carry a COUNT instead ("2" for "2 biscuits (25 g)"). Two guards:
  // non-positive quantities are ignored (a 0 would zero every nutrient), and
  // when both values exist but the quantity is implausibly small next to the
  // grams parsed out of serving_size, it's a count — the parsed grams win.
  const sq = num(p.serving_quantity);
  const fromQty = sq !== null && sq > 0 ? sq : null;
  const parsed = parseServing(p.serving_size);
  const serving =
    fromQty !== null && parsed !== null && fromQty * 4 < parsed
      ? parsed
      : fromQty ?? parsed;
  const grams = serving ?? 100;
  const scale = grams / 100;
  const at = (key: string) => (num(n[key]) ?? 0) * scale;

  // Documented cut: `_serving`-suffixed nutriments are ignored — per-100g-first
  // is OFF contributor convention, and the energy gate above prevents
  // calorie'd foods with zeroed macros in the common case.
  // Salt-only products (common on EU/Indian labels) still get sodium.
  const salt100 = num(n["salt_100g"]);
  const sodium100 =
    num(n["sodium_100g"]) ?? (salt100 !== null ? salt100 / SALT_TO_SODIUM : 0);

  const nutrients: NutrientValues = {
    ...emptyNutrients(),
    calories: Math.round(kcal100 * scale),
    protein: r1(at("proteins_100g")),
    carbs: r1(at("carbohydrates_100g")),
    fat: r1(at("fat_100g")),
    fiber: r1(at("fiber_100g")),
    sugar: r1(at("sugars_100g")),
    saturatedFat: r1(at("saturated-fat_100g")),
    sodium: Math.round(sodium100 * scale * 1000), // OFF grams → mg
    // OFF stores minerals in grams too — same scale, then g → mg.
    // Cut: zinc/b12/vitaminD/folate stay 0 (OFF units are messy — IU, µg, %DV).
    iron: r1(at("iron_100g") * 1000),
    calcium: r1(at("calcium_100g") * 1000),
    potassium: r1(at("potassium_100g") * 1000),
    magnesium: r1(at("magnesium_100g") * 1000),
  };

  const brand = (p.brands ?? "").split(",")[0].trim();
  const withBrand =
    brand && !name.toLowerCase().includes(brand.toLowerCase())
      ? `${name} (${brand})`
      : name;

  return {
    name: withBrand,
    quantity: 1,
    portionDescription: serving ? (p.serving_size?.trim() || `${grams} g`) : "per 100g",
    servingSize: Math.round(grams),
    nutrients,
    confidence: "high",
    source: "barcode",
  };
}

/** OFF lookup with cache (hits only) and a hard timeout. Null = not found/unusable. */
export async function fetchProductByBarcode(code: string): Promise<AnalyzedFood | null> {
  const key = `barcode:${code}`;
  const cached = await cacheGet<AnalyzedFood>(key);
  if (cached) return cached;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(`${OFF_URL}${code}.json`, {
      headers: { "User-Agent": USER_AGENT },
      signal: ctrl.signal,
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { status?: number; product?: OffProduct };
    if (json.status !== 1 || !json.product) return null;
    const food = mapOffProduct(json.product);
    if (food) await cacheSet(key, food, CACHE_TTL_MS);
    return food;
  } finally {
    clearTimeout(timer);
  }
}
