"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { StepsRing } from "@/components/steps-ring";
import type { FitnessEntry, WorkoutType } from "@/lib/fitness";

interface FitnessData {
  today: FitnessEntry | null;
  week: FitnessEntry[];
}

const STEP_TARGET = 10_000;
const WORKOUT_TYPES: WorkoutType[] = ["Walk", "Run", "Gym", "Yoga", "Other"];

function getDayLabel(dateStr: string): string {
  const d = new Date(dateStr + "T00:00:00");
  return d.toLocaleDateString("en-US", { weekday: "short" });
}

function getBarColor(steps: number): string {
  if (steps >= 10_000) return "bg-emerald-400";
  if (steps >= 7_000) return "bg-amber-400";
  return "bg-red-400";
}

export default function FitnessPage() {
  const [data, setData] = useState<FitnessData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Manual entry state
  const [manualSteps, setManualSteps] = useState("");
  const [workoutType, setWorkoutType] = useState<WorkoutType>("Walk");
  const [workoutDuration, setWorkoutDuration] = useState("");
  const [workoutCalories, setWorkoutCalories] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetch("/api/fitness")
      .then((r) => {
        if (!r.ok) throw new Error("Failed to load");
        return r.json();
      })
      .then(setData)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  async function handleSave() {
    setSaving(true);
    try {
      const today = data?.today;
      const existingWorkouts = today?.workouts ?? [];
      const newWorkouts = [...existingWorkouts];

      if (workoutDuration && parseInt(workoutDuration) > 0) {
        newWorkouts.push({
          type: workoutType,
          duration: parseInt(workoutDuration),
          calories: parseInt(workoutCalories) || 0,
        });
      }

      const payload = {
        steps: manualSteps ? parseInt(manualSteps) : (today?.steps ?? 0),
        activeCalories: today?.activeCalories ?? 0,
        restingCalories: today?.restingCalories ?? 0,
        workouts: newWorkouts,
        moveRingPercent: today?.moveRingPercent ?? 0,
        exerciseRingPercent: today?.exerciseRingPercent ?? 0,
        standRingPercent: today?.standRingPercent ?? 0,
        vo2Max: today?.vo2Max ?? 0,
      };

      const r = await fetch("/api/fitness", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (!r.ok) throw new Error("Failed to save");

      // Refresh data
      const refreshed = await fetch("/api/fitness").then((r) => r.json());
      setData(refreshed);

      // Reset form
      setManualSteps("");
      setWorkoutDuration("");
      setWorkoutCalories("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <main className="px-5 pb-28">
        <div className="flex items-center justify-center h-64">
          <div className="w-6 h-6 border-2 border-text-primary border-t-transparent rounded-full animate-spin" />
        </div>
      </main>
    );
  }

  if (error && !data) {
    return (
      <main className="px-5 pb-28">
        <div className="flex flex-col items-center justify-center h-64 gap-3">
          <p className="text-text-subtle text-sm text-center max-w-xs">{error}</p>
        </div>
      </main>
    );
  }

  const today = data?.today;
  const week = data?.week ?? [];
  const steps = today?.steps ?? 0;
  const activeCal = today?.activeCalories ?? 0;
  const maxWeekSteps = Math.max(...week.map((d) => d.steps), STEP_TARGET);

  return (
    <main className="px-5 pb-28">
      {/* Header */}
      <div className="flex items-center justify-between pt-14 pb-4">
        <Link href="/" className="text-text-subtle text-sm">&larr; Today</Link>
        <h1 className="font-display text-lg font-bold">Fitness</h1>
        <div className="w-12" />
      </div>

      {/* Steps Ring */}
      <div className="flex justify-center mt-4">
        <StepsRing steps={steps} target={STEP_TARGET} size={160} />
      </div>

      {/* Active Calories */}
      <div className="flex justify-center mt-4">
        <div className="bg-surface rounded-2xl px-6 py-3 text-center">
          <p className="text-[10px] text-text-subtle uppercase tracking-wider">Active Calories</p>
          <p className="font-display text-2xl font-bold mt-1">{activeCal}</p>
        </div>
      </div>

      {/* Week Bar Chart */}
      <div className="mt-8">
        <h2 className="text-xs text-text-subtle uppercase tracking-widest mb-3 px-1">
          Last 7 Days
        </h2>
        <div className="bg-surface rounded-2xl p-4">
          <div className="flex items-end justify-between gap-2 h-32">
            {week.length === 0 ? (
              <p className="text-text-subtle text-sm text-center w-full py-8">No data yet</p>
            ) : (
              week.map((day) => {
                const heightPct = Math.max((day.steps / maxWeekSteps) * 100, 4);
                return (
                  <div key={day.date} className="flex flex-col items-center flex-1 gap-1">
                    <span className="text-[10px] text-text-secondary font-medium">
                      {day.steps >= 1000 ? `${(day.steps / 1000).toFixed(1)}k` : day.steps}
                    </span>
                    <div
                      className={`w-full max-w-[32px] rounded-t-lg transition-all duration-500 ${getBarColor(day.steps)}`}
                      style={{ height: `${heightPct}%` }}
                    />
                    <span className="text-[10px] text-text-subtle">{getDayLabel(day.date)}</span>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* Today's Workouts */}
      <div className="mt-8">
        <h2 className="text-xs text-text-subtle uppercase tracking-widest mb-3 px-1">
          Today&apos;s Workouts
        </h2>
        {(!today?.workouts || today.workouts.length === 0) ? (
          <div className="bg-surface rounded-2xl p-6 text-center">
            <p className="text-text-subtle text-sm">No workouts logged</p>
          </div>
        ) : (
          <div className="space-y-2">
            {today.workouts.map((w, i) => (
              <div key={i} className="bg-surface rounded-2xl px-4 py-3.5 flex justify-between items-center">
                <div>
                  <p className="text-sm font-semibold">{w.type}</p>
                  <p className="text-xs text-text-subtle mt-0.5">{w.duration} min</p>
                </div>
                <div className="text-right">
                  <p className="font-display text-lg font-bold">{w.calories}</p>
                  <p className="text-xs text-text-subtle">kcal</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Manual Entry */}
      <div className="mt-8">
        <h2 className="text-xs text-text-subtle uppercase tracking-widest mb-3 px-1">
          Manual Entry
        </h2>
        <div className="bg-surface rounded-2xl p-4 space-y-4">
          {/* Steps */}
          <div>
            <label className="text-xs text-text-secondary font-medium block mb-1">Steps</label>
            <input
              type="number"
              placeholder="e.g. 8500"
              value={manualSteps}
              onChange={(e) => setManualSteps(e.target.value)}
              className="w-full bg-white rounded-xl px-4 py-3 text-sm outline-none border border-transparent focus:border-text-primary/20 transition-colors"
            />
          </div>

          {/* Workout */}
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="text-xs text-text-secondary font-medium block mb-1">Workout</label>
              <select
                value={workoutType}
                onChange={(e) => setWorkoutType(e.target.value as WorkoutType)}
                className="w-full bg-white rounded-xl px-3 py-3 text-sm outline-none border border-transparent focus:border-text-primary/20 transition-colors"
              >
                {WORKOUT_TYPES.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs text-text-secondary font-medium block mb-1">Duration</label>
              <input
                type="number"
                placeholder="min"
                value={workoutDuration}
                onChange={(e) => setWorkoutDuration(e.target.value)}
                className="w-full bg-white rounded-xl px-3 py-3 text-sm outline-none border border-transparent focus:border-text-primary/20 transition-colors"
              />
            </div>
            <div>
              <label className="text-xs text-text-secondary font-medium block mb-1">Calories</label>
              <input
                type="number"
                placeholder="kcal"
                value={workoutCalories}
                onChange={(e) => setWorkoutCalories(e.target.value)}
                className="w-full bg-white rounded-xl px-3 py-3 text-sm outline-none border border-transparent focus:border-text-primary/20 transition-colors"
              />
            </div>
          </div>

          {/* Save */}
          <button
            onClick={handleSave}
            disabled={saving || (!manualSteps && !workoutDuration)}
            className="w-full bg-text-primary text-white rounded-xl py-3 text-sm font-semibold transition-all duration-200 active:scale-[0.98] disabled:opacity-40"
          >
            {saving ? "Saving..." : "Save"}
          </button>
        </div>
      </div>
    </main>
  );
}
