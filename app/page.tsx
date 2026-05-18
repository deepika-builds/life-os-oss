"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { CalendarStrip } from "@/components/calendar-strip";
import { CalorieRing } from "@/components/calorie-ring";
import { MacroBars } from "@/components/macro-bars";
import { StepsRing } from "@/components/steps-ring";
import type { DailyTotals, DailyNutritionLog, NutrientValues } from "@/lib/types";
import type { FitnessEntry } from "@/lib/fitness";
import { NUTRIENT_KEYS } from "@/lib/constants";
import { ActionFab } from "@/components/action-fab";
import { localDateString } from "@/lib/date";

const fadeInUp = {
  hidden: { opacity: 0, y: 16 },
  visible: { opacity: 1, y: 0 },
};

const staggerContainer = {
  hidden: {},
  visible: {
    transition: { staggerChildren: 0.06 },
  },
};

interface FitnessData {
  today: FitnessEntry | null;
  week: FitnessEntry[];
}

function todayStr(): string {
  return localDateString();
}

function scaleNutrients(nutrients: NutrientValues, factor: number): NutrientValues {
  const result = {} as Record<string, number>;
  for (const key of NUTRIENT_KEYS) {
    result[key] = Math.round((nutrients as unknown as Record<string, number>)[key] * factor * 10) / 10;
  }
  return result as unknown as NutrientValues;
}

