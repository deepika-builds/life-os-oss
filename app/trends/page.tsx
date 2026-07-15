"use client";

import { useCallback, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { motion } from "framer-motion";
import { Card, CardLabel } from "@/components/ui/card";
import { Chip } from "@/components/ui/chip";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { useToast } from "@/components/ui/toast";
import { riseIn, haptic, pressTo } from "@/lib/motion";
import { formatCount } from "@/lib/format";
import { formatWeight, type Units } from "@/lib/units";
import { localDateString, localDateStringOffset, mondayOf } from "@/lib/date";
import { WeekRecapSheet } from "@/components/recap/week-recap-sheet";
import { MOOD_LABELS } from "@/lib/mood";
import type { TrendsPayload } from "@/lib/trends";
import type { HealthProfile, WeightEntry } from "@/lib/types";
import type { CycleEntry } from "@/lib/cycle";
import type { MoodBand, MoodPoint, ScoredMoodPoint } from "@/components/trends/trends-charts";

// Recharts (the chart-drawing library) is only ever imported inside
// trends-charts.tsx, and both chart components below are loaded dynamically
// with ssr:false so its ~90kb+ never lands in the shared/main app bundle —
// trends is the one page that pays for it, on demand. Both dynamic() calls
// point at the same module specifier, so they share one code-split chunk.
const TrendsCharts = dynamic(() => import("@/components/trends/trends-charts"), {
  ssr: false,
  loading: () => <ChartsSkeleton />,
});
const WeightChart = dynamic(
  () => import("@/components/trends/trends-charts").then((m) => m.WeightChart),
  { ssr: false, loading: () => <WeightChartSkeleton /> }
);
const MoodChart = dynamic(
  () => import("@/components/trends/trends-charts").then((m) => m.MoodChart),
  { ssr: false, loading: () => <MoodChartSkeleton /> }
);

type WindowDays = 7 | 30;

interface WeightWindow {
  entries: WeightEntry[];
  configured: boolean;
  targetWeightKg: number;
}

interface MoodWindow {
  moods: MoodPoint[];
}

function ChartsSkeleton() {
  return <div className="h-[190px] w-full animate-pulse rounded-2xl bg-surface" />;
}

function WeightChartSkeleton() {
  return <div className="h-[140px] w-full animate-pulse rounded-2xl bg-surface" />;
}

function MoodChartSkeleton() {
  return <div className="h-[140px] w-full animate-pulse rounded-2xl bg-surface" />;
}

export default function TrendsPage() {
  const { show } = useToast();
  const [windowDays, setWindowDays] = useState<WindowDays>(30);
  const [data, setData] = useState<TrendsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  // "Your week" entry — opens the week-recap sheet anchored to the current
  // calendar week (the sheet does its own fetching; no data lives here).
  const [recapOpen, setRecapOpen] = useState(false);

  // Weight card — independent fetch from the nutrition trends above (a user
  // may log weight without logging meals), same window toggle.
  const [weightData, setWeightData] = useState<WeightWindow | null>(null);
  const [units, setUnits] = useState<Units>("metric");

  // Mood card — same window-fetch shape as weight (moods are date-scoped,
  // re-fetched on window change). Period bands come from a SEPARATE,
  // window-independent cycle-history fetch below (history isn't paged by
  // the 7d/30d toggle — see /api/cycle's `history` field), then clipped to
  // the current window at render time so the toggle doesn't need a refetch.
  const [moodData, setMoodData] = useState<MoodWindow | null>(null);
  const [cycleHistory, setCycleHistory] = useState<CycleEntry[]>([]);

  // "Log for another day" backdate row — mirrors the cycle page's backdate
  // escape hatch (app/cycle/page.tsx) markup and error-surfacing.
  const [logOpen, setLogOpen] = useState(false);
  const [logDate, setLogDate] = useState("");
  const [logWeight, setLogWeight] = useState("");
  const [logSaving, setLogSaving] = useState(false);

  const fetchData = useCallback(
    (days: WindowDays) => {
      setLoading(true);
      setError(false);
      fetch(`/api/nutrition/trends?days=${days}`)
        .then((r) => {
          if (!r.ok) throw new Error("failed");
          return r.json() as Promise<TrendsPayload>;
        })
        .then(setData)
        .catch(() => {
          setError(true);
          show({ title: "Couldn't load your trends", sub: "Check your connection", variant: "error" });
        })
        .finally(() => setLoading(false));
    },
    [show]
  );

  const fetchWeight = useCallback(
    (days: WindowDays) => {
      const end = localDateString();
      const start = localDateStringOffset(-(days - 1));
      fetch(`/api/weight?start=${start}&end=${end}`)
        .then((r) => {
          if (!r.ok) throw new Error("failed");
          return r.json() as Promise<WeightWindow>;
        })
        .then(setWeightData)
        .catch(() => {
          show({ title: "Couldn't load your weight trend", sub: "Check your connection", variant: "error" });
        });
    },
    [show]
  );

  const fetchMood = useCallback(
    (days: WindowDays) => {
      const end = localDateString();
      const start = localDateStringOffset(-(days - 1));
      fetch(`/api/wellness?start=${start}&end=${end}`)
        .then((r) => {
          if (!r.ok) throw new Error("failed");
          return r.json() as Promise<MoodWindow>;
        })
        .then(setMoodData)
        .catch(() => {
          show({ title: "Couldn't load your mood trend", sub: "Check your connection", variant: "error" });
        });
    },
    [show]
  );

  useEffect(() => {
    // Refetch on mount and whenever the 7d/30d toggle changes (external
    // event triggering a new request), not state derived from other state.
    fetchData(windowDays);
    fetchWeight(windowDays);
    fetchMood(windowDays);
  }, [fetchData, fetchWeight, fetchMood, windowDays]);

  // Cycle history for the mood chart's period bands — fetched once on mount
  // (not window-scoped: /api/cycle returns up to 24 entries regardless of
  // the 7d/30d toggle, per its route comment), then clipped to whichever
  // window is active at render time below.
  useEffect(() => {
    let cancelled = false;
    fetch("/api/cycle")
      .then((r) => (r.ok ? (r.json() as Promise<{ history?: CycleEntry[] }>) : null))
      .then((d) => {
        if (!cancelled && d?.history) setCycleHistory(d.history);
      })
      .catch(() => {
        // Bands are supplementary shading — the mood line itself still
        // renders without them, so fail silently rather than toasting.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Units live on the health profile, not the /api/weight response — this
  // page has no other reason to fetch the profile, so pull it once on mount
  // (the cheapest source consistent with how Profile itself reads units).
  useEffect(() => {
    let cancelled = false;
    fetch("/api/health-profile")
      .then((r) => (r.ok ? (r.json() as Promise<HealthProfile>) : null))
      .then((p) => {
        if (!cancelled && p?.units) setUnits(p.units);
      })
      .catch(() => {
        /* keep metric default */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  function selectWindow(days: WindowDays) {
    if (days === windowDays) return;
    haptic();
    setWindowDays(days);
  }

  async function saveWeightEntry() {
    const n = parseFloat(logWeight);
    if (!logDate || !Number.isFinite(n)) return;
    haptic();
    setLogSaving(true);
    try {
      const r = await fetch("/api/weight", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ weightKg: n, date: logDate }),
      });
      if (!r.ok) {
        const payload = await r.json().catch(() => null);
        show({ title: payload?.error ?? "Couldn't save — try again", variant: "error" });
        return;
      }
      setLogOpen(false);
      setLogDate("");
      setLogWeight("");
      fetchWeight(windowDays);
      show({ title: "Saved", durationMs: 1400 });
    } catch {
      show({ title: "Couldn't save — try again", variant: "error" });
    } finally {
      setLogSaving(false);
    }
  }

  if (loading && !data) {
    return (
      <main className="min-h-svh px-6 pb-28 pt-14" aria-busy="true">
        <div className="h-3 w-36 rounded-full bg-surface" />
        <div className="mt-4 h-8 w-48 rounded-full bg-surface" />
        <div className="mt-3 h-9 w-full rounded-full bg-surface" />
        <div className="mt-6 h-[190px] w-full rounded-2xl bg-surface" />
        <div className="mt-4 grid grid-cols-2 gap-2.5">
          <div className="h-20 rounded-[22px] border border-border bg-surface/40" />
          <div className="h-20 rounded-[22px] border border-border bg-surface/40" />
        </div>
        <div className="mt-6 h-40 rounded-[22px] border border-border bg-surface/40" />
      </main>
    );
  }

  const loggedDays = data?.loggedDays ?? 0;
  const hasData = loggedDays > 0;
  const sparse = hasData && data !== null && loggedDays / data.totalDays < 0.5;

  const weightEntries = weightData?.entries ?? [];
  const weightConfigured = weightData?.configured ?? false;
  const targetWeightKg = weightData?.targetWeightKg ?? 0;
  const latestWeight = weightEntries[weightEntries.length - 1];
  const weightDelta =
    weightEntries.length > 1 ? latestWeight.weightKg - weightEntries[0].weightKg : null;
  // The chip renders the FORMATTED magnitude, and formatWeight rounds
  // (imperial → whole lb, metric → 0.1 kg), so raw sub-resolution noise
  // (< ~0.23 kg in lb) would show as "+0 lb" / "-0.0 kg". A zero delta
  // carries no information — suppress the chip whenever the displayed
  // magnitude rounds to zero in the user's units.
  const weightDeltaText = weightDelta !== null ? formatWeight(Math.abs(weightDelta), units) : null;
  const showWeightDelta =
    weightDelta !== null && weightDeltaText !== null && parseFloat(weightDeltaText) !== 0;

  // /api/wellness's range payload now includes tag-only days (score: null,
  // logged Mind entries with mood TAGS but no 1-5 score) so /cycle's
  // symptom-timing patterns can see them — see lib/symptom-patterns.ts.
  // This card is a numeric mood-SCORE line, though: a tag-only point has no
  // y-value to plot and would either leave a line gap or (worse) render a
  // bogus dot at whatever recharts coerces a null score to. Filter them out
  // here, at the one place this page reads moodData, so the chart and the
  // "latest mood" badge below only ever see scored days. MoodChart's prop
  // type is ScoredMoodPoint[], so skipping this narrowing fails tsc.
  const moods: ScoredMoodPoint[] = (moodData?.moods ?? []).filter(
    (m): m is ScoredMoodPoint => m.score !== null
  );
  const latestMood = moods.length > 0 ? moods[moods.length - 1] : null;

  // Period bands for the mood chart, clipped to the active window.
  // `effectiveEnd` mirrors lib/cycle-calendar.ts's monthGrid open-entry
  // rule exactly: the newest entry (idx 0) with a null periodEnd is still
  // bleeding today (or up to the window's end, if that's earlier); any
  // OTHER null-end entry — which the API shouldn't produce but doesn't
  // guarantee against — only marks its start day ("start-day-only"),
  // matching monthGrid's convention for that case.
  const windowEnd = localDateString();
  const windowStart = localDateStringOffset(-(windowDays - 1));
  const bands: MoodBand[] = cycleHistory
    .map((entry, idx) => {
      const effectiveEnd =
        entry.periodEnd !== null
          ? entry.periodEnd
          : idx === 0 && windowEnd >= entry.periodStart
            ? windowEnd
            : entry.periodStart;
      return { start: entry.periodStart, end: effectiveEnd };
    })
    .filter((b) => b.end >= windowStart && b.start <= windowEnd)
    .map((b) => ({
      start: b.start < windowStart ? windowStart : b.start,
      end: b.end > windowEnd ? windowEnd : b.end,
    }));

  return (
    <main className="min-h-svh px-6 pb-28 pt-14">
      <motion.header {...riseIn(0)} className="flex items-center justify-between">
        <Link href="/" className="text-[13px] text-text-subtle">&larr; Today</Link>
      </motion.header>

      <motion.div {...riseIn(0)} className="mt-4 flex items-center justify-between">
        <div className="caps-label">Trends</div>
      </motion.div>

      <motion.div {...riseIn(1)} className="mt-3 flex gap-2">
        <Chip selected={windowDays === 7} onClick={() => selectWindow(7)}>
          7 days
        </Chip>
        <Chip selected={windowDays === 30} onClick={() => selectWindow(30)}>
          30 days
        </Chip>
      </motion.div>

      {!hasData ? (
        <motion.div {...riseIn(2)} className="mt-6">
          <Card className="py-10 text-center">
            <p className="text-[14px] font-medium text-text-primary">No history yet</p>
            <p className="mt-1.5 text-[12.5px] text-text-subtle">
              Log a few meals and your trends will show up here.
            </p>
          </Card>
        </motion.div>
      ) : (
        <>
          <motion.div {...riseIn(2)} className="mt-6">
            <TrendsCharts days={data!.days} />
            <div className="mt-1.5 flex items-center justify-center gap-4 text-[11px] text-text-subtle">
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-[2px] bg-text-primary/85" /> Calories
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-good" /> Protein
              </span>
            </div>
          </motion.div>

          <motion.div {...riseIn(3)} className="mt-5 grid grid-cols-2 gap-2.5">
            <Card>
              <CardLabel>Avg kcal / logged day</CardLabel>
              <div className="mt-2 flex items-baseline gap-1">
                <AnimatedNumber
                  value={data!.avg.kcal}
                  className="font-display text-[26px] font-bold leading-none tracking-[-0.01em]"
                />
              </div>
              {sparse ? (
                <p className="mt-1.5 inline-block rounded-full bg-status-amber/15 px-2 py-0.5 text-[11px] font-semibold text-status-amber">
                  Only {loggedDays} of {data!.totalDays} days logged
                </p>
              ) : (
                <p className="mt-1.5 text-[11px] text-text-subtle">
                  {loggedDays} of {data!.totalDays} days logged
                </p>
              )}
            </Card>
            <Card>
              <CardLabel>Avg protein / logged day</CardLabel>
              <div className="mt-2 flex items-baseline gap-1">
                <AnimatedNumber
                  value={data!.avg.protein}
                  className="font-display text-[26px] font-bold leading-none tracking-[-0.01em]"
                />
                <span className="text-[12px] font-medium text-text-subtle">g</span>
              </div>
              <p className="mt-1.5 text-[11px] text-text-subtle">
                {windowDays === 7 ? "past week" : "past month"}
              </p>
            </Card>
          </motion.div>

          <motion.div {...riseIn(4)} className="mt-4">
            <Card>
              <CardLabel>Most logged</CardLabel>
              {data!.topFoods.length === 0 ? (
                <p className="mt-2.5 text-[12.5px] text-text-subtle">Nothing repeats yet.</p>
              ) : (
                <div className="mt-1.5">
                  {data!.topFoods.map((food) => (
                    <div
                      key={food.name}
                      className="flex items-center justify-between border-b border-border py-2.5 last:border-b-0"
                    >
                      <span className="text-[13px] font-medium text-text-primary">{food.name}</span>
                      <span className="text-[11.5px] tnum text-text-subtle">
                        {food.count}&times; &middot; {formatCount(food.avgKcal)} kcal avg
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </motion.div>
        </>
      )}

      {/* ── Weight ─────────────────────────────────────────── */}
      <motion.div {...riseIn(5)} className="mt-4">
        <Card>
          <CardLabel>Weight</CardLabel>
          {weightData === null ? (
            <div className="mt-2.5">
              <WeightChartSkeleton />
            </div>
          ) : !weightConfigured ? (
            <p className="mt-2.5 text-[12.5px] text-text-subtle">
              Weight history isn&apos;t set up yet — run the setup script to add the Weight Log database.
            </p>
          ) : weightEntries.length === 0 ? (
            <p className="mt-2.5 text-[12.5px] text-text-subtle">
              Log your weight from Profile to start the trend.
            </p>
          ) : (
            <>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="font-display text-[26px] font-bold leading-none tracking-[-0.01em] tnum">
                  {formatWeight(latestWeight.weightKg, units)}
                </span>
                {showWeightDelta && (
                  <span className="text-[12px] font-medium tnum text-text-subtle">
                    {weightDelta! >= 0 ? "+" : "-"}
                    {weightDeltaText}
                  </span>
                )}
              </div>
              <div className="mt-2.5">
                <WeightChart entries={weightEntries} targetWeightKg={targetWeightKg} units={units} />
              </div>
            </>
          )}
          {weightConfigured && (
            <div className="mt-3">
              <button
                type="button"
                onClick={() => {
                  haptic();
                  setLogOpen((o) => !o);
                }}
                className="text-[12px] text-text-subtle"
              >
                Log for another day
              </button>
              {logOpen && (
                <div className="mt-2 flex items-center gap-2">
                  <input
                    type="date"
                    value={logDate}
                    max={localDateString()}
                    onChange={(e) => setLogDate(e.target.value)}
                    aria-label="weight date"
                    className="min-w-0 flex-1 rounded-2xl border border-border bg-bg px-3.5 py-2.5 text-[13px]"
                  />
                  <input
                    type="number"
                    inputMode="decimal"
                    step={0.1}
                    value={logWeight}
                    onChange={(e) => setLogWeight(e.target.value)}
                    placeholder="kg"
                    aria-label="weight (kg)"
                    className="w-20 min-w-0 rounded-2xl border border-border bg-bg px-3.5 py-2.5 text-[13px] tnum"
                  />
                  <button
                    type="button"
                    disabled={!logDate || !logWeight || logSaving}
                    onClick={saveWeightEntry}
                    className="rounded-2xl border border-border px-4 py-2.5 text-[12.5px] font-semibold disabled:opacity-50"
                  >
                    Save
                  </button>
                </div>
              )}
            </div>
          )}
        </Card>
      </motion.div>

      {/* ── Mood ───────────────────────────────────────────── */}
      {/* Placed after Weight, not between the kcal/protein stat cards and
          Weight: those two stat cards are a matched pair (both nutrition
          averages, same grid row) and Weight/Mood are both single-metric
          trend-line cards, so grouping trend-line-with-chart cards together
          reads better than interleaving a third card type between an
          already-paired row. */}
      <motion.div {...riseIn(6)} className="mt-4">
        <Card>
          <CardLabel>Mood</CardLabel>
          {moodData === null ? (
            <div className="mt-2.5">
              <MoodChartSkeleton />
            </div>
          ) : moods.length === 0 ? (
            <p className="mt-2.5 text-[12.5px] text-text-subtle">
              Log your mood in Mind to see it here.
            </p>
          ) : (
            <>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="font-display text-[26px] font-bold leading-none tracking-[-0.01em] tnum">
                  {MOOD_LABELS[latestMood!.score] ?? "Logged"} &middot; {latestMood!.score}/5
                </span>
              </div>
              <div className="mt-2.5">
                <MoodChart moods={moods} bands={bands} />
              </div>
            </>
          )}
        </Card>
      </motion.div>

      {/* ── Your week ──────────────────────────────────────── */}
      {/* Last card, after the trend-line pair (Weight/Mood): the recap is a
          different artifact — a sheet entry, not another chart — so it closes
          the page rather than interleaving with the grouped chart cards.
          Always present: the sheet handles its own empty states honestly. */}
      <motion.button
        type="button"
        {...riseIn(7)}
        {...pressTo(0.97)}
        onClick={() => {
          haptic();
          setRecapOpen(true);
        }}
        className="mt-4 flex w-full items-center justify-between rounded-[22px] border border-border bg-bg p-4 text-left"
      >
        <div>
          <CardLabel>Your week</CardLabel>
          <p className="mt-1.5 text-[13px] text-text-subtle">
            Food, move, mind, skin &amp; cycle in one digest
          </p>
        </div>
        <span className="text-[13px] font-medium text-text-subtle">&rarr;</span>
      </motion.button>

      {error && !data && (
        <p className="mt-6 text-center text-[12.5px] text-text-subtle">
          Couldn&apos;t load your trends.
        </p>
      )}

      <WeekRecapSheet
        open={recapOpen}
        onClose={() => setRecapOpen(false)}
        anchorMonday={mondayOf(localDateString())}
      />
    </main>
  );
}
