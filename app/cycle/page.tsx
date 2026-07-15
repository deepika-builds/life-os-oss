"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { PhaseTrack } from "@/components/cycle/phase-track";
import { MonthGrid } from "@/components/cycle/month-grid";
import { PatternsList } from "@/components/cycle/patterns-list";
import { Card, CardLabel } from "@/components/ui/card";
import { Chip } from "@/components/ui/chip";
import { IconChevronRight } from "@/components/icons";
import { useToast } from "@/components/ui/toast";
import { riseIn, pressTo, haptic } from "@/lib/motion";
import { cn } from "@/lib/cn";
import { localDateString, localDateStringOffset } from "@/lib/date";
import { monthGrid } from "@/lib/cycle-calendar";
import {
  symptomFrequency,
  timingPatterns,
  earliestSymptomLogDate,
  type TimingOccurrence,
} from "@/lib/symptom-patterns";
import type { CyclePhase, CycleStatus, PhaseGuidance, CycleEntry } from "@/lib/cycle";
import type { MoodTag } from "@/lib/wellness";

interface CycleData {
  status: CycleStatus | null;
  guidance: PhaseGuidance | null;
  todayMood: string;
  todaySymptoms: string[];
  history: CycleEntry[];
}

interface WellnessMood {
  date: string;
  score: number | null;
  tags: MoodTag[];
}

const PHASE_TEXT: Record<CyclePhase, string> = {
  Menstrual: "text-phase-menstrual",
  Follicular: "text-phase-follicular",
  Ovulation: "text-phase-ovulation",
  Luteal: "text-phase-luteal",
};

// Stable reference (not a fresh `[]` per render) so the HISTORY grid's
// useMemo dependency array doesn't churn while `data` is still loading.
const EMPTY_HISTORY: CycleEntry[] = [];
// Same stable-reference reasoning for the PATTERNS fold-out's timing useMemo.
const EMPTY_MOODS: WellnessMood[] = [];

const MOOD_OPTIONS = ["Great", "Good", "Okay", "Low", "Anxious", "Irritable"];
const MOOD_EMOJIS: Record<string, string> = {
  Great: "✨", Good: "🙂", Okay: "😐", Low: "😔", Anxious: "😰", Irritable: "😤",
};
const SYMPTOM_OPTIONS = [
  "Cramps", "Bloating", "Headache", "Fatigue", "Back pain",
  "Breast tenderness", "Nausea", "Spotting", "Insomnia", "Acne", "Food cravings",
];

/** "June 27" — month + day, timezone-safe (parse at noon to dodge DST rollbacks). */
function formatDate(iso: string): string {
  return new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
  });
}

/** "Jun 12" — short month + day, for HISTORY rows. Same noon-anchor idiom. */
function formatShortDate(iso: string): string {
  return new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
}

/** "June 2026" — month nav header. */
function formatMonthLabel(year: number, month: number): string {
  return new Date(`${year}-${String(month).padStart(2, "0")}-01T12:00:00`).toLocaleDateString(
    "en-US",
    { month: "long", year: "numeric" }
  );
}

interface YearMonth {
  year: number;
  month: number; // 1-12
}

/** {year, month} for a YYYY-MM-DD string. */
function ymOf(dateStr: string): YearMonth {
  const [year, month] = dateStr.split("-").map(Number);
  return { year, month };
}

/** Comparable key so two YearMonths can be ordered/clamped. */
function ymKey({ year, month }: YearMonth): number {
  return year * 12 + month;
}

/** One quiet guidance row: 38px caps key + one sentence. Eat / Move / Feel. */
function GuidanceRow({ label, text }: { label: string; text: string }) {
  return (
    <div className="flex items-baseline gap-3 rounded-2xl border border-border px-3.5 py-3">
      <span className="w-[38px] flex-none caps-label !text-[10px] !tracking-[0.1em]">{label}</span>
      <span className="text-[12.5px] leading-[1.5] text-text-secondary">{text}</span>
    </div>
  );
}

