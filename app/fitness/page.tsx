"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { motion, AnimatePresence } from "framer-motion";
import { Card, CardLabel } from "@/components/ui/card";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { IconChevronRight } from "@/components/icons";
import { useToast } from "@/components/ui/toast";
import { riseIn, pressTo, haptic } from "@/lib/motion";
import { formatCount } from "@/lib/format";
import { cn } from "@/lib/cn";
import { removeWorkout, type FitnessEntry, type WorkoutType } from "@/lib/fitness";

interface FitnessData {
  today: FitnessEntry | null;
  week: FitnessEntry[];
}

const STEP_GOAL = 10_000;
const WORKOUT_TYPES: WorkoutType[] = ["Walk", "Run", "Gym", "Yoga", "Other"];

/** Short weekday for a YYYY-MM-DD date, e.g. "Wednesday" or "We". */
function weekday(dateStr: string, format: "long" | "narrow2"): string {
  const d = new Date(dateStr + "T00:00:00");
  if (format === "long") return d.toLocaleDateString("en-US", { weekday: "long" });
  return d.toLocaleDateString("en-US", { weekday: "short" }).slice(0, 2);
}

/** The 7 calendar dates ending at `endDate` (inclusive), oldest first. */
function last7Dates(endDate: string): string[] {
  const end = new Date(`${endDate}T12:00:00`); // noon guard against DST edges
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(end);
    d.setDate(end.getDate() - (6 - i));
    return d.toISOString().slice(0, 10);
  });
}

/**
 * A gentle "on pace" support line derived from steps vs the 10k goal and the
 * time of day. Pure-ish (reads the clock once). Falls back to a rings-only
 * summary when the day is nearly over so we never nag at night.
 * - goal reached → celebratory
 * - early/mid day → project the day's pace to a rounded target
 * - late day → just report progress
 */
function pacePhrase(steps: number, hour: number): string {
  if (steps >= STEP_GOAL) return "goal reached — nice";
  // Waking hours 7:00–23:00 → fraction of the active day elapsed.
  const frac = Math.min(Math.max((hour - 7) / 16, 0.05), 1);
  const projected = steps / frac;
  const remaining = STEP_GOAL - steps;
  if (hour >= 21 || frac >= 0.95) {
    return `${formatCount(remaining)} to go for 10k`;
  }
  if (projected >= STEP_GOAL) return "on pace for 10k by night";
  // Round the projection down to the nearest 500 for a believable target.
  const target = Math.max(500, Math.floor(projected / 500) * 500);
  return `on pace for ${target >= 1000 ? `${(target / 1000).toFixed(target % 1000 === 0 ? 0 : 1)}k` : target} by night`;
}

