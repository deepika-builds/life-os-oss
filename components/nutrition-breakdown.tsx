"use client";

import type { AnalyzedFood } from "@/lib/types";
import { NUTRIENT_LABELS, NUTRIENT_UNITS } from "@/lib/constants";

interface NutritionBreakdownProps {
  items: AnalyzedFood[];
  onConfirm: () => void;
  onCancel: () => void;
  onToggleSave: (index: number) => void;
  saveFlags: boolean[];
}

export function NutritionBreakdown({
  items,
  onConfirm,
  onCancel,
  onToggleSave,
  saveFlags,
}: NutritionBreakdownProps) {
  const totalCalories = items.reduce((sum, i) => sum + i.nutrients.calories, 0);
  const totalProtein = items.reduce((sum, i) => sum + i.nutrients.protein, 0);

  return (
    <div className="space-y-4">
      <h3 className="font-semibold text-lg">Confirm your meal</h3>

      {items.map((item, idx) => (
        <div key={idx} className="border border-border rounded-lg p-4 space-y-3">
          <div className="flex justify-between items-start">
            <div>
              <p className="font-medium">{item.name}</p>
              <p className="text-sm text-text-subtle">{item.portionDescription}</p>
            </div>
            <div className="text-right">
              <p className="font-semibold">{item.nutrients.calories} kcal</p>
              <p className="text-sm text-text-subtle">{item.nutrients.protein}g protein</p>
            </div>
          </div>

          {/* Key macros */}
          <div className="grid grid-cols-4 gap-2 text-center text-xs">
            {(["protein", "carbs", "fat", "fiber"] as const).map((key) => (
              <div key={key} className="bg-gray-50 rounded px-2 py-1.5">
                <p className="text-text-subtle">{NUTRIENT_LABELS[key]}</p>
                <p className="font-medium">{item.nutrients[key]}{NUTRIENT_UNITS[key]}</p>
              </div>
            ))}
          </div>

          {/* Key micros */}
          <div className="grid grid-cols-3 gap-2 text-center text-xs">
            {(["iron", "calcium", "b12"] as const).map((key) => (
              <div key={key} className="bg-gray-50 rounded px-2 py-1.5">
                <p className="text-text-subtle">{NUTRIENT_LABELS[key]}</p>
                <p className="font-medium">{item.nutrients[key]}{NUTRIENT_UNITS[key]}</p>
              </div>
            ))}
          </div>

          {/* Confidence */}
          <p className="text-xs text-text-subtle">
            Confidence: {item.confidence}
            {item.matchedFoodId && " (matched from your library)"}
          </p>

          {/* Save to library toggle */}
          {!item.matchedFoodId && (
            <label className="flex items-center gap-2 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={saveFlags[idx]}
                onChange={() => onToggleSave(idx)}
                className="rounded"
              />
              Save to Food Library
            </label>
          )}
        </div>
      ))}

      {/* Totals */}
      <div className="border-t border-border pt-3 flex justify-between font-semibold">
        <span>Total</span>
        <span>{totalCalories} kcal | {totalProtein}g protein</span>
      </div>

      {/* Actions */}
      <div className="flex gap-3">
        <button
          onClick={onCancel}
          className="flex-1 py-3 border border-border rounded-lg text-text-subtle"
        >
          Cancel
        </button>
        <button
          onClick={onConfirm}
          className="flex-1 py-3 bg-text-primary text-white rounded-lg font-medium"
        >
          Log Meal
        </button>
      </div>
    </div>
  );
}
