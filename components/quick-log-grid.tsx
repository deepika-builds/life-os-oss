"use client";

import { useState, useMemo } from "react";
import type { FoodItem } from "@/lib/types";
import { MealCard } from "./meal-card";

interface QuickLogGridProps {
  foods: FoodItem[];
  onSelectMultiple: (foods: FoodItem[]) => void;
}

export function QuickLogGrid({ foods, onSelectMultiple }: QuickLogGridProps) {
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const filtered = useMemo(() => {
    if (!search.trim()) return foods;
    const query = search.toLowerCase();
    return foods.filter((f) => f.name.toLowerCase().includes(query));
  }, [foods, search]);

  const staples = filtered.filter((f) => f.frequency === "Daily Staple");
  const regulars = filtered.filter((f) => f.frequency === "Regular");
  const rest = filtered.filter((f) => f.frequency === "Occasional");

  const toggleItem = (food: FoodItem) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(food.id)) {
        next.delete(food.id);
      } else {
        next.add(food.id);
      }
      return next;
    });
  };

  const handleLogSelected = () => {
    const selectedFoods = foods.filter((f) => selected.has(f.id));
    if (selectedFoods.length > 0) {
      onSelectMultiple(selectedFoods);
      setSelected(new Set());
    }
  };

  const selectedCount = selected.size;

  return (
    <div className="space-y-4 pb-20">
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
              <MealCard
                key={f.id}
                food={f}
                onToggle={toggleItem}
                selected={selected.has(f.id)}
              />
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
              <MealCard
                key={f.id}
                food={f}
                onToggle={toggleItem}
                selected={selected.has(f.id)}
              />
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
              <MealCard
                key={f.id}
                food={f}
                onToggle={toggleItem}
                selected={selected.has(f.id)}
              />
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

      {/* Floating log button */}
      {selectedCount > 0 && (
        <div className="fixed bottom-24 left-0 right-0 flex justify-center z-50 px-6">
          <button
            onClick={handleLogSelected}
            className="w-full max-w-md py-3.5 bg-text-primary text-white rounded-2xl text-sm font-medium shadow-lg active:scale-[0.98] transition-transform"
          >
            Log {selectedCount} {selectedCount === 1 ? "item" : "items"}
          </button>
        </div>
      )}
    </div>
  );
}
