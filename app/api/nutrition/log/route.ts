import { NextRequest, NextResponse } from "next/server";
import { getRequestStorage } from "@/lib/storage/request";
import { sumNutrients } from "@/lib/nutrition";
import type { LogMealRequest, NutrientValues } from "@/lib/types";
import { logMealSchema } from "@/lib/schemas/nutrition";
import { findLibraryMatch, normalizeFoodName } from "@/lib/library-match";
import type { StorageAdapter } from "@/lib/storage";
import type { FoodItem } from "@/lib/types";

// Micronutrients that voice/image clients pad with a literal 0 when they have
// no real estimate. Writing those zeros pollutes the Notion log (P3-1), so we
// strip them here and let the Notion write leave the property unset instead.
const MICRONUTRIENT_KEYS = [
  "sugar", "iron", "zinc", "magnesium", "calcium",
  "b12", "vitaminD", "folate", "potassium", "sodium",
] as const;

function normalizeNutrients(nutrients: NutrientValues): NutrientValues {
  const cleaned = { ...nutrients } as Record<string, number | undefined>;
  for (const key of MICRONUTRIENT_KEYS) {
    if (!cleaned[key]) delete cleaned[key];
  }
  return cleaned as unknown as NutrientValues;
}

// Decide the foodItemId a single meal item should log against, deduping
// against the food library instead of blind-creating (P?: "dal" logged
// twice used to create two library rows, which poisons suggestions/patterns
// downstream — see lib/library-match.ts).
//
// `library` is fetched ONCE per request (outside the items map) so N items
// don't each pay a Notion round-trip, and so a match found for item 1 is
// visible to item 2.
//
// `claimed` handles the intra-request case the fetched `library` snapshot
// can't: two items in the SAME meal both named "dal" with saveToLibrary.
// Neither is in the (stale, pre-request) library, so both would otherwise
// miss the match and both create a row. This function is synchronous up to
// the point it either resolves immediately or kicks off exactly one
// storage.createFoodItem call — Array.prototype.map invokes each item's
// async callback synchronously up to its first `await`, and this function
// itself contains no `await`, so by the time item 2 runs, item 1 has
// already registered its in-flight create promise in `claimed`. The first
// item to claim a normalized name creates; every later item with the same
// normalized name awaits that same promise instead of creating its own row.
function resolveFoodItemId(
  item: LogMealRequest["items"][number],
  mealType: LogMealRequest["mealType"],
  storage: StorageAdapter,
  library: FoodItem[],
  claimed: Map<string, Promise<string>>
): Promise<string | undefined> {
  if (item.foodItemId) return Promise.resolve(item.foodItemId);
  if (!item.saveToLibrary) return Promise.resolve(undefined);

  const existing = findLibraryMatch(item.name, library);
  if (existing) return Promise.resolve(existing.id);

  const key = normalizeFoodName(item.name);
  const inFlight = claimed.get(key);
  if (inFlight) return inFlight;

  const createPromise = storage.createFoodItem({
    name: item.name,
    category: mealType as FoodItem["category"],
    cuisine: "Other",
    servingSize: item.servingSize,
    customPortion: item.portionDescription,
    nutrients: item.nutrients,
    frequency: "Occasional",
    source: "Home-cooked",
  });
  claimed.set(key, createPromise);
  return createPromise;
}

export async function POST(request: NextRequest) {
  try {
    const json = await request.json().catch(() => null);
    const parsed = logMealSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
    }
    const body = parsed.data as unknown as LogMealRequest;
    if (!body.date || !body.mealType || !body.items?.length) {
      return NextResponse.json({ error: "date, mealType, and items are required" }, { status: 400 });
    }

    // Default-out micronutrient zeros from each item before writing to Notion.
    body.items = body.items.map((item) => ({
      ...item,
      nutrients: normalizeNutrients(item.nutrients),
    }));

    const storage = await getRequestStorage();

    // Fetched once per request (cached ~5min at the storage layer) so the
    // per-item map below doesn't each pay their own Notion/Supabase
    // round-trip, and so all items dedupe against the same snapshot. See
    // resolveFoodItemId for how intra-request duplicates (two items in this
    // same meal sharing a name) are still deduped against each other even
    // though neither is in this snapshot.
    const library = await storage.getFoodLibrary();
    const claimedLibraryNames = new Map<string, Promise<string>>();

    // Per item: createFoodItem (optional) and createDailyLog run in parallel.
    // Across items: everything is independent, so the whole map runs in
    // parallel. Cuts a 4-item meal from ~8 sequential Notion round-trips to
    // ~2 round-trip depth.
    // meal_log_items write dropped 2026-07-12 (decision B4) — table and data retained, re-add here if per-item history ships.
    const results = await Promise.all(
      body.items.map(async (item) => {
        const foodItemIdPromise = resolveFoodItemId(
          item,
          body.mealType,
          storage,
          library,
          claimedLibraryNames
        );

        const logIdPromise = storage.createDailyLog({
          date: body.date,
          mealType: body.mealType,
          inputMethod: body.inputMethod,
          nutrients: item.nutrients,
          hungerLevel: body.hungerLevel,
          notes: body.notes,
          name: item.name,
        });

        const [, logId] = await Promise.all([
          foodItemIdPromise,
          logIdPromise,
        ]);

        return { logId };
      })
    );

    const logIds = results.map((r) => r.logId);
    const totalNutrients = sumNutrients(body.items.map((item) => item.nutrients));
    return NextResponse.json({ logId: logIds[0], logIds, totalNutrients });
  } catch (error) {
    console.error("Meal logging error:", error);
    return NextResponse.json({ error: "Failed to log meal" }, { status: 500 });
  }
}
