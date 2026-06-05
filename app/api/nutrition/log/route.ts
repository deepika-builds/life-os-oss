import { NextRequest, NextResponse } from "next/server";
import { getRequestStorage } from "@/lib/storage/request";
import { sumNutrients } from "@/lib/nutrition";
import type { LogMealRequest, NutrientValues } from "@/lib/types";
import { logMealSchema } from "@/lib/schemas/nutrition";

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

    // Per item: createFoodItem (optional) and createDailyLog run in parallel;
    // createMealLogItem waits on the daily log. Across items: everything is
    // independent, so the whole map runs in parallel. Cuts a 4-item meal
    // from ~12 sequential Notion round-trips to ~2 round-trip depth.
    const results = await Promise.all(
      body.items.map(async (item) => {
        const foodItemIdPromise =
          !item.foodItemId && item.saveToLibrary
            ? storage.createFoodItem({
                name: item.name,
                category: body.mealType as any,
                cuisine: "Other",
                servingSize: item.servingSize,
                customPortion: item.portionDescription,
                nutrients: item.nutrients,
                frequency: "Occasional",
                source: "Home-cooked",
              })
            : Promise.resolve(item.foodItemId);

        const logIdPromise = storage.createDailyLog({
          date: body.date,
          mealType: body.mealType,
          inputMethod: body.inputMethod,
          nutrients: item.nutrients,
          hungerLevel: body.hungerLevel,
          notes: body.notes,
          name: item.name,
        });

        const [foodItemId, logId] = await Promise.all([
          foodItemIdPromise,
          logIdPromise,
        ]);

        const itemId = await storage.createMealLogItem({
          parentLogId: logId,
          foodItemId: foodItemId ?? "",
          quantity: item.quantity,
          portionDescription: item.portionDescription,
          nutrients: item.nutrients,
        });

        return { logId, itemId };
      })
    );

    const logIds = results.map((r) => r.logId);
    const itemIds = results.map((r) => r.itemId);
    const totalNutrients = sumNutrients(body.items.map((item) => item.nutrients));
    return NextResponse.json({ logId: logIds[0], logIds, itemIds, totalNutrients });
  } catch (error) {
    console.error("Meal logging error:", error);
    return NextResponse.json({ error: "Failed to log meal" }, { status: 500 });
  }
}
