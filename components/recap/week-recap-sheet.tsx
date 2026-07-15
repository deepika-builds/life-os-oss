"use client";

import { useEffect, useState } from "react";
import { Sheet } from "@/components/ui/sheet";
import { Chip } from "@/components/ui/chip";
import { IconCycle, IconLotus, IconMove, IconSerum } from "@/components/icons";
import { haptic } from "@/lib/motion";
import { localDateString } from "@/lib/date";
import { formatCount } from "@/lib/format";
import type { WeekRecap } from "@/lib/types";

const MONTHS_SHORT = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

/** Noon-anchored date shift (house DST idiom — see mondayOf in lib/date.ts). */
function shiftDate(date: string, delta: number): string {
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate() + delta);
  return localDateString(d);
}

/** "Jul 6 – Jul 12", derived from the week's Monday — never hardcoded. */
function formatRange(start: string): string {
  const label = (date: string) => {
    const d = new Date(`${date}T12:00:00`);
    return `${MONTHS_SHORT[d.getMonth()]} ${d.getDate()}`;
  };
  return `${label(start)} – ${label(shiftDate(start, 6))}`;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

interface WeekRecapSheetProps {
  open: boolean;
  onClose: () => void;
  /** Monday of the week the sheet opens on ("This week" chip). */
  anchorMonday: string;
}

/**
 * "Your week" — the five-domain week digest (Track 1b). One row-tile per
 * domain in fixed order food/move/mind/skin/cycle/weight; all copy derives
 * from the /api/recap payload (honesty rules: null domains render a quiet
 * empty line — except weight, an optional store, whose row hides entirely).
 * Fetches on open and on week toggle so the sheet stays cheap when closed.
 */
export function WeekRecapSheet({ open, onClose, anchorMonday }: WeekRecapSheetProps) {
  const [week, setWeek] = useState<"this" | "last">("this");
  const [prevOpen, setPrevOpen] = useState(open);
  const [data, setData] = useState<WeekRecap | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  // Retry re-runs the fetch effect without changing which week is asked for.
  const [attempt, setAttempt] = useState(0);

  // Reopen reset — render-time adjustment (house idiom: voice-sheet.tsx),
  // NOT an effect: an effect lands after the first paint, so reopening after
  // a "Last week" visit would flash last-week rows under a selected "Last
  // week" chip and fire a wasted fetch for the stale start before the reset.
  // Adjusting during render makes React re-render before paint/effects: the
  // first painted frame is the skeleton on "This week", and the only fetch
  // issued is for the anchor week.
  if (prevOpen !== open) {
    setPrevOpen(open);
    if (open) {
      setWeek("this");
      setData(null);
      setLoading(true);
      setError(false);
    }
  }

  const start = week === "this" ? anchorMonday : shiftDate(anchorMonday, -7);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    // Enter loading before the fetch when the week toggles mid-open (the
    // open transition itself is primed by the render-time reset above). Old
    // data would belong to the OTHER week, so the skeleton shows for the
    // whole fetch — no stale flash.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    setError(false);
    fetch(`/api/recap?start=${start}`)
      .then((r) => (r.ok ? (r.json() as Promise<{ recap: WeekRecap }>) : null))
      .then((d) => {
        if (cancelled) return;
        if (d) setData(d.recap);
        else setError(true);
      })
      .catch(() => {
        if (!cancelled) setError(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, start, attempt]);

  function selectWeek(next: "this" | "last") {
    if (next === week) return;
    haptic();
    setWeek(next);
  }

  const recap = data;
  const food = recap?.food ?? null;
  const move = recap?.move ?? null;
  const mind = recap?.mind ?? null;
  const skin = recap?.skin ?? null;
  const cycle = recap?.cycle ?? null;
  const weight = recap?.weight ?? null;

  return (
    <Sheet open={open} onClose={onClose} label="Your week">
      <h2 className="font-display text-[22px] font-bold tracking-[-0.01em]">Your week</h2>
      <p className="mt-0.5 text-[12.5px] tnum text-text-subtle">{formatRange(start)}</p>

      <div className="mt-3 flex gap-2">
        <Chip selected={week === "this"} onClick={() => selectWeek("this")}>
          This week
        </Chip>
        <Chip selected={week === "last"} onClick={() => selectWeek("last")}>
          Last week
        </Chip>
      </div>

      {loading ? (
        <div className="mt-4 space-y-2">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="h-[68px] animate-pulse rounded-2xl bg-surface" />
          ))}
        </div>
      ) : error || !recap ? (
        <div className="mt-6 flex flex-col items-center gap-3 text-center">
          <p className="text-[13px] text-text-subtle">Couldn&apos;t load your week.</p>
          <button
            type="button"
            onClick={() => {
              haptic();
              setAttempt((a) => a + 1);
            }}
            className="rounded-full border border-border px-4 py-2 text-[13px] font-medium"
          >
            Retry
          </button>
        </div>
      ) : (
        <div className="mt-4 space-y-2">
          {/* Fixed domain order: food / move / mind / skin / cycle / weight. */}
          <DomainRow
            label="Food"
            stat={
              food
                ? `${plural(food.daysLogged, "day")} logged · avg ${formatCount(food.avgKcal)} kcal`
                : "No meals logged this week"
            }
            sub={
              food
                ? `avg ${formatCount(food.avgProtein)}g protein${
                    // The route always supplies a numeric target (day-summary's
                    // fallback-inclusive source); the null-guard only covers
                    // the type's engine-level null.
                    food.proteinTarget !== null ? ` · target ${formatCount(food.proteinTarget)}g` : ""
                  }`
                : undefined
            }
          />
          <DomainRow
            icon={<IconMove size={14} />}
            label="Move"
            stat={move ? `${formatCount(move.totalSteps)} steps` : "No movement logged this week"}
            sub={
              move
                ? `${plural(move.daysWithData, "day")} · ${plural(move.workouts, "workout")}`
                : undefined
            }
          />
          <DomainRow
            icon={<IconLotus size={14} />}
            label="Mind"
            stat={
              mind
                ? mind.moodAvg !== null
                  ? `Mood ${mind.moodAvg}/5`
                  : "No mood scores this week"
                : "No check-ins this week"
            }
            sub={
              mind && mind.moodAvg !== null
                ? `${plural(mind.moodCount, "check-in")}${
                    mind.topTags.length > 0 ? ` · ${mind.topTags.join(", ")}` : ""
                  }`
                : undefined
            }
          />
          <DomainRow
            icon={<IconSerum size={14} />}
            label="Skin"
            stat={skin ? `Routine ${skin.routineDays}/7 days` : "No skincare logged this week"}
          />
          <DomainRow
            icon={<IconCycle size={14} />}
            label="Cycle"
            stat={cycle ? `${cycle.phaseWord}, day ${cycle.phaseDay}` : "No cycle data yet"}
            sub={
              cycle && cycle.periodDaysInWeek > 0
                ? `${plural(cycle.periodDaysInWeek, "period day")} this week`
                : undefined
            }
          />
          {/* Weight is an optional store — a null domain hides the row
              entirely instead of rendering an empty line. */}
          {weight && (
            <DomainRow
              label="Weight"
              // A signed "+0.0" reads as noise — a flat week shows unsigned.
              stat={
                weight.deltaKg === 0
                  ? "0.0 kg"
                  : `${weight.deltaKg > 0 ? "+" : "−"}${Math.abs(weight.deltaKg).toFixed(1)} kg`
              }
              sub={weight.count === 1 ? "1 entry" : `${weight.count} entries`}
            />
          )}
        </div>
      )}
    </Sheet>
  );
}

/** One outline row-tile: icon (when one exists) + caps-label + stat + sub. */
function DomainRow({
  icon,
  label,
  stat,
  sub,
}: {
  icon?: React.ReactNode;
  label: string;
  stat: string;
  sub?: string;
}) {
  return (
    <div className="rounded-2xl border border-border bg-bg p-3">
      <div className="flex items-center gap-1.5 text-text-subtle">
        {icon}
        <span className="caps-label !text-[10px]">{label}</span>
      </div>
      <p className="mt-1 text-[13.5px] font-medium tnum text-text-primary">{stat}</p>
      {sub && <p className="mt-0.5 text-[11.5px] tnum text-text-subtle">{sub}</p>}
    </div>
  );
}
