"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Sheet } from "@/components/ui/sheet";
import { cn } from "@/lib/cn";
import { formatCount } from "@/lib/format";
import { haptic } from "@/lib/motion";
import type { DailyTotals } from "@/lib/types";

const MACROS = [
  { key: "protein", label: "Protein", unit: "g" },
  { key: "carbs", label: "Carbs", unit: "g" },
  { key: "fat", label: "Fat", unit: "g" },
  { key: "fiber", label: "Fiber", unit: "g" },
] as const;

const MICROS = [
  { key: "iron", label: "Iron", unit: "mg" },
  { key: "calcium", label: "Calcium", unit: "mg" },
  { key: "b12", label: "B12", unit: "mcg" },
  { key: "vitaminD", label: "Vit D", unit: "IU" },
  { key: "zinc", label: "Zinc", unit: "mg" },
  { key: "magnesium", label: "Magnesium", unit: "mg" },
] as const;

/** Progress-bar tint: green ≥80%, amber ≥40%, red below. */
function barColor(pct: number): string {
  if (pct >= 80) return "rgb(var(--good))";
  if (pct >= 40) return "rgb(var(--warn))";
  return "rgb(var(--danger))";
}

interface FoodDetailSheetProps {
  open: boolean;
  onClose: () => void;
  date: string;
}

/**
 * Food detail — the day's macros + the micronutrient grid (Iron/Calcium/B12/
 * VitD/Zinc/Magnesium with progress vs target). This is where the OLD Today
 * micros grid moved. Fetches full totals on open so the sheet stays cheap when
 * closed.
 */
export function FoodDetailSheet({ open, onClose, date }: FoodDetailSheetProps) {
  const router = useRouter();
  const [data, setData] = useState<DailyTotals | null>(null);
  const [loading, setLoading] = useState(false);

  // The sheet has no router of its own — close it first so the sheet's exit
  // animation and body-scroll unlock run cleanly, then navigate.
  function goToTrends() {
    haptic();
    onClose();
    router.push("/trends");
  }

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    // Enter loading before the fetch when the sheet opens (external event).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    fetch(`/api/nutrition/today?date=${date}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!cancelled) setData(d);
      })
      .catch(() => {
        if (!cancelled) setData(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, date]);

  return (
    <Sheet open={open} onClose={onClose} label="Food detail" className="max-h-[75svh]">
      <div className="flex items-center justify-between">
        <h2 className="font-display text-[22px] font-bold tracking-[-0.01em]">Food</h2>
        <button
          type="button"
          onClick={goToTrends}
          className="text-[12.5px] font-medium text-text-subtle active:text-text-primary"
        >
          Trends &rarr;
        </button>
      </div>

      {loading && !data ? (
        <div className="mt-4 space-y-2">
          <div className="h-16 animate-pulse rounded-2xl bg-surface" />
          <div className="h-32 animate-pulse rounded-2xl bg-surface" />
        </div>
      ) : !data ? (
        <p className="mt-6 text-[13px] text-text-subtle">Couldn&apos;t load nutrition detail.</p>
      ) : (
        <>
          {/* Calories summary — consumed vs target. `remaining` is the server's
              number (same day-summary math as the Today card), never recomputed
              here. Status hidden when target is 0 — "over" vs nothing is noise.
              The over-branch gates on the ROUNDED value: remaining ∈ (−0.5, 0)
              would otherwise render a red "0 over" the card note never shows. */}
          <div className="mt-4 flex items-center justify-between rounded-2xl border border-border bg-bg p-3">
            <p className="font-display text-[22px] font-bold tnum">
              {formatCount(data.nutrients.calories)}
              <span className="text-[12px] font-sans font-semibold text-text-subtle">
                {" "}/ {formatCount(data.targets.calories)} kcal
              </span>
            </p>
            {data.targets.calories > 0 && (
              <p
                className={cn(
                  "text-[12.5px] font-medium tnum",
                  Math.round(data.remaining.calories) < 0 ? "text-danger" : "text-text-subtle"
                )}
              >
                {Math.round(data.remaining.calories) < 0
                  ? `${formatCount(Math.abs(data.remaining.calories))} over`
                  : `${formatCount(data.remaining.calories)} left`}
              </p>
            )}
          </div>

          <div className="mt-4 caps-label">Macros</div>
          <div className="mt-2 grid grid-cols-4 gap-2 text-center">
            {MACROS.map(({ key, label, unit }) => {
              const value = data.nutrients[key];
              const target = data.targets[key];
              const pct = target > 0 ? Math.min((value / target) * 100, 100) : 0;
              return (
                <div key={key} className="rounded-2xl border border-border bg-bg p-3">
                  <p className="caps-label !text-[10px]">{label}</p>
                  <p className="mt-1 font-display text-[18px] font-bold tnum">
                    {formatCount(value)}
                    <span className="text-[11px] font-sans font-semibold text-text-subtle">{unit}</span>
                  </p>
                  <p className="mt-0.5 text-[10px] tnum text-text-subtle">
                    / {formatCount(target)}
                  </p>
                  <div className="mt-2 h-1 overflow-hidden rounded-full bg-border">
                    <div
                      className="h-full rounded-full transition-all duration-700"
                      style={{ width: `${pct}%`, backgroundColor: barColor(pct) }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="mt-6 caps-label">Micronutrients</div>
          <div className="mt-2 grid grid-cols-3 gap-2">
            {MICROS.map(({ key, label, unit }) => {
              const value = data.nutrients[key];
              const target = data.targets[key];
              const pct = target > 0 ? Math.min((value / target) * 100, 100) : 0;
              return (
                <div key={key} className="rounded-2xl border border-border bg-bg p-3 text-center">
                  <p className="caps-label !text-[10px]">{label}</p>
                  <p className="mt-1 font-display text-[16px] font-bold tnum">{formatCount(value)}</p>
                  <div className="mt-2 h-1 overflow-hidden rounded-full bg-border">
                    <div
                      className="h-full rounded-full transition-all duration-700"
                      style={{ width: `${pct}%`, backgroundColor: barColor(pct) }}
                    />
                  </div>
                  <p className="mt-1 text-[10px] tnum text-text-subtle">
                    {formatCount(target)}
                    {unit}
                  </p>
                </div>
              );
            })}
          </div>
        </>
      )}
    </Sheet>
  );
}