export default function FitnessPage() {
  const { show } = useToast();

  const [data, setData] = useState<FitnessData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  // Manual entry (fallback for when Apple sync isn't running)
  const [manualOpen, setManualOpen] = useState(false);
  const [manualSteps, setManualSteps] = useState("");
  const [workoutType, setWorkoutType] = useState<WorkoutType>("Walk");
  const [workoutDuration, setWorkoutDuration] = useState("");
  const [workoutCalories, setWorkoutCalories] = useState("");
  const [saving, setSaving] = useState(false);

  // Remove-a-workout: tap-to-unfold row (matches the meal row's disclosure
  // pattern) reveals a "Remove" action; undo re-saves with the workout back.
  const [openWorkoutIndex, setOpenWorkoutIndex] = useState<number | null>(null);
  const [removingWorkout, setRemovingWorkout] = useState(false);

  const fetchData = useCallback(() => {
    setLoading(true);
    setError(false);
    fetch("/api/fitness")
      .then((r) => {
        if (!r.ok) throw new Error("failed");
        return r.json() as Promise<FitnessData>;
      })
      .then(setData)
      .catch(() => {
        setError(true);
        show({ title: "Couldn't load your movement", sub: "Check your connection", variant: "error" });
      })
      .finally(() => setLoading(false));
  }, [show]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  async function handleSave() {
    haptic();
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
        steps: manualSteps ? parseInt(manualSteps) : today?.steps ?? 0,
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
      if (!r.ok) throw new Error("save failed");

      const refreshed = (await fetch("/api/fitness").then((res) => res.json())) as FitnessData;
      setData(refreshed);

      setManualSteps("");
      setWorkoutDuration("");
      setWorkoutCalories("");
      setManualOpen(false);
      show({ title: "Movement saved" });
    } catch {
      show({ title: "Couldn't save — try again", variant: "error" });
    } finally {
      setSaving(false);
    }
  }

  /** POST a full fitness entry (the only shape the API accepts — workouts live on the day's single row). */
  async function saveFitnessEntry(entry: FitnessEntry) {
    const r = await fetch("/api/fitness", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        steps: entry.steps,
        activeCalories: entry.activeCalories,
        restingCalories: entry.restingCalories,
        workouts: entry.workouts,
        moveRingPercent: entry.moveRingPercent,
        exerciseRingPercent: entry.exerciseRingPercent,
        standRingPercent: entry.standRingPercent,
        vo2Max: entry.vo2Max,
      }),
    });
    if (!r.ok) throw new Error("save failed");
  }

  async function handleRemoveWorkout(index: number) {
    const entry = data?.today;
    if (!entry || removingWorkout) return;
    const workout = entry.workouts[index];
    if (!workout) return;

    haptic();
    setOpenWorkoutIndex(null);
    setRemovingWorkout(true);

    const updatedEntry = removeWorkout(entry, index);
    setData((prev) => (prev ? { ...prev, today: updatedEntry } : prev));

    // Idempotent: a double-tap on Undo must not re-save the restore twice.
    let restored = false;
    const restore = async () => {
      if (restored) return;
      restored = true;
      const restoredWorkouts = [...updatedEntry.workouts];
      restoredWorkouts.splice(index, 0, workout);
      const restoredEntry = { ...updatedEntry, workouts: restoredWorkouts };
      setData((prev) => (prev ? { ...prev, today: restoredEntry } : prev));
      try {
        await saveFitnessEntry(restoredEntry);
      } catch {
        // Truthful rollback — the undo save failed, so the backend still has
        // the workout removed; the UI must agree and show it removed too.
        setData((prev) => (prev ? { ...prev, today: updatedEntry } : prev));
        show({ title: "Couldn't undo — try again", durationMs: 4000, variant: "error" });
      }
    };

    try {
      await saveFitnessEntry(updatedEntry);
      show({
        title: `${workout.type} removed`,
        sub: `${workout.duration} min · ${formatCount(workout.calories)} kcal`,
        actionLabel: "Undo",
        durationMs: 5000,
        onAction: () => void restore(),
      });
    } catch {
      // Truthful rollback — the save failed, so the row comes back.
      setData((prev) => (prev ? { ...prev, today: entry } : prev));
      show({ title: "Couldn't remove — try again", durationMs: 4000, variant: "error" });
    } finally {
      setRemovingWorkout(false);
    }
  }

  if (loading) {
    return (
      <main className="min-h-svh px-6 pb-28 pt-14" aria-busy="true">
        <div className="h-3 w-36 rounded-full bg-surface" />
        <div className="mt-4 h-12 w-48 rounded-full bg-surface" />
        <div className="mt-3 h-4 w-56 rounded-full bg-surface" />
        <div className="mt-6 h-20 w-full rounded-[22px] bg-surface" />
        <div className="mt-4 space-y-3">
          <div className="h-28 w-full rounded-[22px] bg-surface" />
          <div className="h-20 w-full rounded-[22px] bg-surface" />
        </div>
      </main>
    );
  }

  const today = data?.today ?? null;
  const week = data?.week ?? [];
  const steps = today?.steps ?? 0;
  const activeCal = today?.activeCalories ?? 0;
  const moveRing = today?.moveRingPercent ?? 0;
  const workouts = today?.workouts ?? [];
  const vo2 = today?.vo2Max ?? 0;

  // Empty-day guard: no fitness row at all AND no history.
  const hasAny = today !== null || week.length > 0;
  const todayDate = today?.date ?? week[week.length - 1]?.date ?? new Date().toISOString().slice(0, 10);
  const hour = new Date().getHours();

  // Bar scale: relative to the larger of the week max or the 10k goal so a
  // single big day doesn't flatten the rest, and the goal reads as "full".
  const maxWeekSteps = Math.max(...week.map((d) => d.steps), STEP_GOAL);

  // Support line under the hero. Prefer active-kcal + rings; append pace.
  const supportBits: string[] = [];
  if (activeCal > 0) supportBits.push(`${formatCount(activeCal)} active kcal`);
  if (moveRing > 0) supportBits.push(`rings ${Math.round(moveRing)}%`);
  supportBits.push(pacePhrase(steps, hour));
  const supportLine = supportBits.join(" · ");

  return (
    <main className="min-h-svh px-6 pb-28 pt-14">
      {/* Header: back link + caps label */}
      <motion.header {...riseIn(0)} className="flex items-center justify-between">
        <Link href="/" className="text-[13px] text-text-subtle">&larr; Today</Link>
      </motion.header>

      <motion.div {...riseIn(0)} className="mt-4">
        <div className="caps-label">Move · {weekday(todayDate, "long")}</div>
      </motion.div>

      {!hasAny ? (
        /* Gentle empty state — no movement anywhere yet. */
        <motion.div {...riseIn(1)} className="mt-4">
          <Card className="py-10 text-center">
            <p className="text-[14px] font-medium text-text-primary">No movement logged yet</p>
            <p className="mt-1.5 text-[12.5px] text-text-subtle">
              Apple Health sync fills this automatically, or add a day by hand below.
            </p>
          </Card>
        </motion.div>
      ) : (
        <>
          {/* Steps hero — the one big Bricolage number */}
          <motion.div {...riseIn(1)} className="mt-3.5">
            <div className="flex items-baseline gap-2">
              <AnimatedNumber
                value={steps}
                className="font-display text-[52px] font-bold leading-none tracking-[-0.025em]"
              />
              <span className="text-[13px] font-medium text-text-subtle">steps</span>
            </div>
            <p className="mt-1.5 text-[13px] text-text-subtle">{supportLine}</p>
          </motion.div>

          {/* 7-day bars — today = accent, past = neutral border-fill */}
          <motion.div {...riseIn(2)} className="mt-6">
            <div className="flex h-16 items-end gap-[7px]">
              {last7Dates(todayDate).map((date) => {
                const day = week.find((d) => d.date === date);
                const isToday = date === todayDate;
                const steps = day?.steps ?? 0;
                const heightPct = Math.max((steps / maxWeekSteps) * 100, 4);
                return (
                  <div key={date} className="flex flex-1 flex-col items-center gap-1.5">
                    <div
                      className={cn(
                        "w-full rounded-t-md rounded-b-[2px] transition-[height] duration-500",
                        isToday ? "bg-accent" : day ? "bg-border" : "border border-dashed border-border bg-transparent"
                      )}
                      style={{ height: day ? `${heightPct}%` : "14%" }}
                      aria-label={day ? `${formatCount(steps)} steps` : `No data for ${weekday(date, "long")}`}
                      role="img"
                    />
                    <span
                      className={cn(
                        "text-[9px] font-semibold",
                        day ? "text-text-subtle" : "text-text-subtle/50"
                      )}
                    >
                      {weekday(date, "narrow2")}
                    </span>
                  </div>
                );
              })}
            </div>
          </motion.div>

          {/* Workouts card */}
          <motion.div {...riseIn(3)} className="mt-6">
            <Card>
              <CardLabel>Workouts</CardLabel>
              {workouts.length === 0 ? (
                <p className="mt-2.5 text-[12.5px] text-text-subtle">No workouts today.</p>
              ) : (
                <div className="mt-1.5">
                  {workouts.map((w, i) => {
                    const meta = [`${w.duration} min`, `${formatCount(w.calories)} kcal`];
                    if (w.avgHeartRate) meta.push(`${w.avgHeartRate} bpm`);
                    const isOpen = openWorkoutIndex === i;
                    return (
                      <div key={i} className="border-b border-border last:border-b-0">
                        <button
                          type="button"
                          onClick={() => { haptic(); setOpenWorkoutIndex(isOpen ? null : i); }}
                          className="flex w-full items-center justify-between py-2.5 text-left active:bg-surface"
                          aria-expanded={isOpen}
                        >
                          <span className="text-[13px] font-medium text-text-primary">{w.type}</span>
                          <span className="text-[11.5px] text-text-subtle tnum">{meta.join(" · ")}</span>
                        </button>
                        <AnimatePresence initial={false}>
                          {isOpen && (
                            <motion.div
                              initial={{ height: 0, opacity: 0 }}
                              animate={{ height: "auto", opacity: 1 }}
                              exit={{ height: 0, opacity: 0 }}
                              transition={{ duration: 0.2 }}
                              className="overflow-hidden"
                            >
                              <div className="flex justify-end pb-2.5">
                                <button
                                  type="button"
                                  disabled={removingWorkout}
                                  onClick={() => handleRemoveWorkout(i)}
                                  className="px-1 py-1 text-[12px] font-semibold text-status-red disabled:opacity-50"
                                >
                                  Remove
                                </button>
                              </div>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>
          </motion.div>

          {/* VO₂ max card */}
          <motion.div {...riseIn(4)} className="mt-4">
            <Card>
              <CardLabel>VO₂ max</CardLabel>
              <div className="mt-2 font-display text-[22px] font-bold leading-none tracking-[-0.01em] tnum">
                {vo2 > 0 ? vo2.toFixed(1) : "—"}
              </div>
              <p className="mt-1.5 text-[11.5px] text-text-subtle">
                {vo2 > 0 ? "cardio fitness estimate" : "syncs from Apple Health"}
              </p>
            </Card>
          </motion.div>
        </>
      )}

      {/* Add manually — collapsed disclosure; the fallback when Apple sync is off. */}
      <motion.div {...riseIn(hasAny ? 5 : 2)} className="mt-4">
        <Card>
          <button
            type="button"
            onClick={() => { haptic(); setManualOpen((v) => !v); }}
            className="flex w-full items-center justify-between text-left"
            aria-expanded={manualOpen}
          >
            <CardLabel>Add manually</CardLabel>
            <motion.span
              animate={{ rotate: manualOpen ? 90 : 0 }}
              transition={{ duration: 0.18 }}
              className="text-text-subtle"
            >
              <IconChevronRight size={16} />
            </motion.span>
          </button>

          <AnimatePresence initial={false}>
            {manualOpen && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.2 }}
                className="overflow-hidden"
              >
                <div className="mt-4 space-y-4">
                  <div>
                    <label htmlFor="steps" className="mb-1.5 block text-[11.5px] font-medium text-text-secondary">
                      Steps
                    </label>
                    <input
                      id="steps"
                      type="number"
                      inputMode="numeric"
                      placeholder="e.g. 8500"
                      value={manualSteps}
                      onChange={(e) => setManualSteps(e.target.value)}
                      className="w-full rounded-xl border border-border bg-surface px-3.5 py-3 text-[13.5px] text-text-primary outline-none transition-colors placeholder:text-text-subtle focus:border-text-subtle"
                    />
                  </div>

                  <div className="grid grid-cols-3 gap-3">
                    <div>
                      <label htmlFor="wtype" className="mb-1.5 block text-[11.5px] font-medium text-text-secondary">
                        Workout
                      </label>
                      <select
                        id="wtype"
                        value={workoutType}
                        onChange={(e) => setWorkoutType(e.target.value as WorkoutType)}
                        className="w-full rounded-xl border border-border bg-surface px-3 py-3 text-[13.5px] text-text-primary outline-none transition-colors focus:border-text-subtle"
                      >
                        {WORKOUT_TYPES.map((t) => (
                          <option key={t} value={t}>{t}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="wdur" className="mb-1.5 block text-[11.5px] font-medium text-text-secondary">
                        Duration
                      </label>
                      <input
                        id="wdur"
                        type="number"
                        inputMode="numeric"
                        placeholder="min"
                        value={workoutDuration}
                        onChange={(e) => setWorkoutDuration(e.target.value)}
                        className="w-full rounded-xl border border-border bg-surface px-3 py-3 text-[13.5px] text-text-primary outline-none transition-colors placeholder:text-text-subtle focus:border-text-subtle"
                      />
                    </div>
                    <div>
                      <label htmlFor="wcal" className="mb-1.5 block text-[11.5px] font-medium text-text-secondary">
                        Calories
                      </label>
                      <input
                        id="wcal"
                        type="number"
                        inputMode="numeric"
                        placeholder="kcal"
                        value={workoutCalories}
                        onChange={(e) => setWorkoutCalories(e.target.value)}
                        className="w-full rounded-xl border border-border bg-surface px-3 py-3 text-[13.5px] text-text-primary outline-none transition-colors placeholder:text-text-subtle focus:border-text-subtle"
                      />
                    </div>
                  </div>

                  <motion.button
                    type="button"
                    {...pressTo(0.98)}
                    onClick={handleSave}
                    disabled={saving || (!manualSteps && !workoutDuration)}
                    className="w-full rounded-2xl bg-accent px-4 py-3 text-[13px] font-semibold text-accent-ink transition-colors disabled:opacity-50"
                  >
                    {saving ? "Saving…" : "Save"}
                  </motion.button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </Card>
      </motion.div>

      {error && !data && (
        <p className="mt-6 text-center text-[12.5px] text-text-subtle">
          Couldn&apos;t load your movement.
        </p>
      )}
    </main>
  );
}
