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
    const totalNutrients = sumNutrients(body.items.map((item) => item.nutrients));
    // Build a readable name from the food items
    const foodNames = body.items.map((item) => item.name).join(", ");
    const logId = await createDailyLog({
      date: body.date, mealType: body.mealType, inputMethod: body.inputMethod,
      nutrients: totalNutrients, hungerLevel: body.hungerLevel,
      notes: body.notes,
      name: foodNames,
    });
    const itemIds: string[] = [];
    for (const item of body.items) {
      let foodItemId = item.foodItemId;
      if (!foodItemId && item.saveToLibrary) {
        foodItemId = await createFoodItem({
          name: item.name,
          category: body.mealType === "Whey" ? "Beverage" : body.mealType as any,
          cuisine: "Other", servingSize: item.servingSize,
          customPortion: item.portionDescription, nutrients: item.nutrients,
          frequency: "Occasional", source: "Home-cooked",
        });
      }
      const itemId = await createMealLogItem({
        parentLogId: logId, foodItemId: foodItemId ?? "",
        quantity: item.quantity, portionDescription: item.portionDescription,
        nutrients: item.nutrients,
      });
      itemIds.push(itemId);
    }
    return NextResponse.json({ logId, itemIds, totalNutrients });
  } catch (error) {
    console.error("Meal logging error:", error);
    return NextResponse.json({ error: "Failed to log meal" }, { status: 500 });
  }
}