export default function Home() {
  const [selectedDate, setSelectedDate] = useState(todayStr);
  const [data, setData] = useState<DailyTotals | null>(null);
  const [fitness, setFitness] = useState<FitnessData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Expanded meal card state
  const [expandedMealId, setExpandedMealId] = useState<string | null>(null);
  const [editMultiplier, setEditMultiplier] = useState<number>(1);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [actionLoading, setActionLoading] = useState(false);

  const loadData = useCallback((date: string) => {
    setLoading(true);
    setError(null);
    setExpandedMealId(null);
    setDeleteConfirmId(null);

    const timeout = (ms: number) => new Promise((_, reject) => setTimeout(() => reject(new Error("Timeout")), ms));

    Promise.all([
      Promise.race([
        fetch(`/api/nutrition/today?date=${date}`)
          .then((r) => {
            if (!r.ok) throw new Error("Failed to load");
            return r.json();
          }),
        timeout(10000),
      ]),
      fetch(`/api/fitness?date=${date}`)
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
    ])
      .then(([nutritionData, fitnessData]) => {
        setData(nutritionData);
        setFitness(fitnessData);
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    loadData(selectedDate);
  }, [selectedDate, loadData]);

  // Refetch when a meal is logged via voice
  useEffect(() => {
    const handler = () => loadData(selectedDate);
    window.addEventListener("meal-logged", handler);
    return () => window.removeEventListener("meal-logged", handler);
  }, [selectedDate, loadData]);

  const handleDateChange = (date: string) => {
    setSelectedDate(date);
    window.dispatchEvent(new CustomEvent("date-changed", { detail: date }));
  };

  const toggleMealExpand = (mealId: string) => {
    if (expandedMealId === mealId) {
      setExpandedMealId(null);
      setDeleteConfirmId(null);
    } else {
      setExpandedMealId(mealId);
      setEditMultiplier(1);
      setDeleteConfirmId(null);
    }
  };

  const handleDeleteMeal = async (mealId: string) => {
    setActionLoading(true);
    try {
      const res = await fetch(`/api/nutrition/log/${mealId}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Delete failed");
      loadData(selectedDate);
    } catch {
      // silently fail — user will see the meal still there
    } finally {
      setActionLoading(false);
      setDeleteConfirmId(null);
      setExpandedMealId(null);
    }
  };

  const handleEditMeal = async (meal: DailyNutritionLog) => {
    if (editMultiplier === 1) return; // no change
    setActionLoading(true);
    try {
      const scaledNutrients = scaleNutrients(meal.nutrients, editMultiplier);
      const res = await fetch(`/api/nutrition/log/${meal.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nutrients: scaledNutrients }),
      });
      if (!res.ok) throw new Error("Update failed");
      loadData(selectedDate);
    } catch {
      // silently fail
    } finally {
      setActionLoading(false);
      setExpandedMealId(null);
    }
  };

  const QUICK_OPTIONS = [
    { label: "¼", value: 0.25 },
    { label: "½", value: 0.5 },
    { label: "1×", value: 1 },
    { label: "1½", value: 1.5 },
    { label: "2×", value: 2 },
  ];

  if (loading) {
    return (
      <main className="px-6">
        <CalendarStrip selectedDate={selectedDate} onDateChange={handleDateChange} />
        <div className="flex items-center justify-center h-64">
          <div className="w-6 h-6 border-2 border-text-primary border-t-transparent rounded-full animate-spin" />
        </div>
      </main>
    );
  }

  if (error || !data) {
    return (
      <main className="px-6">
        <CalendarStrip selectedDate={selectedDate} onDateChange={handleDateChange} />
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
      <CalendarStrip selectedDate={selectedDate} onDateChange={handleDateChange} />

      <motion.div
        variants={staggerContainer}
        initial="hidden"
        animate="visible"
        key={selectedDate}
      >

      {/* Calorie Ring */}
      <motion.div variants={fadeInUp}>
      <div className="flex justify-center mt-6">
        <CalorieRing consumed={nutrients.calories} target={targets.calories} />
      </div>
      </motion.div>

      {/* Macro Cards */}
      <motion.div variants={fadeInUp}>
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
          meals={meals}
        />
      </div>
      </motion.div>

      {/* Fitness Summary */}
      <motion.div variants={fadeInUp}>
      <Link href="/fitness" className="block mt-8">
        <h2 className="text-xs text-text-subtle uppercase tracking-widest mb-3 px-1">
          Fitness
        </h2>
        <div className="grid grid-cols-2 gap-3">
          {/* Steps box */}
          <div className="bg-surface rounded-2xl p-4 flex flex-col items-center gap-2 transition-all duration-200 active:scale-[0.98]">
            <StepsRing steps={fitness?.today?.steps ?? 0} target={10_000} size={80} />
            <div className="text-center">
              <p className="font-display text-xl font-bold">{fitness?.today?.steps ?? 0}</p>
              <p className="text-[10px] text-text-subtle uppercase tracking-wider">Steps</p>
            </div>
          </div>
          {/* Active Calories box */}
          <div className="bg-surface rounded-2xl p-4 flex flex-col justify-between transition-all duration-200 active:scale-[0.98]">
            <p className="text-xs text-text-subtle uppercase tracking-wider">Active Cal</p>
            <p className="font-display text-3xl font-bold mt-2">{fitness?.today?.activeCalories ?? 0}</p>
            {fitness?.today?.workouts && fitness.today.workouts.length > 0 && (
              <p className="text-xs text-text-secondary mt-2">
                {fitness.today.workouts.map((w) => w.type).join(", ")}
              </p>
            )}
            {(!fitness?.today?.workouts || fitness.today.workouts.length === 0) && (
              <p className="text-xs text-text-subtle mt-2">No workouts yet</p>
            )}
          </div>
        </div>
      </Link>
      </motion.div>

      {/* Meals logged today */}
      <motion.div variants={fadeInUp}>
      <div className="mt-8">
        <h2 className="text-xs text-text-subtle uppercase tracking-widest mb-3 px-1">
          Meals
        </h2>

        {/* Calorie split by meal type */}
        {meals.length > 0 && (() => {
          const totalCal = meals.reduce((s, m) => s + m.nutrients.calories, 0);
          if (totalCal === 0) return null;
          const MEAL_COLORS: Record<string, string> = {
            Breakfast: "#404040",
            "Mid Morning Snack": "#5a5a5a",
            Lunch: "#6b6b6b",
            Dinner: "#999999",
            "Evening Snack": "#b0b0b0",
            Snack: "#bbbbbb",
            Supplement: "#d9d9d9",
          };
          const groups: { type: string; cal: number; pct: number }[] = [];
          const byType: Record<string, number> = {};
          for (const m of meals) {
            byType[m.mealType] = (byType[m.mealType] || 0) + m.nutrients.calories;
          }
          for (const [type, cal] of Object.entries(byType)) {
            groups.push({ type, cal, pct: Math.round((cal / totalCal) * 100) });
          }
          return (
            <div className="mb-4">
              <div className="flex h-2.5 rounded-full overflow-hidden">
                {groups.map((g) => (
                  <div
                    key={g.type}
                    style={{ width: `${g.pct}%`, backgroundColor: MEAL_COLORS[g.type] || "#ccc" }}
                    className="transition-all duration-500"
                  />
                ))}
              </div>
              <div className="flex gap-3 mt-1.5 flex-wrap">
                {groups.map((g) => (
                  <span key={g.type} className="flex items-center gap-1 text-[10px] text-text-subtle">
                    <span
                      className="w-2 h-2 rounded-full inline-block"
                      style={{ backgroundColor: MEAL_COLORS[g.type] || "#ccc" }}
                    />
                    {g.type} {g.pct}%
                  </span>
                ))}
              </div>
            </div>
          );
        })()}

        {meals.length === 0 ? (
          <div className="bg-surface rounded-2xl p-6 text-center">
            <p className="text-text-subtle text-sm">No meals logged yet</p>
            <p className="text-text-subtle text-xs mt-1">Tap Log to add your first meal</p>
          </div>
        ) : (
          <div className="space-y-2">
            {meals.map((meal) => {
              const isExpanded = expandedMealId === meal.id;
              const isDeleting = deleteConfirmId === meal.id;
              const swipeId = `swipe-${meal.id}`;

              return (
                <div key={meal.id} className="relative overflow-hidden rounded-2xl">
                  {/* Delete background (revealed on swipe) */}
                  <div className="absolute inset-0 bg-status-red flex items-center justify-end pr-6 rounded-2xl">
                    <button
                      onClick={() => handleDeleteMeal(meal.id)}
                      className="text-white text-sm font-medium"
                    >
                      Delete
                    </button>
                  </div>

                  {/* Swipeable card */}
                  <div
                    id={swipeId}
                    className="relative bg-surface rounded-2xl transition-transform duration-200 touch-pan-y"
                    onTouchStart={(e) => {
                      const el = e.currentTarget;
                      const startX = e.touches[0].clientX;
                      let currentX = 0;

                      const onMove = (ev: TouchEvent) => {
                        const diff = ev.touches[0].clientX - startX;
                        if (diff < 0) {
                          currentX = Math.max(diff, -100);
                          el.style.transform = `translateX(${currentX}px)`;
                          el.style.transition = "none";
                        }
                      };

                      const onEnd = () => {
                        el.style.transition = "transform 0.2s ease-out";
                        if (currentX < -60) {
                          el.style.transform = "translateX(-80px)";
                        } else {
                          el.style.transform = "translateX(0)";
                        }
                        document.removeEventListener("touchmove", onMove);
                        document.removeEventListener("touchend", onEnd);
                      };

                      document.addEventListener("touchmove", onMove, { passive: true });
                      document.addEventListener("touchend", onEnd);
                    }}
                  >
                    {/* Meal summary row */}
                    <button
                      onClick={() => toggleMealExpand(meal.id)}
                      className="w-full px-4 py-3.5 flex justify-between items-center active:scale-[0.98] transition-transform"
                    >
                      <div className="text-left flex-1 min-w-0 mr-3">
                        <p className="text-sm font-semibold truncate">
                          {meal.name || meal.mealType}
                        </p>
                        <p className="text-xs text-text-subtle mt-0.5">{meal.mealType}</p>
                        {meal.items && meal.items.length > 0 && (
                          <p className="text-[10px] text-text-subtle mt-0.5 truncate">
                            {meal.items.map((it) => {
                              const qty = it.quantity !== 1 ? `${it.quantity}x ` : "";
                              return `${qty}${it.portionDescription || it.foodItem?.customPortion || ""}`;
                            }).filter(Boolean).join(" + ")}
                          </p>
                        )}
                      </div>
                      <div className="text-right flex items-center gap-2">
                        <div>
                          <p className="font-display text-lg font-bold">
                            {meal.nutrients.calories}
                          </p>
                          <p className="text-xs text-text-subtle">
                            {meal.nutrients.protein}g protein
                          </p>
                        </div>
                        <svg
                          className={`w-4 h-4 text-text-subtle transition-transform duration-200 ${isExpanded ? "rotate-180" : ""}`}
                          viewBox="0 0 16 16"
                          fill="none"
                        >
                          <path d="M4 6L8 10L12 6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                        </svg>
                      </div>
                    </button>

                  {/* Expanded details */}
                  {isExpanded && (
                    <div className="px-4 pb-4 space-y-3">
                      {/* Macro summary */}
                      <div className="grid grid-cols-4 gap-1.5 text-center text-xs">
                        {(["protein", "carbs", "fat", "fiber"] as const).map((key) => (
                          <div key={key} className="bg-white rounded-xl px-2 py-2">
                            <p className="text-[10px] text-text-subtle capitalize">{key}</p>
                            <p className="font-semibold mt-0.5">
                              {meal.nutrients[key]}g
                            </p>
                          </div>
                        ))}
                      </div>

                      {/* Edit quantity */}
                      <div>
                        <p className="text-[10px] text-text-subtle uppercase tracking-wider mb-2">
                          Adjust quantity
                        </p>
                        <div className="flex gap-1.5">
                          {QUICK_OPTIONS.map((opt) => (
                            <button
                              key={opt.value}
                              onClick={() => setEditMultiplier(opt.value)}
                              className={`flex-1 py-1.5 rounded-xl text-xs font-medium transition-all duration-150 ${
                                editMultiplier === opt.value
                                  ? "bg-text-primary text-white"
                                  : "bg-white text-text-secondary"
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                        {editMultiplier !== 1 && (
                          <div className="flex items-center justify-between mt-2">
                            <p className="text-xs text-text-subtle">
                              New total: {Math.round(meal.nutrients.calories * editMultiplier)} kcal,{" "}
                              {Math.round(meal.nutrients.protein * editMultiplier)}g protein
                            </p>
                            <button
                              onClick={() => handleEditMeal(meal)}
                              disabled={actionLoading}
                              className="px-3 py-1.5 bg-text-primary text-white rounded-xl text-xs font-medium disabled:opacity-50"
                            >
                              {actionLoading ? "Saving..." : "Update"}
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Delete */}
                      <div className="pt-1">
                        {isDeleting ? (
                          <div className="flex items-center justify-between">
                            <p className="text-xs text-text-subtle">Remove this meal?</p>
                            <div className="flex gap-2">
                              <button
                                onClick={() => setDeleteConfirmId(null)}
                                className="px-3 py-1.5 bg-white rounded-xl text-xs font-medium text-text-secondary"
                              >
                                Cancel
                              </button>
                              <button
                                onClick={() => handleDeleteMeal(meal.id)}
                                disabled={actionLoading}
                                className="px-3 py-1.5 bg-white rounded-xl text-xs font-medium text-status-red disabled:opacity-50"
                              >
                                {actionLoading ? "Deleting..." : "Confirm"}
                              </button>
                            </div>
                          </div>
                        ) : (
                          <button
                            onClick={() => setDeleteConfirmId(meal.id)}
                            className="text-xs text-status-red font-medium"
                          >
                            Delete meal
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
      </motion.div>

      {/* Key Nutrients */}
      <motion.div variants={fadeInUp}>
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
      </motion.div>

      </motion.div>

      <ActionFab selectedDate={selectedDate} />
    </main>
  );
}
