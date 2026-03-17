"use client";

import type { FoodItem } from "@/lib/types";

interface MealCardProps {
  food: FoodItem;
  onSelect: (food: FoodItem) => void;
}

export function MealCard({ food, onSelect }: MealCardProps) {
  return (
    <button
      onClick={() => onSelect(food)}
      className="border border-border rounded-lg p-3 text-left hover:bg-gray-50 transition-colors"
    >
      <p className="font-medium text-sm truncate">{food.name}</p>
      <p className="text-xs text-text-subtle mt-1">{food.customPortion}</p>
      <div className="flex gap-3 mt-2 text-xs text-text-subtle">
        <span>{food.nutrients.calories} kcal</span>
        <span>{food.nutrients.protein}g P</span>
      </div>
    </button>
  );
}
