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

    const logIds: string[] = [];
    const itemIds: string[] = [];

    for (const item of body.items) {
      let foodItemId = item.foodItemId;
      if (!foodItemId && item.saveToLibrary) {
        foodItemId = await createFoodItem({
          name: item.name,
          category: body.mealType as any,
          cuisine: "Other", servingSize: item.servingSize,
          customPortion: item.portionDescription, nutrients: item.nutrients,
          frequency: "Occasional", source: "Home-cooked",
        });
      }

      const logId = await createDailyLog({
        date: body.date, mealType: body.mealType, inputMethod: body.inputMethod,
        nutrients: item.nutrients, hungerLevel: body.hungerLevel,
        notes: body.notes,
        name: item.name,
      });
      logIds.push(logId);

      const itemId = await createMealLogItem({
        parentLogId: logId, foodItemId: foodItemId ?? "",
        quantity: item.quantity, portionDescription: item.portionDescription,
        nutrients: item.nutrients,
      });
      itemIds.push(itemId);
    }

    const totalNutrients = sumNutrients(body.items.map((item) => item.nutrients));
    return NextResponse.json({ logId: logIds[0], logIds, itemIds, totalNutrients });
  } catch (error) {
    console.error("Meal logging error:", error);
    return NextResponse.json({ error: "Failed to log meal" }, { status: 500 });
  }
}
