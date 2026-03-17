"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { Header } from "@/components/layout/header";
import { CalorieRing } from "@/components/calorie-ring";
import { MacroBars } from "@/components/macro-bars";
import { StepsRing } from "@/components/steps-ring";
import type { DailyTotals } from "@/lib/types";
import type { FitnessEntry } from "@/lib/fitness";

interface FitnessData {
  today: FitnessEntry | null;
  week: FitnessEntry[];
}

export default function Home() {
  const [data, setData] = useState<DailyTotals | null>(null);
  const [fitness, setFitness] = useState<FitnessData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      fetch("/api/nutrition/today")
        .then((r) => {
          if (!r.ok) throw new Error("Failed to load");
          return r.json();
        }),
      fetch("/api/fitness")
        .then((r) => r.ok ? r.json() : null)
        .catch(() => null),
    ])
      .then(([nutritionData, fitnessData]) => {
        setData(nutritionData);
        setFitness(fitnessData);
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <main className="px-6">
        <Header />
        <div className="flex items-center justify-center h-64">
          <div className="w-6 h-6 border-2 border-text-primary border-t-transparent rounded-full animate-spin" />
        </div>
      </main>
    );
  }

  if (error || !data) {
    return (
      <main className="px-6">
        <Header />
        <div className="flex flex-col items-center justify-center h-64 gap-3">
          <p className="text-text-subtle text-sm text-center max-w-xs">
            {error === "Failed to load"
              ? "Connect your Notion databases to get started."
              : error}
          </p>
        </div>
      </main>
    );
  }

  const { nutrients, targets, meals } = data;

  return (
    <main className="px-5 pb-28">
      <Header />

      {/* Calorie Ring */}
      <div className="flex justify-center mt-6">
        <CalorieRing consumed={nutrients.calories} target={targets.calories} />
      </div>

      {/* Macro Cards */}
      <div className="mt-8">
        <h2 className="text-xs text-text-subtle uppercase tracking-widest mb-3 px-1">
          Macros
        </h2>
        <MacroBars
          protein={{ consumed: nutrients.protein, target: targets.protein }}
          carbs={{ consumed: nutrients.carbs, target: targets.carbs }}
          fat={{ consumed: nutrients.fat, target: targets.fat }}
          fiber={{ consumed: nutrients.fiber, target: targets.fiber }}
          saturatedFat={{ consumed: nutrients.saturatedFat, target: targets.saturatedFat }}
        />
      </div>

      {/* Fitness Summary */}
      {fitness?.today && (
        <Link href="/fitness" className="block mt-8">
          <h2 className="text-xs text-text-subtle uppercase tracking-widest mb-3 px-1">
            Fitness
          </h2>
          <div className="bg-surface rounded-2xl p-5 flex items-center gap-6 transition-all duration-200 active:scale-[0.98]">
            <StepsRing steps={fitness.today.steps} target={10_000} size={90} />
            <div className="flex-1 space-y-2">
              <div>
                <p className="text-[10px] text-text-subtle uppercase tracking-wider">Active Cal</p>
                <p className="font-display text-xl font-bold">{fitness.today.activeCalories}</p>
              </div>
              {fitness.today.workouts.length > 0 && (
                <div>
                  <p className="text-[10px] text-text-subtle uppercase tracking-wider">Workouts</p>
                  <p className="text-sm text-text-secondary">
                    {fitness.today.workouts.map((w) => w.type).join(", ")}
                  </p>
                </div>
              )}
            </div>
            <span className="text-text-subtle text-lg">&rsaquo;</span>
          </div>
        </Link>
      )}

      {!fitness?.today && (
        <Link href="/fitness" className="block mt-8">
          <h2 className="text-xs text-text-subtle uppercase tracking-widest mb-3 px-1">
            Fitness
          </h2>
          <div className="bg-surface rounded-2xl p-6 text-center transition-all duration-200 active:scale-[0.98]">
            <p className="text-text-subtle text-sm">No fitness data yet</p>
            <p className="text-text-subtle text-xs mt-1">Tap to log steps and workouts</p>
          </div>
        </Link>
      )}

      {/* Meals logged today */}
      <div className="mt-8">
        <h2 className="text-xs text-text-subtle uppercase tracking-widest mb-3 px-1">
          Meals
        </h2>
        {meals.length === 0 ? (
          <div className="bg-surface rounded-2xl p-6 text-center">
            <p className="text-text-subtle text-sm">No meals logged yet</p>
            <p className="text-text-subtle text-xs mt-1">Tap Log to add your first meal</p>
          </div>
        ) : (
          <div className="space-y-2">
            {meals.map((meal) => (
              <div
                key={meal.id}
                className="bg-surface rounded-2xl px-4 py-3.5 flex justify-between items-center transition-all duration-200 active:scale-[0.98]"
              >
                <div>
                  <p className="text-sm font-semibold">{meal.mealType}</p>
                  <p className="text-xs text-text-subtle mt-0.5">{meal.inputMethod}</p>
                </div>
                <div className="text-right">
                  <p className="font-display text-lg font-bold">
                    {meal.nutrients.calories}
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

      {/* Key Nutrients */}
      <div className="mt-8">
        <h2 className="text-xs text-text-subtle uppercase tracking-widest mb-3 px-1">
          Nutrients
        </h2>
        <div className="grid grid-cols-3 gap-2">
          {[
            { label: "Iron", value: nutrients.iron, target: targets.iron, unit: "mg" },
            { label: "Calcium", value: nutrients.calcium, target: targets.calcium, unit: "mg" },
            { label: "B12", value: nutrients.b12, target: targets.b12, unit: "mcg" },
            { label: "Vit D", value: nutrients.vitaminD, target: targets.vitaminD, unit: "IU" },
            { label: "Zinc", value: nutrients.zinc, target: targets.zinc, unit: "mg" },
            { label: "Magnesium", value: nutrients.magnesium, target: targets.magnesium, unit: "mg" },
          ].map(({ label, value, target, unit }) => {
            const pct = target > 0 ? Math.min((value / target) * 100, 100) : 0;
            return (
              <div key={label} className="bg-surface rounded-2xl p-3 text-center">
                <p className="text-[10px] text-text-subtle uppercase tracking-wider">{label}</p>
                <p className="font-display text-lg font-bold mt-1">{value}</p>
                <div className="h-1 bg-white rounded-full mt-2 overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-700"
                    style={{
                      width: `${pct}%`,
                      backgroundColor: pct >= 80 ? "#34D399" : pct >= 40 ? "#FBBF24" : "#F87171",
                    }}
                  />
                </div>
                <p className="text-[10px] text-text-subtle mt-1">{target}{unit}</p>
              </div>
            );
          })}
        </div>
      </div>
    </main>
  );
}
