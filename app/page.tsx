"use client";

import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { DateLine } from "@/components/today/date-line";
import { VoiceLine } from "@/components/today/voice-line";
import { DomainCard } from "@/components/today/domain-card";
import { MealGroup } from "@/components/today/meal-group";
import { FoodDetailSheet } from "@/components/today/food-detail-sheet";
import { WeekRecapSheet } from "@/components/recap/week-recap-sheet";
import { DayCloseCelebration } from "@/components/today/day-close-celebration";
import { ProfileAvatar } from "@/components/today/profile-avatar";
import { IconChevronRight, IconPlus } from "@/components/icons";
import { useDaySummary } from "@/components/today/use-day-summary";
import { riseIn, haptic, pressTo } from "@/lib/motion";
import { formatCount } from "@/lib/format";
import { localDateString, mondayOf } from "@/lib/date";
import { MEAL_TYPES } from "@/lib/meal-time";
import type { DailyNutritionLog } from "@/lib/types";

/** Shift a yyyy-mm-dd string by ±n days (noon-anchored to dodge DST edges). */
function shiftDate(date: string, delta: number): string {
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate() + delta);
  return localDateString(d);
}

interface PendingPhoto {
  id: string;
  /** The sheet's date when analysis began — pending rows only show on that day. */
  date: string;
}

