"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import { cn } from "@/lib/cn";
import { pressTo, haptic } from "@/lib/motion";
import { formatCount } from "@/lib/format";
import { clampCount, parseAmountInput, countFromGrams, gramsFromCount } from "@/lib/amount";
import { IconPlus, IconMinus } from "@/components/icons";
import type { AnalyzedFood, NutrientValues } from "@/lib/types";
import type { MealType } from "@/lib/meal-time";

// Stepper floor (½) is deliberately coarser than the typed-amount floor
// (clampCount's 0.1 in lib/amount.ts): steppers snap to friendly halves,
// typing allows finer amounts. Divergence is intentional — see plan
// 2026-07-12-t1-ux-fixes Task 2.
const MIN_COUNT = 0.5;

/**
 * Base quantity used to normalise an analyzed item to a per-unit basis. Guards a
 * 0/undefined quantity (treat as 1) so per-unit math never divides by zero.
 * "two dosas" (quantity 2) normalises against 2; a single item against 1.
 */
function baseQtyOf(item: AnalyzedFood): number {
  return item.quantity && item.quantity > 0 ? item.quantity : 1;
}

/** Stepper grid: ½ at the floor, then whole numbers (½ → 1 → 2 → 3 …). */
function stepUp(v: number): number {
  if (v < 1) return 1; // ½ → 1
  if (v < 2) return 2; // 1 (or 1½) → 2
  return Math.floor(v) + 1; // 2 → 3, 3 → 4
}
function stepDown(v: number): number {
  if (v <= MIN_COUNT) return MIN_COUNT; // ½ stays ½
  if (v <= 1) return MIN_COUNT; // 1 → ½
  if (v <= 2) return 1; // 1½ / 2 → 1
  return Math.ceil(v) - 1; // 3 → 2, 4 → 3
}

/** Human count label: "½", "1", "1½", "1.25", "2" … */
function countLabel(v: number): string {
  const whole = Math.floor(v);
  const frac = v - whole;
  if (Math.abs(frac - 0.5) < 1e-9) return whole === 0 ? "½" : `${whole}½`;
  if (frac < 1e-9) return `${whole}`;
  // Free-typed value: show up to 2 decimals, trimmed ("1.25", "0.75").
  return String(Math.round(v * 100) / 100);
}

/** Scale a per-unit nutrient set by a count, rounding each field to 1 decimal. */
const scaleNutrients = (perUnit: NutrientValues, count: number): NutrientValues =>
  Object.fromEntries(
    Object.entries(perUnit).map(([k, v]) => [k, Math.round(v * count * 10) / 10])
  ) as unknown as NutrientValues;

interface ReviewListProps {
  items: AnalyzedFood[];
  mealType: MealType;
  onLogAll: (adjusted: AnalyzedFood[], saveFlags: boolean[]) => void;
  onCancel: () => void;
  busy?: boolean;
}

/**
 * Multi-item confirm surface: shows EVERY estimated item at once, each with its
 * own quantity stepper (design spec §5.3, superseding the one-at-a-time card).
 * A single item renders as a one-row list — single and multi share this path.
 */
