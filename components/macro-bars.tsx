"use client";

import { useState } from "react";
import type { NutrientValues } from "@/lib/types";

interface MacroData {
  consumed: number;
  target: number;
}

interface MealContributor {
  name: string;
  value: number;
}

interface MacroBarsProps {
  protein: MacroData;
  carbs: MacroData;
  fat: MacroData;
  fiber: MacroData;
  saturatedFat: MacroData;
  meals?: Array<{ name?: string; mealType: string; nutrients: NutrientValues }>;
}

type NutrientKey = "protein" | "carbs" | "fat" | "fiber" | "saturatedFat";

function MacroCard({
  label,
  consumed,
  target,
  color,
  warn,
  contributors,
  nutrientKey,
}: {
  label: string;
  consumed: number;
  target: number;
  color: string;
  warn?: boolean;
  contributors?: MealContributor[];
  nutrientKey: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const pct = target > 0 ? Math.min((consumed / target) * 100, 100) : 0;
  const isOver = consumed > target;

  return (
    <button
      onClick={() => setExpanded(!expanded)}
      className="bg-surface rounded-2xl p-4 flex flex-col gap-2.5 text-left w-full transition-all duration-200 active:scale-[0.98]"
    >
      <div className="flex justify-between items-baseline">
        <span className="text-xs text-text-subtle uppercase tracking-wider">{label}</span>
        <span className="text-xs text-text-subtle tabular-nums">{target}g</span>
      </div>
      <div className="flex items-baseline gap-1">
        <span className="font-display text-2xl font-bold tracking-tight">{consumed}</span>
        <span className="text-sm text-text-subtle">g</span>
      </div>
      <div className="h-1.5 bg-white rounded-full overflow-hidden">
        <div
          className="h-full rounded-full transition-all duration-700 ease-out"
          style={{
            width: `${pct}%`,
            backgroundColor: isOver && warn ? "#F87171" : isOver ? "#FBBF24" : color,
          }}
        />
      </div>

      {/* Contributors breakdown */}
      {expanded && contributors && contributors.length > 0 && (
        <div className="mt-1 space-y-1.5 w-full">
          {contributors
            .filter((c) => c.value > 0)
            .sort((a, b) => b.value - a.value)
            .map((c, i) => (
              <div key={i} className="flex justify-between text-xs">
                <span className="text-text-secondary truncate mr-2">{c.name}</span>
                <span className="text-text-subtle tabular-nums shrink-0">{c.value}g</span>
              </div>
            ))}
        </div>
      )}
    </button>
  );
}

export function MacroBars({ protein, carbs, fat, fiber, saturatedFat, meals }: MacroBarsProps) {
  const getContributors = (key: NutrientKey): MealContributor[] => {
    if (!meals) return [];
    return meals.map((m) => ({
      name: m.name || m.mealType,
      value: Math.round(m.nutrients[key] * 10) / 10,
    }));
  };

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <MacroCard
          label="Protein" consumed={protein.consumed} target={protein.target}
          color="#0A0A0A" nutrientKey="protein" contributors={getContributors("protein")}
        />
        <MacroCard
          label="Carbs" consumed={carbs.consumed} target={carbs.target}
          color="#8A8A8A" nutrientKey="carbs" contributors={getContributors("carbs")}
        />
        <MacroCard
          label="Fat" consumed={fat.consumed} target={fat.target}
          color="#404040" nutrientKey="fat" contributors={getContributors("fat")}
        />
        <MacroCard
          label="Fiber" consumed={fiber.consumed} target={fiber.target}
          color="#34D399" nutrientKey="fiber" contributors={getContributors("fiber")}
        />
      </div>
      {/* Sat Fat — also tappable */}
      <SatFatBar saturatedFat={saturatedFat} contributors={getContributors("saturatedFat")} />
    </div>
  );
}

function SatFatBar({
  saturatedFat,
  contributors,
}: {
  saturatedFat: MacroData;
  contributors: MealContributor[];
}) {
  const [expanded, setExpanded] = useState(false);
  const pct = saturatedFat.target > 0
    ? Math.min((saturatedFat.consumed / saturatedFat.target) * 100, 100)
    : 0;
  const isOver = saturatedFat.consumed > saturatedFat.target;

  return (
    <button
      onClick={() => setExpanded(!expanded)}
      className="w-full bg-surface rounded-2xl p-3 text-left transition-all duration-200 active:scale-[0.98]"
    >
      <div className="flex items-center gap-3">
        <span className="text-xs text-text-subtle uppercase tracking-wider w-16">Sat. Fat</span>
        <div className="flex-1 h-1.5 bg-white rounded-full overflow-hidden">
          <div
            className="h-full rounded-full transition-all duration-700 ease-out"
            style={{
              width: `${pct}%`,
              backgroundColor: isOver ? "#F87171" : "#404040",
            }}
          />
        </div>
        <span className="text-xs tabular-nums text-text-secondary">
          {saturatedFat.consumed}/{saturatedFat.target}g
        </span>
      </div>

      {expanded && contributors.filter((c) => c.value > 0).length > 0 && (
        <div className="mt-2.5 space-y-1.5">
          {contributors
            .filter((c) => c.value > 0)
            .sort((a, b) => b.value - a.value)
            .map((c, i) => (
              <div key={i} className="flex justify-between text-xs">
                <span className="text-text-secondary truncate mr-2">{c.name}</span>
                <span className={`tabular-nums shrink-0 ${c.value > 3 ? "text-status-red" : "text-text-subtle"}`}>
                  {c.value}g
                </span>
              </div>
            ))}
        </div>
      )}
    </button>
  );
}