export default function Home() {
  const router = useRouter();

  const [selectedDate, setSelectedDate] = useState(() => localDateString());
  const { summary, loading, refetch, revalidate, logs, pendingIds } = useDaySummary(selectedDate);
  const [foodOpen, setFoodOpen] = useState(false);
  const [recapOpen, setRecapOpen] = useState(false);
  const [pending, setPending] = useState<PendingPhoto[]>([]);
  const [celebrate, setCelebrate] = useState(false);

  const today = localDateString();
  const isToday = selectedDate === today;

  // "Your week" card gates on the SELECTED date being a Sunday (noon-anchored
  // per the house DST idiom), not the wall clock — deliberate: browsing back
  // to a past Sunday shows that week's recap card too.
  const isSunday = new Date(`${selectedDate}T12:00:00`).getDay() === 0;

  // AppShell owns selectedDate; stay in sync if another surface changes it.
  useEffect(() => {
    const handler = (e: Event) => {
      const d = (e as CustomEvent<string>).detail;
      if (d) setSelectedDate(d);
    };
    window.addEventListener("date-changed", handler);
    return () => window.removeEventListener("date-changed", handler);
  }, []);

  // Photo-pending rows (Plan-3 carry-forward): a quiet "Analyzing…" meal row
  // appears while the LogSheet's background photo analysis runs.
  useEffect(() => {
    const onStart = (e: Event) => {
      const { id, date } = (e as CustomEvent<{ id: string; date: string }>).detail;
      setPending((p) => (p.some((x) => x.id === id) ? p : [...p, { id, date }]));
    };
    const onEnd = (e: Event) => {
      const { id } = (e as CustomEvent<{ id: string }>).detail;
      setPending((p) => p.filter((x) => x.id !== id));
    };
    window.addEventListener("photo-analyzing", onStart);
    window.addEventListener("photo-analyzed", onEnd);
    return () => {
      window.removeEventListener("photo-analyzing", onStart);
      window.removeEventListener("photo-analyzed", onEnd);
    };
  }, []);

  const changeDate = useCallback((date: string) => {
    setSelectedDate(date);
    window.dispatchEvent(new CustomEvent("date-changed", { detail: date }));
  }, []);

  // ── Horizontal page swipe → day ±1 ─────────────────────────────────────────
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const onTouchStart = (e: React.TouchEvent) => {
    touchStart.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    const start = touchStart.current;
    touchStart.current = null;
    if (!start) return;
    const dx = e.changedTouches[0].clientX - start.x;
    const dy = e.changedTouches[0].clientY - start.y;
    // Horizontal intent only: dominant X, meaningful distance.
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    if (dx > 0) {
      // Swipe right → previous day.
      haptic();
      changeDate(shiftDate(selectedDate, -1));
    } else {
      // Swipe left → next day (never past today).
      const next = shiftDate(selectedDate, 1);
      if (next > today) return;
      haptic();
      changeDate(next);
    }
  };

  // Group editable logs by meal type (preserving MEAL_TYPES order) for the rows.
  const mealGroups = useMemo(() => {
    const byType = new Map<string, DailyNutritionLog[]>();
    for (const l of logs) {
      const list = byType.get(l.mealType) ?? [];
      list.push(l);
      byType.set(l.mealType, list);
    }
    return MEAL_TYPES.map((type) => ({ type, rows: byType.get(type) ?? [] })).filter(
      (g) => g.rows.length > 0
    );
  }, [logs]);

  const mealsTotal = useMemo(
    () => Math.round(logs.reduce((s, l) => s + (l.nutrients.calories ?? 0), 0)),
    [logs]
  );

  // Only show "Analyzing…" rows for photos started on the day being viewed —
  // pending is global (survives day-swipes), so scope it to selectedDate.
  const pendingHere = useMemo(
    () => pending.filter((p) => p.date === selectedDate),
    [pending, selectedDate]
  );

  // ── Day-close celebration (once per day, guarded in localStorage) ──────────
  useEffect(() => {
    if (!summary?.close.closed) return;
    const key = `lifeos-dayclose-${summary.date}`;
    let already = false;
    try {
      already = localStorage.getItem(key) === "1";
    } catch {
      /* storage blocked — treat as not-yet-celebrated */
    }
    if (already) return;
    try {
      localStorage.setItem(key, "1");
    } catch {
      /* ignore */
    }
    // Fire-and-forget animation trigger — a genuine effect (external event: the
    // day transitioning to closed), self-clears after the sweep. Not derivable.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCelebrate(true);
    const t = setTimeout(() => setCelebrate(false), 1400);
    return () => clearTimeout(t);
  }, [summary?.close.closed, summary?.date]);

  const openLogSheet = () => {
    haptic();
    window.dispatchEvent(new Event("open-log-sheet"));
  };

  // Move card: steps rendered as a compact "6.2k" when ≥ 1000, else the raw count.
  const move = summary?.cards.move;
  const stepsCompact = (move?.steps ?? 0) >= 1000;
  const stepsK = ((move?.steps ?? 0) / 1000).toFixed(1);

  return (
    <main
      className="min-h-svh px-6 pb-28 pt-14"
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
    >
      {loading && !summary ? (
        <TodaySkeleton />
      ) : !summary ? (
        <div className="flex h-64 flex-col items-center justify-center gap-3 text-center">
          <p className="max-w-xs text-sm text-text-subtle">
            Couldn&apos;t load your day. Connect your databases and try again.
          </p>
          <button
            type="button"
            onClick={refetch}
            className="rounded-full border border-border px-4 py-2 text-[13px] font-medium"
          >
            Retry
          </button>
        </div>
      ) : (
        <div key={selectedDate}>
          {/* Date line + greeting + voice (left) · Profile avatar (right).
              The avatar sits OUTSIDE the riseIn stagger so it's always present. */}
          <div className="flex items-start justify-between gap-3">
            <motion.header {...riseIn(0)} className="min-w-0 flex-1">
              <DateLine
                date={selectedDate}
                phaseWord={summary.phaseWord}
                onDateChange={changeDate}
              />
              <h1 className="mt-1.5 font-display text-[23px] font-semibold tracking-[-0.01em]">
                {isToday ? summary.greeting : "Looking back"}
              </h1>
              <VoiceLine line={summary.voiceLine} />
            </motion.header>
            <ProfileAvatar />
          </div>

          {/* 2×2 domain grid */}
          <motion.div {...riseIn(1)} className="relative mt-7">
            <DayCloseCelebration active={celebrate} />
            <div className="grid grid-cols-2 gap-2.5">
              <DomainCard
                label="Food"
                value={summary.cards.food.kcalLeft}
                unit=" left"
                support={summary.cards.food.note}
                tick={summary.cards.food.tick}
                tickIndex={0}
                celebrate={celebrate}
                onTap={() => {
                  haptic();
                  setFoodOpen(true);
                }}
              />
              <DomainCard
                label="Move"
                // Compact "6.2k" form (matches the mockup). AnimatedNumber rounds
                // to whole units, so the decimal-thousands value renders as text;
                // small step counts (< 1k) still count up via `value`.
                text={stepsCompact ? stepsK : undefined}
                value={stepsCompact ? undefined : (move?.steps ?? 0)}
                unit={stepsCompact ? "k" : undefined}
                support={`steps · ${formatCount(move?.activeKcal ?? 0)} active kcal`}
                tick={summary.cards.move.tick}
                tickIndex={1}
                celebrate={celebrate}
                onTap={() => {
                  haptic();
                  router.push("/fitness");
                }}
              />
              <DomainCard
                label="Mind"
                text={summary.cards.mind.state}
                muted={summary.cards.mind.state === "—"}
                support={summary.cards.mind.support}
                tick={summary.cards.mind.tick}
                tickIndex={2}
                celebrate={celebrate}
                onTap={() => {
                  haptic();
                  router.push("/wellness");
                }}
              />
              <DomainCard
                label="Skin"
                text={summary.cards.skin.state}
                muted={summary.cards.skin.state === "—"}
                support={summary.cards.skin.support}
                tick={summary.cards.skin.tick}
                tickIndex={3}
                celebrate={celebrate}
                onTap={() => {
                  haptic();
                  router.push("/skincare");
                }}
              />
            </div>
          </motion.div>

          {/* "Your week" — Sunday-only slim entry to the week-recap sheet
              (the 2×2 grid stays the hero; this sits below it). */}
          {isSunday && (
            <motion.button
              type="button"
              {...riseIn(2)}
              {...pressTo(0.97)}
              onClick={() => {
                haptic();
                setRecapOpen(true);
              }}
              className="mt-4 flex w-full items-center justify-between rounded-[22px] border border-border bg-bg px-4 py-3.5 text-left"
            >
              <div>
                <span className="caps-label !text-[10px]">Your week</span>
                <p className="mt-0.5 text-[13px] text-text-subtle">How the week added up</p>
              </div>
              <IconChevronRight size={16} className="text-text-subtle" />
            </motion.button>
          )}

          {/* Meals */}
          <motion.section {...riseIn(3)} className="mt-8">
            <div className="flex items-baseline justify-between">
              <span className="caps-label">Meals</span>
              <div className="flex items-center gap-3">
                <span className="text-[11.5px] tnum text-text-subtle">
                  {formatCount(mealsTotal)} kcal today
                </span>
                <motion.button
                  type="button"
                  {...pressTo(0.94)}
                  onClick={openLogSheet}
                  aria-label="Log a meal"
                  className="flex h-7 w-7 items-center justify-center rounded-full border border-border text-text-primary"
                >
                  <IconPlus size={15} />
                </motion.button>
              </div>
            </div>

            {mealGroups.length === 0 && pendingHere.length === 0 ? (
              <div className="mt-3 rounded-[22px] border border-border bg-bg p-6 text-center">
                <p className="text-[13px] text-text-subtle">
                  {isToday ? "Nothing logged yet" : "No meals logged this day"}
                </p>
                {isToday && (
                  <p className="mt-1 text-[11.5px] text-text-subtle">
                    Tap ＋ or the mic to add one
                  </p>
                )}
              </div>
            ) : (
              <>
                {mealGroups.map((g) => (
                  <MealGroup
                    key={g.type}
                    mealType={g.type}
                    logs={g.rows}
                    pendingIds={pendingIds}
                    onChanged={revalidate}
                  />
                ))}
                {/* Photo-pending rows: quiet placeholders while analysis runs. */}
                {pendingHere.map((p) => (
                  <div
                    key={p.id}
                    className="mt-3 flex items-center gap-3 rounded-[22px] border border-border bg-bg p-4"
                  >
                    <span className="h-3.5 w-3.5 flex-none animate-spin rounded-full border-2 border-text-subtle border-t-transparent" />
                    <span className="text-[13px] text-text-subtle">Analyzing photo…</span>
                  </div>
                ))}
              </>
            )}
          </motion.section>
        </div>
      )}

      <FoodDetailSheet open={foodOpen} onClose={() => setFoodOpen(false)} date={selectedDate} />
      <WeekRecapSheet
        open={recapOpen}
        onClose={() => setRecapOpen(false)}
        anchorMonday={mondayOf(selectedDate)}
      />
    </main>
  );
}

/** Loading skeleton in the design language — outline cards, no spinner-in-void. */
function TodaySkeleton() {
  return (
    <div className="animate-pulse" role="status" aria-busy="true">
      <span className="sr-only">Loading your day</span>
      <div className="h-3 w-40 rounded bg-surface" />
      <div className="mt-2 h-6 w-52 rounded bg-surface" />
      <div className="mt-4 h-4 w-64 rounded bg-surface" />
      <div className="mt-7 grid grid-cols-2 gap-2.5">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-[96px] rounded-[22px] border border-border bg-surface/40" />
        ))}
      </div>
      <div className="mt-8 h-3 w-16 rounded bg-surface" />
      <div className="mt-3 h-24 rounded-[22px] border border-border bg-surface/40" />
      <div className="mt-3 h-24 rounded-[22px] border border-border bg-surface/40" />
    </div>
  );
}