export function ReviewList({ items, mealType, onLogAll, onCancel, busy }: ReviewListProps) {
  // Per-row chosen count. Initial value = the item's analyzed quantity, so
  // "two dosas" starts at 2 and "coconut milkshake" starts at 1.
  const [counts, setCounts] = useState<number[]>(() => items.map(baseQtyOf));
  const [syncedLen, setSyncedLen] = useState(items.length);
  const [save, setSave] = useState(true);

  // Which row's inline amount editor is open (null = none), the draft text,
  // and the unit the draft is expressed in.
  const [editing, setEditing] = useState<number | null>(null);
  const [draft, setDraft] = useState("");
  const [draftUnit, setDraftUnit] = useState<"count" | "grams">("count");

  // Photo review appends items to a live queue — extend counts for the new rows
  // while preserving any the user has already stepped. Adjusting state during
  // render (not in an effect) is React's recommended way to react to a prop
  // change; React re-renders immediately, so no stale frame is committed.
  if (syncedLen !== items.length) {
    setSyncedLen(items.length);
    setCounts((prev) => items.map((it, i) => (i < prev.length ? prev[i] : baseQtyOf(it))));
  }

  const countAt = (i: number) => counts[i] ?? baseQtyOf(items[i]);
  const setCountAt = (i: number, next: number) =>
    setCounts((prev) => items.map((it, idx) => (idx === i ? next : prev[idx] ?? baseQtyOf(it))));

  const hasEstimate = items.some((it) => it.source === "estimate");
  const totalKcal = items.reduce(
    (s, it, i) => s + (it.nutrients.calories / baseQtyOf(it)) * countAt(i),
    0
  );

  const logAll = () => {
    const adjusted: AnalyzedFood[] = items.map((it, i) => {
      const count = countAt(i);
      const base = baseQtyOf(it);
      const perUnitGrams = it.servingSize / base;
      const perUnit = scaleNutrients(it.nutrients, 1 / base); // nutrients ÷ base
      return {
        ...it,
        quantity: count,
        servingSize: Math.round(perUnitGrams * count),
        nutrients: scaleNutrients(perUnit, count),
      };
    });
    // Never re-save an already-matched library food; only new foods when toggled on.
    const saveFlags = items.map((it) => save && !it.matchedFoodId);
    onLogAll(adjusted, saveFlags);
  };

  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="font-display text-lg font-bold">{hasEstimate ? "Check these" : "Review"}</h3>
        <span className="caps-label">
          {items.length} item{items.length === 1 ? "" : "s"}
        </span>
      </div>
      {hasEstimate && (
        <span className="mt-1.5 inline-block rounded-full bg-status-amber/15 px-2.5 py-1 text-[11px] font-semibold text-status-amber">
          AI estimate — check me
        </span>
      )}

      <div className="mt-3 space-y-1.5">
        {items.map((item, i) => {
          const count = countAt(i);
          const base = baseQtyOf(item);
          const cal = (item.nutrients.calories / base) * count;
          const protein = (item.nutrients.protein / base) * count;
          const perUnitGrams = item.servingSize / base;
          const hasGrams = perUnitGrams > 1;
          // "ml" for liquids whose portion text says so; grams otherwise.
          const gramUnit = /\bml\b/i.test(item.portionDescription ?? "") ? "ml" : "g";
          const isEditing = editing === i;
          const openEditor = () => {
            haptic();
            setEditing(i);
            setDraftUnit("count");
            setDraft(countLabel(count).replace("½", ".5").replace(/^\./, "0."));
          };
          const commitDraft = () => {
            const n = parseAmountInput(draft);
            if (n !== null) {
              const next =
                draftUnit === "grams" ? countFromGrams(n, perUnitGrams) : n;
              setCountAt(i, clampCount(next));
            }
            setEditing(null);
          };
          return (
            <div key={i} className="rounded-2xl border border-border px-3.5 py-3">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="truncate font-display text-[15px] font-bold">{item.name}</div>
                  <div className="mt-0.5 text-[12px] text-text-subtle tnum">
                    {formatCount(cal)} kcal · {Math.round(protein)}g protein
                    {hasGrams && <> · {gramsFromCount(count, perUnitGrams)}{gramUnit}</>}
                  </div>
                </div>

                <div className="flex flex-none items-center gap-1.5">
                  <motion.button
                    {...pressTo(0.9)}
                    onTapStart={() => haptic()}
                    type="button"
                    aria-label="decrease quantity"
                    disabled={busy || count <= MIN_COUNT}
                    onClick={() => setCountAt(i, stepDown(count))}
                    className="flex h-8 w-8 items-center justify-center rounded-full border border-border text-text-primary disabled:opacity-35"
                  >
                    <IconMinus size={15} strokeWidth={2.4} />
                  </motion.button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={openEditor}
                    aria-label={`${countLabel(count)} servings — tap to type an exact amount`}
                    className="min-w-[3ch] rounded-md py-1.5 text-center font-display text-[15px] font-bold tnum underline decoration-border decoration-dotted underline-offset-4 disabled:opacity-50"
                  >
                    <span className="text-text-subtle">×</span>
                    {countLabel(count)}
                  </button>
                  <motion.button
                    {...pressTo(0.9)}
                    onTapStart={() => haptic()}
                    type="button"
                    aria-label="increase quantity"
                    disabled={busy}
                    onClick={() => setCountAt(i, stepUp(count))}
                    className="flex h-8 w-8 items-center justify-center rounded-full border border-border text-text-primary disabled:opacity-35"
                  >
                    <IconPlus size={15} strokeWidth={2.4} />
                  </motion.button>
                </div>
              </div>

              {isEditing && (
                <div className="mt-2.5 flex items-center gap-2 border-t border-border pt-2.5">
                  <input
                    type="text"
                    inputMode="decimal"
                    autoFocus
                    disabled={busy}
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && commitDraft()}
                    aria-label="exact amount"
                    className="w-20 rounded-xl border border-border bg-bg px-3 py-2 text-[14px] tnum outline-none disabled:opacity-50"
                  />
                  <div className="flex gap-1">
                    <button
                      type="button"
                      disabled={busy}
                      aria-pressed={draftUnit === "count"}
                      onClick={() => {
                        haptic();
                        setDraftUnit("count");
                      }}
                      className={cn(
                        "rounded-full border px-3 py-2 text-[12px] font-semibold disabled:opacity-50",
                        draftUnit === "count"
                          ? "border-transparent bg-accent text-accent-ink"
                          : "border-border text-text-secondary"
                      )}
                    >
                      servings
                    </button>
                    {hasGrams && (
                      <button
                        type="button"
                        disabled={busy}
                        aria-pressed={draftUnit === "grams"}
                        onClick={() => {
                          haptic();
                          setDraftUnit("grams");
                        }}
                        className={cn(
                          "rounded-full border px-3 py-2 text-[12px] font-semibold disabled:opacity-50",
                          draftUnit === "grams"
                            ? "border-transparent bg-accent text-accent-ink"
                            : "border-border text-text-secondary"
                        )}
                      >
                        {gramUnit}
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      haptic();
                      commitDraft();
                    }}
                    className="ml-auto rounded-full bg-accent px-4 py-2 text-[12px] font-semibold text-accent-ink disabled:opacity-50"
                  >
                    Set
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <button
        type="button"
        aria-pressed={save}
        onClick={() => setSave(!save)}
        className="mt-3.5 flex w-full items-center justify-between text-[12.5px] text-text-secondary"
      >
        <span>Save new foods to library</span>
        <span
          className={cn(
            "relative h-[22px] w-9 rounded-full transition-colors",
            save ? "bg-accent" : "bg-border"
          )}
        >
          <span
            className={cn(
              "absolute top-[3px] h-4 w-4 rounded-full bg-bg shadow ring-1 ring-text-primary/20 transition-all",
              save ? "right-[3px]" : "left-[3px]"
            )}
          />
        </span>
      </button>

      <div className="mt-4 flex gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={onCancel}
          className="rounded-2xl border border-border px-4 py-3.5 text-[13px] font-semibold disabled:opacity-50"
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={logAll}
          className="flex-1 rounded-2xl bg-accent py-3.5 text-[14px] font-semibold tnum text-accent-ink disabled:cursor-not-allowed disabled:bg-surface disabled:text-text-subtle"
        >
          Log {items.length} to {mealType} · {formatCount(totalKcal)} kcal
        </button>
      </div>
    </div>
  );
}
