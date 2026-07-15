"use client";

import { useMemo, useState } from "react";
import { ReviewList } from "@/components/review-list";
import { useInstantLog } from "@/hooks/use-instant-log";
import { MEAL_TYPES, type MealType } from "@/lib/meal-time";
import { localDateString } from "@/lib/date";
import type { AnalyzedFood, NutrientValues } from "@/lib/types";

export interface VoiceConfirmMeal {
  name: string; calories: number; protein: number; carbs: number; fat: number; fiber: number; saturatedFat: number;
}

interface VoiceConfirmProps {
  message: string;
  meals: VoiceConfirmMeal[];
  mealType: string;
  selectedDate?: string;
  onDone: () => void;
  onCancel: () => void;
}

const zeroMicros: Omit<NutrientValues, "calories" | "protein" | "carbs" | "fat" | "fiber" | "saturatedFat"> = {
  sugar: 0, iron: 0, zinc: 0, magnesium: 0, calcium: 0, b12: 0, vitaminD: 0, folate: 0, potassium: 0, sodium: 0,
};

/** Voice meals are LLM estimates: tag source "estimate" so ReviewList shows the
 *  amber "check me" badge, and leave matchedFoodId unset so save-to-library
 *  defaults on (server-side dedupe-on-write keeps the library clean). */
function toAnalyzed(meals: VoiceConfirmMeal[]): AnalyzedFood[] {
  return meals.map((m) => ({
    name: m.name,
    quantity: 1,
    portionDescription: "1 serving",
    servingSize: 1,
    confidence: "low" as const,
    source: "estimate" as const,
    nutrients: {
      calories: m.calories, protein: m.protein, carbs: m.carbs,
      fat: m.fat, fiber: m.fiber, saturatedFat: m.saturatedFat, ...zeroMicros,
    },
  }));
}

export function VoiceConfirm({ message, meals, mealType, selectedDate, onDone, onCancel }: VoiceConfirmProps) {
  const [busy, setBusy] = useState(false);
  const { logItems } = useInstantLog();
  const items = useMemo(() => toAnalyzed(meals), [meals]);
  const safeMealType: MealType = (MEAL_TYPES as readonly string[]).includes(mealType)
    ? (mealType as MealType)
    : "Lunch";

  return (
    <div className="flex flex-col gap-3">
      {message && (
        <div className="bg-surface rounded-2xl p-3">
          <p className="text-xs text-text-subtle mb-1">Heard</p>
          <p className="text-sm text-text-primary">{message}</p>
        </div>
      )}
      <ReviewList
        items={items}
        mealType={safeMealType}
        busy={busy}
        onCancel={onCancel}
        onLogAll={async (adjusted, saveFlags) => {
          setBusy(true);
          const ok = await logItems(adjusted, saveFlags, {
            date: selectedDate ?? localDateString(),
            mealType: safeMealType,
            method: "Voice",
          });
          setBusy(false);
          if (ok) onDone();
        }}
      />
    </div>
  );
}
