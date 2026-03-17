"use client";

import { useState } from "react";
import type { AnalyzedFood, NutrientValues } from "@/lib/types";
import { NUTRIENT_LABELS, NUTRIENT_UNITS, NUTRIENT_KEYS } from "@/lib/constants";

interface NutritionBreakdownProps {
  items: AnalyzedFood[];
  onConfirm: (adjustedItems: AnalyzedFood[]) => void;
  onCancel: () => void;
  onToggleSave: (index: number) => void;
  saveFlags: boolean[];
}

function scaleNutrients(nutrients: NutrientValues, factor: number): NutrientValues {
  const result = {} as any;
  for (const key of NUTRIENT_KEYS) {
    result[key] = Math.round(nutrients[key] * factor * 10) / 10;
  }
  return result as NutrientValues;
}

export function NutritionBreakdown({
  items: initialItems,
  onConfirm,
  onCancel,
  onToggleSave,
  saveFlags,
}: NutritionBreakdownProps) {
  // Track quantity multipliers per item (1 = original, 0.5 = half, 2 = double)
  const [multipliers, setMultipliers] = useState<number[]>(initialItems.map(() => 1));

  const adjustedItems = initialItems.map((item, idx) => {
    const m = multipliers[idx];
    if (m === 1) return item;
    return {
      ...item,
      quantity: item.quantity * m,
      servingSize: Math.round(item.servingSize * m),
      nutrients: scaleNutrients(item.nutrients, m),
    };
  });

  const totalCalories = adjustedItems.reduce((sum, i) => sum + i.nutrients.calories, 0);
  const totalProtein = adjustedItems.reduce((sum, i) => sum + i.nutrients.protein, 0);

  const updateMultiplier = (idx: number, value: number) => {
    setMultipliers((prev) => {
      const next = [...prev];
      next[idx] = value;
      return next;
    });
  };

  const QUICK_OPTIONS = [
    { label: "¼", value: 0.25 },
    { label: "½", value: 0.5 },
    { label: "1×", value: 1 },
    { label: "1½", value: 1.5 },
    { label: "2×", value: 2 },
  ];

  return (
    <div className="space-y-4">
      <h3 className="font-display text-xl font-bold">Confirm your meal</h3>

      {adjustedItems.map((item, idx) => (
        <div key={idx} className="bg-surface rounded-2xl p-4 space-y-3">
          <div className="flex justify-between items-start">
            <div className="flex-1">
              <p className="font-semibold text-sm">{item.name}</p>
              <p className="text-xs text-text-subtle mt-0.5">
                {initialItems[idx].portionDescription}
                {multipliers[idx] !== 1 && ` (×${multipliers[idx]})`}
              </p>
            </div>
            <div className="text-right">
              <p className="font-display text-lg font-bold">{Math.round(item.nutrients.calories)}</p>
              <p className="text-xs text-text-subtle">kcal</p>
            </div>
          </div>

          {/* Quantity adjuster */}
          <div>
            <p className="text-[10px] text-text-subtle uppercase tracking-wider mb-2">Quantity</p>
            <div className="flex gap-1.5">
              {QUICK_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  onClick={() => updateMultiplier(idx, opt.value)}
                  className={`flex-1 py-1.5 rounded-xl text-xs font-medium transition-all duration-150 ${
                    multipliers[idx] === opt.value
                      ? "bg-text-primary text-white"
                      : "bg-white text-text-secondary"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            {/* Serving size detail — secondary */}
            <div className="flex items-center gap-2 mt-2">
              <input
                type="number"
                value={Math.round(initialItems[idx].servingSize * multipliers[idx])}
                onChange={(e) => {
                  const grams = Number(e.target.value);
                  if (grams > 0 && initialItems[idx].servingSize > 0) {
                    updateMultiplier(idx, grams / initialItems[idx].servingSize);
                  }
                }}
                className="w-20 bg-white rounded-xl px-3 py-1.5 text-xs text-text-subtle text-center focus:outline-none focus:ring-1 focus:ring-text-primary"
              />
              <span className="text-[10px] text-text-subtle">Serving size (g)</span>
            </div>
          </div>

          {/* Key macros */}
          <div className="grid grid-cols-4 gap-1.5 text-center text-xs">
            {(["protein", "carbs", "fat", "fiber"] as const).map((key) => (
              <div key={key} className="bg-white rounded-xl px-2 py-2">
                <p className="text-[10px] text-text-subtle">{NUTRIENT_LABELS[key]}</p>
                <p className="font-semibold mt-0.5">{item.nutrients[key]}{NUTRIENT_UNITS[key]}</p>
              </div>
            ))}
          </div>

          {/* Confidence + save */}
          <div className="flex justify-between items-center">
            <p className="text-[10px] text-text-subtle">
              {item.confidence} confidence
              {item.matchedFoodId && " · from library"}
            </p>
            {!item.matchedFoodId && (
              <label className="flex items-center gap-1.5 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={saveFlags[idx]}
                  onChange={() => onToggleSave(idx)}
                  className="rounded"
                />
                Save
              </label>
            )}
          </div>
        </div>
      ))}

      {/* Totals */}
      <div className="bg-surface rounded-2xl px-4 py-3 flex justify-between items-center">
        <span className="text-sm font-semibold">Total</span>
        <span className="font-display text-lg font-bold">
          {Math.round(totalCalories)} kcal
          <span className="text-sm text-text-subtle font-normal ml-2">{Math.round(totalProtein)}g P</span>
        </span>
      </div>

      {/* Actions */}
      <div className="flex gap-3">
        <button
          onClick={onCancel}
          className="flex-1 py-3.5 bg-surface rounded-2xl text-sm text-text-secondary font-medium"
        >
          Cancel
        </button>
        <button
          onClick={() => onConfirm(adjustedItems)}
          className="flex-1 py-3.5 bg-text-primary text-white rounded-2xl text-sm font-medium active:scale-[0.98] transition-transform"
        >
          Log Meal
        </button>
      </div>
    </div>
  );
}
