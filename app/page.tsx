"use client";

import { useState, useEffect } from "react";
import { Header } from "@/components/layout/header";
import { CalorieRing } from "@/components/calorie-ring";
import { MacroBars } from "@/components/macro-bars";
import type { DailyTotals } from "@/lib/types";

export default function Home() {
  const [data, setData] = useState<DailyTotals | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/nutrition/today")
      .then((r) => {
        if (!r.ok) throw new Error("Failed to load");
        return r.json();
      })
      .then(setData)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <main className="px-6 pt-12">
        <Header />
        <div className="flex items-center justify-center h-64">
          <p className="text-text-subtle">Loading...</p>
        </div>
      </main>
    );
  }

  if (error || !data) {
    return (
      <main className="px-6 pt-12">
        <Header />
        <div className="flex flex-col items-center justify-center h-64 gap-2">
          <p className="text-text-subtle">
            {error === "Failed to load"
              ? "Set up your Notion databases and health profile to get started."
              : error}
          </p>
        </div>
      </main>
    );
  }

  const { nutrients, targets, meals } = data;

  return (
    <main className="px-6 pb-24">
      <Header />

      {/* Calorie Ring */}
      <div className="flex justify-center mt-4 relative">
        <CalorieRing consumed={nutrients.calories} target={targets.calories} />
      </div>

      {/* Macro Bars */}
      <div className="mt-8">
        <h2 className="text-sm text-text-subtle uppercase tracking-wide mb-3">
          Macros
        </h2>
        <MacroBars
          protein={{ consumed: nutrients.protein, target: targets.protein }}
          carbs={{ consumed: nutrients.carbs, target: targets.carbs }}
          fat={{ consumed: nutrients.fat, target: targets.fat }}
          saturatedFat={{ consumed: nutrients.saturatedFat, target: targets.saturatedFat }}
        />
      </div>

      {/* Meals logged today */}
      <div className="mt-8">
        <h2 className="text-sm text-text-subtle uppercase tracking-wide mb-3">
          Today&apos;s meals
        </h2>
        {meals.length === 0 ? (
          <p className="text-sm text-text-subtle">No meals logged yet today.</p>
        ) : (
          <div className="space-y-2">
            {meals.map((meal) => (
              <div
                key={meal.id}
                className="flex justify-between items-center border border-border rounded-lg px-4 py-3"
              >
                <div>
                  <p className="text-sm font-medium">{meal.mealType}</p>
                  <p className="text-xs text-text-subtle">{meal.inputMethod}</p>
                </div>
                <div className="text-right">
                  <p className="text-sm font-semibold">
                    {meal.nutrients.calories} kcal
                  </p>
                  <p className="text-xs text-text-subtle">
                    {meal.nutrients.protein}g protein
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Key micros */}
      <div className="mt-8">
        <h2 className="text-sm text-text-subtle uppercase tracking-wide mb-3">
          Key nutrients
        </h2>
        <div className="grid grid-cols-3 gap-2">
          {[
            { label: "Iron", value: nutrients.iron, target: targets.iron, unit: "mg" },
            { label: "Calcium", value: nutrients.calcium, target: targets.calcium, unit: "mg" },
            { label: "B12", value: nutrients.b12, target: targets.b12, unit: "mcg" },
            { label: "Vit D", value: nutrients.vitaminD, target: targets.vitaminD, unit: "IU" },
            { label: "Fiber", value: nutrients.fiber, target: targets.fiber, unit: "g" },
            { label: "Magnesium", value: nutrients.magnesium, target: targets.magnesium, unit: "mg" },
          ].map(({ label, value, target, unit }) => (
            <div key={label} className="bg-gray-50 rounded-lg p-3 text-center">
              <p className="text-xs text-text-subtle">{label}</p>
              <p className="text-sm font-semibold mt-1">
                {value}
                <span className="text-text-subtle font-normal">/{target}{unit}</span>
              </p>
            </div>
          ))}
        </div>
      </div>
    </main>
  );
}
