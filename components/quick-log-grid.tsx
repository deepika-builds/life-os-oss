"use client";

import type { FoodItem } from "@/lib/types";
import { MealCard } from "./meal-card";

interface QuickLogGridProps {
  foods: FoodItem[];
  onSelect: (food: FoodItem) => void;
}

export function QuickLogGrid({ foods, onSelect }: QuickLogGridProps) {
  const staples = foods.filter((f) => f.frequency === "Daily Staple");
  const regulars = foods.filter((f) => f.frequency === "Regular");
  const rest = foods.filter((f) => f.frequency === "Occasional");

  return (
    <div className="space-y-4">
      {staples.length > 0 && (
        <div>
          <p className="text-xs text-text-subtle uppercase tracking-wide mb-2">
            Daily staples
          </p>
          <div className="grid grid-cols-2 gap-2">
            {staples.map((f) => (
              <MealCard key={f.id} food={f} onSelect={onSelect} />
            ))}
          </div>
        </div>
      )}
      {regulars.length > 0 && (
        <div>
          <p className="text-xs text-text-subtle uppercase tracking-wide mb-2">
            Regulars
          </p>
          <div className="grid grid-cols-2 gap-2">
            {regulars.map((f) => (
              <MealCard key={f.id} food={f} onSelect={onSelect} />
            ))}
          </div>
        </div>
      )}
      {rest.length > 0 && (
        <div>
          <p className="text-xs text-text-subtle uppercase tracking-wide mb-2">
            Other saved
          </p>
          <div className="grid grid-cols-2 gap-2">
            {rest.map((f) => (
              <MealCard key={f.id} food={f} onSelect={onSelect} />
            ))}
          </div>
        </div>
      )}
      {foods.length === 0 && (
        <p className="text-sm text-text-subtle text-center py-8">
          No saved meals yet. Log your first meal to start building your library.
        </p>
      )}
    </div>
  );
}
