"use client";

import type { FoodItem } from "@/lib/types";

interface MealCardProps {
  food: FoodItem;
  onToggle: (food: FoodItem) => void;
  selected?: boolean;
}

export function MealCard({ food, onToggle, selected }: MealCardProps) {
  const hasRecipe =
    food.customPortion &&
    (food.customPortion.includes("+") || food.customPortion.includes(","));

  return (
    <button
      onClick={() => onToggle(food)}
      className={`w-full flex items-center justify-between px-4 py-3 rounded-2xl text-left transition-colors ${
        selected
          ? "bg-text-primary/8 border border-text-primary/20"
          : "bg-surface border border-transparent"
      }`}
    >
      <div className="flex items-center gap-3 min-w-0 flex-1">
        {selected && (
          <span className="flex-shrink-0 w-5 h-5 bg-text-primary text-white rounded-full flex items-center justify-center text-[10px] font-bold">
            &#10003;
          </span>
        )}
        {!selected && (
          <span className="flex-shrink-0 w-5 h-5 rounded-full border border-border" />
        )}
        <div className="min-w-0">
          <p className="font-medium text-sm truncate">{food.name}</p>
          <p className="text-xs text-text-subtle truncate">{food.customPortion}</p>
        </div>
      </div>
      <div className="flex-shrink-0 text-right ml-3">
        <p className="text-sm font-semibold">{food.nutrients.calories}</p>
        <p className="text-[10px] text-text-subtle">kcal · {food.nutrients.protein}g P</p>
      </div>
    </button>
  );
}
