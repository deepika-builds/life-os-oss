import { NextRequest, NextResponse } from "next/server";
import { createDailyLog, createMealLogItem, createFoodItem } from "@/lib/notion";
import { sumNutrients } from "@/lib/nutrition";
import type { LogMealRequest } from "@/lib/types";

export async function POST(request: NextRequest) {
  try {
    const body: LogMealRequest = await request.json();
    if (!body.date || !body.mealType || !body.items?.length) {
      return NextResponse.json({ error: "date, mealType, and items are required" }, { status: 400 });
    }

    // Per item: createFoodItem (optional) and createDailyLog run in parallel;
    // createMealLogItem waits on the daily log. Across items: everything is
    // independent, so the whole map runs in parallel. Cuts a 4-item meal
    // from ~12 sequential Notion round-trips to ~2 round-trip depth.
    const results = await Promise.all(
      body.items.map(async (item) => {
        const foodItemIdPromise =
          !item.foodItemId && item.saveToLibrary
            ? createFoodItem({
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

        const logIdPromise = createDailyLog({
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

        const itemId = await createMealLogItem({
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
