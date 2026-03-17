"use client";

import { useState, useMemo } from "react";
import type { FoodItem } from "@/lib/types";
import { MealCard } from "./meal-card";

interface QuickLogGridProps {
  foods: FoodItem[];
  onSelect: (food: FoodItem) => void;
}

export function QuickLogGrid({ foods, onSelect }: QuickLogGridProps) {
  const [search, setSearch] = useState("");

  const filtered = useMemo(() => {
    if (!search.trim()) return foods;
    const query = search.toLowerCase();
    return foods.filter((f) => f.name.toLowerCase().includes(query));
  }, [foods, search]);

  const staples = filtered.filter((f) => f.frequency === "Daily Staple");
  const regulars = filtered.filter((f) => f.frequency === "Regular");
  const rest = filtered.filter((f) => f.frequency === "Occasional");

  return (
    <div className="space-y-4">
      <input
        type="text"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Search saved foods..."
        className="w-full bg-surface rounded-2xl px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-text-primary/20 placeholder:text-text-subtle"
      />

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
      {foods.length > 0 && filtered.length === 0 && (
        <p className="text-sm text-text-subtle text-center py-8">
          No foods matching &ldquo;{search}&rdquo;
        </p>
      )}
    </div>
  );
}
