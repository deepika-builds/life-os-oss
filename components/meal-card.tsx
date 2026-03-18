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
      className={`border rounded-lg p-3 text-left transition-colors relative ${
        selected
          ? "border-text-primary bg-text-primary/5"
          : "border-border hover:bg-gray-50"
      }`}
    >
      {selected && (
        <span className="absolute top-2 right-2 w-5 h-5 bg-text-primary text-white rounded-full flex items-center justify-center text-[10px] font-bold">
          &#10003;
        </span>
      )}
      <p className="font-medium text-sm truncate pr-5">{food.name}</p>
      <p className="text-xs text-text-subtle mt-1">{food.customPortion}</p>
      <div className="flex gap-3 mt-2 text-xs text-text-subtle">
        <span>{food.nutrients.calories} kcal</span>
        <span>{food.nutrients.protein}g P</span>
      </div>
      {hasRecipe && (
        <p className="text-[10px] text-text-secondary mt-1.5 underline underline-offset-2">
          View recipe
        </p>
      )}
    </button>
  );
}