export default function CyclePage() {
  const { show } = useToast();

  const [data, setData] = useState<CycleData | null>(null);
  // Wellness range fetch — feeds PATTERNS' tag-timing rows. Own state with
  // its own mount-time loader (fetchWellness below): cycle-only mutations
  // (history edits/deletes, period CTAs) must not pay a wellness query on
  // every refetch. Only log_daily also refetches it, since that's the one
  // action that can add symptomLog dates.
  const [moods, setMoods] = useState<WellnessMood[]>(EMPTY_MOODS);
  const [loading, setLoading] = useState(true);
  const [acting, setActing] = useState(false);

  // Backdate escape hatch for period_started / period_ended.
  const [backdateOpen, setBackdateOpen] = useState(false);
  const [backdate, setBackdate] = useState("");

  // Daily mood/symptom logging (demoted secondary section).
  const [logOpen, setLogOpen] = useState(false);
  const [selectedMood, setSelectedMood] = useState("");
  const [selectedSymptoms, setSelectedSymptoms] = useState<string[]>([]);
  const [logSaved, setLogSaved] = useState(false);
  const [logSaving, setLogSaving] = useState(false);

  // HISTORY fold-out: month grid + editable past cycles.
  const [historyOpen, setHistoryOpen] = useState(false);
  const [view, setView] = useState<YearMonth>(() => ymOf(localDateString()));
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftStart, setDraftStart] = useState("");
  const [draftEnd, setDraftEnd] = useState("");
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [editSaving, setEditSaving] = useState(false);
  const [editDeleting, setEditDeleting] = useState(false);

  // PATTERNS fold-out: read-only, so no edit state to reset — just a fold.
  const [patternsOpen, setPatternsOpen] = useState(false);

  // PATTERNS' tag-timing rows need a year of mood tags (365 days back).
  // Fetched once on mount + after a successful log_daily — deliberately NOT
  // part of fetchData, so cycle-only mutations don't trigger a wellness
  // Notion query outside the 60s cache. Degrades to an empty tag list on
  // failure (PATTERNS just shows fewer rows) rather than surfacing an error.
  // Data horizon: the Notion adapter's single non-paginated query returns at
  // most ~100 newest entries on this wide window (the KNOWN GAP documented
  // in lib/wellness.ts + app/api/wellness/route.ts) — counts stay honest,
  // just over a shorter effective window on Notion self-host.
  const fetchWellness = useCallback(() => {
    return fetch(`/api/wellness?start=${localDateStringOffset(-364)}&end=${localDateString()}`)
      .then((r) =>
        r.ok ? (r.json() as Promise<{ moods: WellnessMood[] }>) : { moods: EMPTY_MOODS }
      )
      .then((w) => setMoods(w.moods ?? EMPTY_MOODS))
      .catch(() => setMoods(EMPTY_MOODS));
  }, []);

  const fetchData = useCallback(() => {
    setLoading(true);
    return fetch("/api/cycle")
      .then((r) => {
        if (!r.ok) throw new Error("cycle failed");
        return r.json() as Promise<CycleData>;
      })
      .then((d) => {
        setData(d);
        setSelectedMood(d.todayMood ?? "");
        setSelectedSymptoms(d.todaySymptoms ?? []);
        setLogSaved(false);
        // Fresh data invalidates any in-flight history edit: drafts were
        // prefilled from the OLD entry values (re-saving them would silently
        // revert a concurrent change), and an armed two-tap delete must never
        // survive a data change it wasn't aimed at. One reset closes both.
        setEditingId(null);
        setDraftStart("");
        setDraftEnd("");
        setConfirmingDelete(false);
        // Re-clamp the viewed month into the new data's bounds — an edit that
        // shifts the prediction can strand the view on a now-dead month.
        if (d.status && d.history?.length) {
          const oldest = ymOf(d.history[d.history.length - 1].periodStart);
          const newest = ymOf(d.status.nextPeriodDate);
          setView((v) => {
            const k = ymKey(v);
            if (k < ymKey(oldest)) return oldest;
            if (k > ymKey(newest)) return newest;
            return v;
          });
        }
      })
      .catch(() => {
        setData(null);
        show({ title: "Couldn't load your cycle", sub: "Check your connection", variant: "error" });
      })
      .finally(() => setLoading(false));
  }, [show]);

  useEffect(() => {
    fetchData();
    fetchWellness();
  }, [fetchData, fetchWellness]);

  const handleAction = async (
    action: "period_started" | "period_ended",
    date?: string
  ) => {
    haptic();
    setActing(true);
    try {
      const r = await fetch("/api/cycle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...(date ? { date } : {}) }),
      });
      if (!r.ok) {
        const payload = await r.json().catch(() => null);
        show({
          title: payload?.error ?? "Couldn't save — try again",
          variant: "error",
        });
        return;
      }
      setBackdateOpen(false);
      setBackdate("");
      fetchData();
    } catch {
      show({ title: "Couldn't save — try again", variant: "error" });
    } finally {
      setActing(false);
    }
  };

  const handleLogDaily = async () => {
    haptic();
    setLogSaving(true);
    setLogSaved(false);
    try {
      const r = await fetch("/api/cycle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "log_daily",
          mood: selectedMood || undefined,
          symptoms: selectedSymptoms,
        }),
      });
      if (!r.ok) throw new Error("log failed");
      // log_daily is the one action that can add symptomLog dates (and
      // change today's mood/symptoms), so refetch BOTH loaders — PATTERNS'
      // frequencies/timing update immediately. Both self-handle failures
      // (fetchData catches into its toast, fetchWellness degrades), so this
      // await can't throw into the outer catch. Re-arm the Saved state
      // AFTER the refetch settles: fetchData's .then resets logSaved(false)
      // as part of its fresh-data discipline.
      await Promise.all([fetchData(), fetchWellness()]);
      setLogSaved(true);
    } catch {
      show({ title: "Couldn't save your log", variant: "error" });
    } finally {
      setLogSaving(false);
    }
  };

  const toggleSymptom = (s: string) => {
    setSelectedSymptoms((prev) =>
      prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s]
    );
    setLogSaved(false);
  };

  // Month grid for the HISTORY fold-out — a hook, so it must run on every
  // render (before the early returns below). Guarded with optional chaining
  // since `data`/`status` are null while loading / on fetch failure / the
  // no-cycle-logged-yet empty state.
  const history = data?.history ?? EMPTY_HISTORY;
  const status = data?.status;
  const guidance = data?.guidance;
  const grid = useMemo(() => {
    if (!status) return [];
    const entries = history.map((h) => ({ periodStart: h.periodStart, periodEnd: h.periodEnd }));
    const prediction = { start: status.nextPeriodDate, days: status.periodLength };
    return monthGrid(view.year, view.month, entries, prediction, localDateString());
  }, [view, history, status]);

  // PATTERNS fold-out — read-only, so these are pure derivations of `history`
  // + `moods`, no local edit state involved.
  const frequencies = useMemo(() => symptomFrequency(history), [history]);

  // Footer "since" anchor — the earliest dated symptom in THIS install's own
  // history, not a hardcoded ship date (which would only be true for one
  // install). Null (no dated symptoms yet) → generic footer copy.
  const patternsSince = useMemo(() => {
    const earliest = earliestSymptomLogDate(history);
    return earliest ? formatShortDate(earliest) : null;
  }, [history]);

  const timing = useMemo(() => {
    const cycles = history.map((h) => ({ periodStart: h.periodStart }));

    // Tag occurrences: group the wellness range payload by tag → the dates
    // it appeared on.
    const tagDates = new Map<string, string[]>();
    for (const m of moods) {
      for (const tag of m.tags) {
        const dates = tagDates.get(tag);
        if (dates) dates.push(m.date);
        else tagDates.set(tag, [m.date]);
      }
    }

    // Dated-symptom occurrences: merge each history entry's symptomLog map.
    // Cycles don't share date ranges, so a symptom shouldn't repeat across
    // entries in practice, but a Set dedupes defensively per the spec.
    const symptomDates = new Map<string, Set<string>>();
    for (const entry of history) {
      for (const [symptom, dates] of Object.entries(entry.symptomLog ?? {})) {
        const set = symptomDates.get(symptom) ?? new Set<string>();
        for (const d of dates) set.add(d);
        symptomDates.set(symptom, set);
      }
    }

    const occurrences: TimingOccurrence[] = [
      ...Array.from(tagDates, ([label, dates]) => ({ label, dates })),
      ...Array.from(symptomDates, ([label, dates]) => ({ label, dates: Array.from(dates) })),
    ];

    // maxDay: 2× the median cycle length among entries with a real,
    // completed cycleLength (0 = still-open cycle, no length yet) — the
    // antidote to cycleDayOf's unbounded newest-cycle semantics (see
    // lib/symptom-patterns.ts's JSDoc): generous enough for a genuinely long
    // cycle, tight enough to shed stale/abandoned-cycle day counts. Falls
    // back to 2×35 when no entry has a completed length yet (e.g. only one
    // cycle logged so far, still open).
    const lengths = history
      .map((h) => h.cycleLength)
      .filter((n) => n > 0)
      .sort((a, b) => a - b);
    const medianCycleLength =
      lengths.length === 0
        ? 35
        : lengths.length % 2 === 1
          ? lengths[(lengths.length - 1) / 2]
          : (lengths[lengths.length / 2 - 1] + lengths[lengths.length / 2]) / 2;
    const maxDay = 2 * medianCycleLength;

    return timingPatterns(occurrences, cycles, undefined, maxDay);
  }, [history, moods]);

  const patternsEmpty = frequencies.length === 0 && timing.length === 0;

  if (loading && !data) {
    return (
      <main className="min-h-svh px-6 pb-28 pt-14">
        <div className="h-3 w-32 rounded-full bg-surface" />
        <div className="mt-3 h-6 w-40 rounded-full bg-surface" />
        <div className="mt-4 h-4 w-64 rounded-full bg-surface" />
        <div className="mt-6 h-2 w-full rounded-full bg-surface" />
        <div className="mt-8 h-20 w-full rounded-[22px] bg-surface" />
        <div className="mt-4 space-y-2">
          <div className="h-12 w-full rounded-2xl bg-surface" />
          <div className="h-12 w-full rounded-2xl bg-surface" />
          <div className="h-12 w-full rounded-2xl bg-surface" />
        </div>
      </main>
    );
  }

  // Empty state — no cycle logged yet.
  if (!status) {
    return (
      <main className="min-h-svh px-6 pb-28 pt-14">
        <div className="caps-label">Cycle</div>
        <h1 className="mt-1.5 font-display text-[23px] font-semibold tracking-[-0.01em]">
          Start tracking
        </h1>
        <div className="mt-8 flex flex-col items-center gap-4 text-center">
          <p className="max-w-[240px] text-[13.5px] leading-[1.55] text-text-subtle">
            Log your first period to start tracking your phases and daily guidance.
          </p>
          <motion.button
            type="button"
            {...pressTo(0.97)}
            onClick={() => handleAction("period_started")}
            disabled={acting}
            className="rounded-full border border-border px-5 py-2.5 text-[13px] font-semibold disabled:opacity-50"
          >
            Log period start
          </motion.button>

          {/* Backdate escape hatch — forgetting day 1 shouldn't corrupt the cycle. */}
          <button
            type="button"
            onClick={() => {
              haptic();
              setBackdateOpen((o) => !o);
            }}
            className="text-center text-[12px] text-text-subtle"
          >
            Started on a different day?
          </button>
          {backdateOpen && (
            <div className="flex w-full max-w-[240px] items-center gap-2">
              <input
                type="date"
                value={backdate}
                max={localDateString()}
                onChange={(e) => setBackdate(e.target.value)}
                aria-label="period date"
                className="min-w-0 flex-1 rounded-2xl border border-border bg-bg px-3.5 py-2.5 text-[13px]"
              />
              <button
                type="button"
                disabled={!backdate || acting}
                onClick={() => handleAction("period_started", backdate)}
                className="rounded-2xl border border-border px-4 py-2.5 text-[12.5px] font-semibold disabled:opacity-50"
              >
                Save
              </button>
            </div>
          )}
        </div>
      </main>
    );
  }

  const phaseActive = !!status.periodStart && !status.periodEnd;
  const overdue = status.daysUntilPeriod <= 0;
  const cycleCount = data?.status?.recentCycles.length ?? 0;

  // HISTORY month-nav bounds — [oldest history entry's month, prediction
  // month]. `history` is guaranteed non-empty here (status exists, so the
  // current cycle's entry is at minimum present).
  const oldestYM = ymOf(history[history.length - 1].periodStart);
  const newestYM = ymOf(status.nextPeriodDate);
  const canGoOlder = ymKey(view) > ymKey(oldestYM);
  const canGoNewer = ymKey(view) < ymKey(newestYM);

  const shiftMonth = (delta: number) => {
    haptic();
    setView((v) => {
      let month = v.month + delta;
      let year = v.year;
      if (month < 1) {
        month = 12;
        year -= 1;
      } else if (month > 12) {
        month = 1;
        year += 1;
      }
      const next = { year, month };
      if (ymKey(next) < ymKey(oldestYM) || ymKey(next) > ymKey(newestYM)) return v;
      return next;
    });
  };

  const openRow = (entry: CycleEntry) => {
    haptic();
    if (editingId === entry.id) {
      setEditingId(null);
      setConfirmingDelete(false);
      return;
    }
    setEditingId(entry.id);
    setDraftStart(entry.periodStart);
    setDraftEnd(entry.periodEnd ?? "");
    setConfirmingDelete(false);
  };

  const handleSaveEdit = async (entry: CycleEntry) => {
    // PATCH sends only the fields that actually changed — diff against the
    // entry's current values, not the whole draft.
    const patch: { periodStart?: string; periodEnd?: string } = {};
    if (draftStart && draftStart !== entry.periodStart) patch.periodStart = draftStart;
    if (draftEnd && draftEnd !== (entry.periodEnd ?? "")) patch.periodEnd = draftEnd;
    if (Object.keys(patch).length === 0) {
      setEditingId(null);
      setConfirmingDelete(false);
      return;
    }
    haptic();
    setEditSaving(true);
    try {
      const r = await fetch(`/api/cycle/${entry.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      if (!r.ok) {
        const payload = await r.json().catch(() => null);
        show({ title: payload?.error ?? "Couldn't save — try again", variant: "error" });
        return;
      }
      setEditingId(null);
      setConfirmingDelete(false);
      fetchData();
    } catch {
      show({ title: "Couldn't save — try again", variant: "error" });
    } finally {
      setEditSaving(false);
    }
  };

  const handleDeleteEntry = async (entry: CycleEntry) => {
    if (!confirmingDelete) {
      haptic();
      setConfirmingDelete(true);
      return;
    }
    haptic();
    setEditDeleting(true);
    try {
      const r = await fetch(`/api/cycle/${entry.id}`, { method: "DELETE" });
      if (!r.ok) {
        const payload = await r.json().catch(() => null);
        show({ title: payload?.error ?? "Couldn't delete — try again", variant: "error" });
        return;
      }
      setEditingId(null);
      setConfirmingDelete(false);
      fetchData();
    } catch {
      show({ title: "Couldn't delete — try again", variant: "error" });
    } finally {
      setEditDeleting(false);
    }
  };

  return (
    <main className="min-h-svh px-6 pb-28 pt-14">
      {/* Header: caps label + phase-accent title + voice line */}
      <motion.header {...riseIn(0)}>
        <div className="caps-label tnum">
          Cycle · Day {status.cycleDay} of {status.cycleLength}
        </div>
        <h1 className="mt-1.5 font-display text-[23px] font-semibold tracking-[-0.01em]">
          <span className={PHASE_TEXT[status.currentPhase]}>{status.currentPhase}</span>, day{" "}
          {status.phaseDay}
        </h1>
        {guidance?.headline && (
          <p className="mt-2.5 max-w-[300px] text-[13.5px] leading-[1.55] text-text-secondary">
            {guidance.headline}
          </p>
        )}
      </motion.header>

      {/* Hero: linear phase track */}
      <motion.div {...riseIn(1)}>
        <PhaseTrack
          phases={status.phases}
          currentPhase={status.currentPhase}
          cycleDay={status.cycleDay}
          cycleLength={status.cycleLength}
        />
      </motion.div>

      {/* Next period card */}
      <motion.div {...riseIn(2)} className="mt-4">
        <Card>
          <CardLabel>Next period</CardLabel>
          <div className="mt-1.5 font-display text-[22px] font-bold leading-none tracking-[-0.01em] tnum">
            {formatDate(status.nextPeriodDate)}{" "}
            <span className="font-sans text-[12px] font-semibold text-text-subtle">
              ·{" "}
              {overdue
                ? `${Math.abs(status.daysUntilPeriod)} day${Math.abs(status.daysUntilPeriod) !== 1 ? "s" : ""} late`
                : `in ${status.daysUntilPeriod} day${status.daysUntilPeriod !== 1 ? "s" : ""}`}
            </span>
          </div>
          <div className="mt-1.5 text-[11.5px] text-text-subtle">
            {cycleCount > 0
              ? `based on your last ${cycleCount} cycle${cycleCount !== 1 ? "s" : ""} · avg ${status.cycleLength} days`
              : `estimated · avg ${status.cycleLength} days`}
          </div>
        </Card>
      </motion.div>

      {/* Guidance: Eat / Move / Feel */}
      {guidance && (
        <motion.div {...riseIn(3)} className="mt-4 flex flex-col gap-2">
          <GuidanceRow label="Eat" text={guidance.nutrition} />
          <GuidanceRow label="Move" text={guidance.workout} />
          <GuidanceRow label="Feel" text={guidance.mood} />
        </motion.div>
      )}

      {/* Period CTA — start, or "ended" when a period is active */}
      <motion.div {...riseIn(4)} className="mt-4">
        <motion.button
          type="button"
          {...pressTo(0.98)}
          onClick={() => handleAction(phaseActive ? "period_ended" : "period_started")}
          disabled={acting}
          className="w-full rounded-2xl border border-border px-4 py-3 text-center text-[12.5px] font-semibold disabled:opacity-50"
        >
          {phaseActive ? "Period ended" : "Log period start"}
        </motion.button>

        {/* Backdate escape hatch — forgetting day 1 shouldn't corrupt the cycle. */}
        <button
          type="button"
          onClick={() => {
            haptic();
            setBackdateOpen((o) => !o);
          }}
          className="mt-2 w-full text-center text-[12px] text-text-subtle"
        >
          {phaseActive ? "Ended on a different day?" : "Started on a different day?"}
        </button>
        {backdateOpen && (
          <div className="mt-2 flex items-center gap-2">
            <input
              type="date"
              value={backdate}
              max={localDateString()}
              onChange={(e) => setBackdate(e.target.value)}
              aria-label="period date"
              className="min-w-0 flex-1 rounded-2xl border border-border bg-bg px-3.5 py-2.5 text-[13px]"
            />
            <button
              type="button"
              disabled={!backdate || acting}
              onClick={() =>
                handleAction(phaseActive ? "period_ended" : "period_started", backdate)
              }
              className="rounded-2xl border border-border px-4 py-2.5 text-[12.5px] font-semibold disabled:opacity-50"
            >
              Save
            </button>
          </div>
        )}
      </motion.div>

      {/* Secondary: collapsed daily mood + symptom logging */}
      <motion.div {...riseIn(5)} className="mt-4">
        <button
          type="button"
          onClick={() => {
            haptic();
            setLogOpen((o) => !o);
          }}
          className="flex w-full items-center justify-between py-2"
          aria-expanded={logOpen}
        >
          <span className="caps-label">Log today</span>
          <motion.span animate={{ rotate: logOpen ? 90 : 0 }} className="text-text-subtle">
            <IconChevronRight size={16} />
          </motion.span>
        </button>

        <AnimatePresence initial={false}>
          {logOpen && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              className="overflow-hidden"
            >
              <div className="space-y-4 pt-1">
                <div>
                  <p className="mb-2 text-[11.5px] font-medium text-text-secondary">
                    How are you feeling?
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {MOOD_OPTIONS.map((mood) => (
                      <Chip
                        key={mood}
                        selected={selectedMood === mood}
                        onClick={() => {
                          setSelectedMood(selectedMood === mood ? "" : mood);
                          setLogSaved(false);
                        }}
                      >
                        <span className="mr-1">{MOOD_EMOJIS[mood]}</span>
                        {mood}
                      </Chip>
                    ))}
                  </div>
                </div>

                <div>
                  <p className="mb-2 text-[11.5px] font-medium text-text-secondary">
                    Physical symptoms
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {SYMPTOM_OPTIONS.map((s) => (
                      <Chip
                        key={s}
                        selected={selectedSymptoms.includes(s)}
                        onClick={() => toggleSymptom(s)}
                      >
                        {s}
                      </Chip>
                    ))}
                  </div>
                </div>

                <motion.button
                  type="button"
                  {...pressTo(0.98)}
                  onClick={handleLogDaily}
                  disabled={logSaving || (!selectedMood && selectedSymptoms.length === 0)}
                  className={cn(
                    "w-full rounded-2xl px-4 py-3 text-[13px] font-semibold transition-colors disabled:opacity-50",
                    logSaved
                      ? "bg-status-green text-accent-ink"
                      : "bg-accent text-accent-ink"
                  )}
                >
                  {logSaving ? "Saving…" : logSaved ? "Saved" : "Save today's log"}
                </motion.button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>

      {/* Secondary: collapsed HISTORY — month grid, averages, editable past cycles */}
      <motion.div {...riseIn(6)} className="mt-4">
        <button
          type="button"
          onClick={() => {
            haptic();
            // Collapsing the fold must disarm everything inside it — an
            // armed "Tap again to confirm" delete surviving a collapse
            // would make the next reopen's first tap a permanent delete.
            if (historyOpen) {
              setEditingId(null);
              setDraftStart("");
              setDraftEnd("");
              setConfirmingDelete(false);
            }
            setHistoryOpen((o) => !o);
          }}
          className="flex w-full items-center justify-between py-2"
          aria-expanded={historyOpen}
        >
          <span className="caps-label">History</span>
          <motion.span animate={{ rotate: historyOpen ? 90 : 0 }} className="text-text-subtle">
            <IconChevronRight size={16} />
          </motion.span>
        </button>

        <AnimatePresence initial={false}>
          {historyOpen && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              className="overflow-hidden"
            >
              <div className="space-y-4 pt-1">
                {/* Month nav + grid */}
                <div>
                  <div className="flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => shiftMonth(-1)}
                      disabled={!canGoOlder}
                      aria-label="Previous month"
                      className="p-1.5 text-text-subtle disabled:opacity-30"
                    >
                      <IconChevronRight size={16} className="rotate-180" />
                    </button>
                    <span className="text-[12.5px] font-semibold tnum">
                      {formatMonthLabel(view.year, view.month)}
                    </span>
                    <button
                      type="button"
                      onClick={() => shiftMonth(1)}
                      disabled={!canGoNewer}
                      aria-label="Next month"
                      className="p-1.5 text-text-subtle disabled:opacity-30"
                    >
                      <IconChevronRight size={16} />
                    </button>
                  </div>
                  <div className="mt-2">
                    <MonthGrid cells={grid} />
                  </div>
                </div>

                {/* Averages */}
                <p className="text-center text-[11.5px] tnum text-text-subtle">
                  avg {status.cycleLength}-day cycle · {status.periodLength}-day period
                </p>

                {/* Cycle rows — newest first, tap to edit */}
                <div className="space-y-2">
                  {history.map((entry) => {
                    const isOpenCycle = entry.periodEnd === null;
                    const isEditing = editingId === entry.id;
                    return (
                      <div key={entry.id} className="rounded-2xl border border-border">
                        <button
                          type="button"
                          onClick={() => openRow(entry)}
                          aria-expanded={isEditing}
                          className="flex w-full items-center justify-between px-3.5 py-3 text-left"
                        >
                          <span className="text-[12.5px]">
                            {formatShortDate(entry.periodStart)}
                            {isOpenCycle ? (
                              <span className="text-text-subtle"> · ongoing</span>
                            ) : (
                              <span className="text-text-subtle">
                                {" "}
                                · {entry.cycleLength}-day cycle · {entry.periodLength}-day period
                              </span>
                            )}
                          </span>
                          <motion.span
                            animate={{ rotate: isEditing ? 90 : 0 }}
                            className="text-text-subtle"
                          >
                            <IconChevronRight size={14} />
                          </motion.span>
                        </button>

                        <AnimatePresence initial={false}>
                          {isEditing && (
                            <motion.div
                              initial={{ height: 0, opacity: 0 }}
                              animate={{ height: "auto", opacity: 1 }}
                              exit={{ height: 0, opacity: 0 }}
                              className="overflow-hidden"
                            >
                              <div className="space-y-3 px-3.5 pb-3.5">
                                <div className="flex items-center gap-2">
                                  <input
                                    type="date"
                                    value={draftStart}
                                    max={localDateString()}
                                    onChange={(e) => setDraftStart(e.target.value)}
                                    aria-label="Period start"
                                    className="min-w-0 flex-1 rounded-2xl border border-border bg-bg px-3.5 py-2.5 text-[13px]"
                                  />
                                  <input
                                    type="date"
                                    value={draftEnd}
                                    min={draftStart || undefined}
                                    max={localDateString()}
                                    onChange={(e) => setDraftEnd(e.target.value)}
                                    aria-label="Period end"
                                    className="min-w-0 flex-1 rounded-2xl border border-border bg-bg px-3.5 py-2.5 text-[13px]"
                                  />
                                </div>
                                <div className="flex items-center gap-2">
                                  <motion.button
                                    type="button"
                                    {...pressTo(0.98)}
                                    onClick={() => handleSaveEdit(entry)}
                                    disabled={editSaving || editDeleting}
                                    className="flex-1 rounded-2xl bg-accent px-4 py-2.5 text-[12.5px] font-semibold text-accent-ink disabled:opacity-50"
                                  >
                                    {editSaving ? "Saving…" : "Save"}
                                  </motion.button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteEntry(entry)}
                                    disabled={editSaving || editDeleting}
                                    className="rounded-2xl border border-border px-4 py-2.5 text-[12.5px] font-semibold text-danger disabled:opacity-50"
                                  >
                                    {editDeleting
                                      ? "Deleting…"
                                      : confirmingDelete
                                        ? "Tap again to confirm"
                                        : "Delete"}
                                  </button>
                                </div>
                              </div>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                    );
                  })}
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>

      {/* Secondary: collapsed PATTERNS — read-only cross-cycle frequencies +
          day-timing windows. No edit state: hidden entirely (header
          included) when both lists are empty, per the design spec. */}
      {!patternsEmpty && (
        <motion.div {...riseIn(7)} className="mt-4">
          <button
            type="button"
            onClick={() => {
              haptic();
              setPatternsOpen((o) => !o);
            }}
            className="flex w-full items-center justify-between py-2"
            aria-expanded={patternsOpen}
          >
            <span className="caps-label">Patterns</span>
            <motion.span animate={{ rotate: patternsOpen ? 90 : 0 }} className="text-text-subtle">
              <IconChevronRight size={16} />
            </motion.span>
          </button>

          <AnimatePresence initial={false}>
            {patternsOpen && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: "auto", opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                className="overflow-hidden"
              >
                <PatternsList frequencies={frequencies} timing={timing} sinceLabel={patternsSince} />
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>
      )}
    </main>
  );
}
