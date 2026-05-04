"use client";

import { useState, useEffect } from "react";
import type { CyclePhase } from "@/lib/cycle";
import type { PhaseGuidance } from "@/lib/cycle";

interface CycleStatus {
  currentPhase: CyclePhase;
  cycleDay: number;
  cycleLength: number;
  periodLength: number;
  periodStart: string;
  periodEnd: string | null;
  phaseDay: number;
  phaseTotalDays: number;
  phases: { name: CyclePhase; startDay: number; endDay: number }[];
  recentCycles: { start: string; length: number; periodLength: number }[];
  nextPeriodDate: string;
  daysUntilPeriod: number;
}

interface CycleData {
  status: CycleStatus | null;
  guidance: PhaseGuidance | null;
  todayMood: string;
  todaySymptoms: string[];
}

const PHASE_COLORS: Record<CyclePhase, string> = {
  Menstrual: "#F87171",
  Follicular: "#34D399",
  Ovulation: "#FBBF24",
  Luteal: "#A78BFA",
};

const PHASE_BG: Record<CyclePhase, string> = {
  Menstrual: "bg-phase-menstrual/10",
  Follicular: "bg-phase-follicular/10",
  Ovulation: "bg-phase-ovulation/10",
  Luteal: "bg-phase-luteal/10",
};

const PHASE_TEXT: Record<CyclePhase, string> = {
  Menstrual: "text-phase-menstrual",
  Follicular: "text-phase-follicular",
  Ovulation: "text-phase-ovulation",
  Luteal: "text-phase-luteal",
};

const MOOD_OPTIONS = ["Great", "Good", "Okay", "Low", "Anxious", "Irritable"];
const MOOD_EMOJIS: Record<string, string> = {
  Great: "✨", Good: "🙂", Okay: "😐", Low: "😔", Anxious: "😰", Irritable: "😤",
};

const SYMPTOM_OPTIONS = [
  "Cramps", "Bloating", "Headache", "Fatigue", "Back pain",
  "Breast tenderness", "Nausea", "Spotting", "Insomnia", "Acne", "Food cravings",
];

export default function CyclePage() {
  const [data, setData] = useState<CycleData | null>(null);
  const [loading, setLoading] = useState(true);
  const [acting, setActing] = useState(false);

  // Symptom/mood logging state
  const [selectedMood, setSelectedMood] = useState("");
  const [selectedSymptoms, setSelectedSymptoms] = useState<string[]>([]);
  const [logSaved, setLogSaved] = useState(false);
  const [logSaving, setLogSaving] = useState(false);

  const fetchData = () => {
    setLoading(true);
    fetch("/api/cycle")
      .then((r) => r.json())
      .then((d: CycleData) => {
        setData(d);
        setSelectedMood(d.todayMood ?? "");
        setSelectedSymptoms(d.todaySymptoms ?? []);
      })
      .catch(() => setData(null))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    fetchData();
  }, []);

  const handleAction = async (action: "period_started" | "period_ended") => {
    setActing(true);
    try {
      await fetch("/api/cycle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      fetchData();
    } catch {
      // silently fail
    } finally {
      setActing(false);
    }
  };

  const handleLogDaily = async () => {
    setLogSaving(true);
    setLogSaved(false);
    try {
      await fetch("/api/cycle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "log_daily",
          mood: selectedMood || undefined,
          symptoms: selectedSymptoms,
        }),
      });
      setLogSaved(true);
    } catch {
      // silently fail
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

  if (loading) {
    return (
      <main className="px-5 pb-28">
        <header className="px-6 pt-14 pb-2">
          <p className="text-text-subtle text-xs uppercase tracking-widest">Cycle Tracking</p>
          <h1 className="font-display text-3xl font-bold mt-1 tracking-tight">Your Cycle</h1>
        </header>
        <div className="flex items-center justify-center h-64">
          <div className="w-6 h-6 border-2 border-text-primary border-t-transparent rounded-full animate-spin" />
        </div>
      </main>
    );
  }

  const status = data?.status;
  const guidance = data?.guidance;

  return (
    <main className="px-5 pb-28">
      <header className="px-6 pt-14 pb-2">
        <p className="text-text-subtle text-xs uppercase tracking-widest">Cycle Tracking</p>
        <h1 className="font-display text-3xl font-bold mt-1 tracking-tight">Your Cycle</h1>
      </header>

      {!status ? (
        <div className="bg-surface rounded-2xl p-6 mt-6 text-center">
          <p className="text-text-subtle text-sm">No cycle data yet</p>
          <button
            onClick={() => handleAction("period_started")}
            disabled={acting}
            className="mt-4 px-6 py-3 bg-phase-menstrual text-white rounded-2xl font-semibold text-sm transition-all active:scale-95 disabled:opacity-50"
          >
            Log Period Start
          </button>
        </div>
      ) : (
        <div className="space-y-4 mt-4">
          {/* Current Phase Card */}
          <div className={`${PHASE_BG[status.currentPhase]} rounded-2xl p-5`}>
            <div className="flex items-center justify-between">
              <div>
                <span
                  className={`inline-block px-3 py-1 rounded-full text-xs font-semibold ${PHASE_TEXT[status.currentPhase]}`}
                  style={{ backgroundColor: `${PHASE_COLORS[status.currentPhase]}20` }}
                >
                  {status.currentPhase} Phase
                </span>
                <p className="font-display text-4xl font-bold mt-3 tracking-tight">
                  Day {status.cycleDay}
                </p>
                <p className="text-text-secondary text-sm mt-1">
                  of ~{status.cycleLength} day cycle
                </p>
              </div>
              <div className="text-right">
                <p className="text-text-subtle text-xs mb-1">Phase progress</p>
                <p className="font-display text-2xl font-bold">
                  {status.phaseDay}
                  <span className="text-text-subtle text-base font-normal">/{status.phaseTotalDays}</span>
                </p>
                {/* Mini phase progress bar */}
                <div className="mt-2 h-1.5 w-20 bg-white/40 rounded-full overflow-hidden ml-auto">
                  <div
                    className="h-full rounded-full transition-all duration-500"
                    style={{
                      width: `${Math.round((status.phaseDay / status.phaseTotalDays) * 100)}%`,
                      backgroundColor: PHASE_COLORS[status.currentPhase],
                    }}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Today's Guidance */}
          {guidance && (
            <div className="bg-surface rounded-2xl p-5 space-y-4">
              <div>
                <h2 className="text-xs text-text-subtle uppercase tracking-widest mb-1">Today's Guidance</h2>
                <p className={`text-sm font-semibold ${PHASE_TEXT[status.currentPhase]}`}>
                  {guidance.headline}
                </p>
              </div>

              <div className="space-y-3">
                <div className="flex gap-3">
                  <span className="text-base mt-0.5 flex-shrink-0">🧠</span>
                  <div>
                    <p className="text-[11px] font-semibold text-text-secondary uppercase tracking-wide">Mood &amp; Energy</p>
                    <p className="text-sm text-text-subtle mt-0.5 leading-relaxed">{guidance.mood}</p>
                  </div>
                </div>
                <div className="flex gap-3">
                  <span className="text-base mt-0.5 flex-shrink-0">🥗</span>
                  <div>
                    <p className="text-[11px] font-semibold text-text-secondary uppercase tracking-wide">Nutrition</p>
                    <p className="text-sm text-text-subtle mt-0.5 leading-relaxed">{guidance.nutrition}</p>
                  </div>
                </div>
                <div className="flex gap-3">
                  <span className="text-base mt-0.5 flex-shrink-0">💪</span>
                  <div>
                    <p className="text-[11px] font-semibold text-text-secondary uppercase tracking-wide">Workout</p>
                    <p className="text-sm text-text-subtle mt-0.5 leading-relaxed">{guidance.workout}</p>
                  </div>
                </div>
                <div className="flex gap-3">
                  <span className="text-base mt-0.5 flex-shrink-0">🌿</span>
                  <div>
                    <p className="text-[11px] font-semibold text-text-secondary uppercase tracking-wide">Wellness</p>
                    <p className="text-sm text-text-subtle mt-0.5 leading-relaxed">{guidance.wellness}</p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Log Today — Mood & Symptoms */}
          <div className="bg-surface rounded-2xl p-5 space-y-4">
            <h2 className="text-xs text-text-subtle uppercase tracking-widest">Log Today</h2>

            {/* Mood */}
            <div>
              <p className="text-xs font-medium text-text-secondary mb-2">How are you feeling?</p>
              <div className="grid grid-cols-3 gap-2">
                {MOOD_OPTIONS.map((mood) => (
                  <button
                    key={mood}
                    onClick={() => { setSelectedMood(selectedMood === mood ? "" : mood); setLogSaved(false); }}
                    className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-sm font-medium transition-all ${
                      selectedMood === mood
                        ? "bg-text-primary text-white"
                        : "bg-white text-text-secondary"
                    }`}
                  >
                    <span>{MOOD_EMOJIS[mood]}</span>
                    <span>{mood}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Physical Symptoms */}
            <div>
              <p className="text-xs font-medium text-text-secondary mb-2">Physical symptoms</p>
              <div className="flex flex-wrap gap-2">
                {SYMPTOM_OPTIONS.map((s) => (
                  <button
                    key={s}
                    onClick={() => toggleSymptom(s)}
                    className={`px-3 py-1.5 rounded-full text-xs font-medium transition-all ${
                      selectedSymptoms.includes(s)
                        ? "bg-phase-menstrual/20 text-phase-menstrual border border-phase-menstrual/30"
                        : "bg-white text-text-secondary"
                    }`}
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>

            <button
              onClick={handleLogDaily}
              disabled={logSaving || (!selectedMood && selectedSymptoms.length === 0)}
              className={`w-full py-3 rounded-2xl font-semibold text-sm transition-all active:scale-[0.98] disabled:opacity-40 ${
                logSaved ? "bg-status-green text-white" : "bg-text-primary text-white"
              }`}
            >
              {logSaving ? "Saving..." : logSaved ? "Saved" : "Save Today's Log"}
            </button>
          </div>

          {/* Next Period Prediction */}
          <div
            className={`rounded-2xl p-5 ${
              status.daysUntilPeriod <= 0
                ? "bg-phase-menstrual/10 border border-phase-menstrual/30"
                : status.daysUntilPeriod <= 3
                ? "bg-phase-ovulation/10 border border-phase-ovulation/30"
                : "bg-surface"
            }`}
          >
            <h2 className="text-xs text-text-subtle uppercase tracking-widest mb-2">Next Period</h2>
            {status.daysUntilPeriod > 0 ? (
              <div>
                <p className="font-display text-2xl font-bold tracking-tight">
                  In ~{status.daysUntilPeriod} day{status.daysUntilPeriod !== 1 ? "s" : ""}
                </p>
                <p className="text-sm text-text-subtle mt-1">
                  Expected around{" "}
                  {new Date(status.nextPeriodDate).toLocaleDateString("en-US", {
                    weekday: "short", month: "short", day: "numeric",
                  })}
                </p>
              </div>
            ) : (
              <div>
                <p className="font-display text-2xl font-bold tracking-tight text-phase-menstrual">
                  {Math.abs(status.daysUntilPeriod)} day{Math.abs(status.daysUntilPeriod) !== 1 ? "s" : ""} late
                </p>
                <p className="text-sm text-text-subtle mt-1">
                  Was expected{" "}
                  {new Date(status.nextPeriodDate).toLocaleDateString("en-US", {
                    weekday: "short", month: "short", day: "numeric",
                  })}
                </p>
              </div>
            )}
          </div>

          {/* Phase Timeline */}
          <div className="bg-surface rounded-2xl p-5">
            <h2 className="text-xs text-text-subtle uppercase tracking-widest mb-4">Phase Timeline</h2>
            <div className="flex h-3 rounded-full overflow-hidden gap-0.5">
              {status.phases.map((phase) => {
                const width = ((phase.endDay - phase.startDay + 1) / status.cycleLength) * 100;
                const isActive = status.currentPhase === phase.name;
                return (
                  <div
                    key={phase.name}
                    className="relative rounded-full transition-all"
                    style={{
                      width: `${width}%`,
                      backgroundColor: isActive ? PHASE_COLORS[phase.name] : `${PHASE_COLORS[phase.name]}30`,
                    }}
                  />
                );
              })}
            </div>
            <div className="flex justify-between mt-2">
              {status.phases.map((phase) => (
                <span
                  key={phase.name}
                  className={`text-[10px] ${
                    status.currentPhase === phase.name ? PHASE_TEXT[phase.name] + " font-semibold" : "text-text-subtle"
                  }`}
                >
                  {phase.name}
                </span>
              ))}
            </div>
          </div>

          {/* Period Actions */}
          <div className="bg-surface rounded-2xl p-5">
            <h2 className="text-xs text-text-subtle uppercase tracking-widest mb-3">Log Period</h2>
            <div className="flex gap-3">
              <button
                onClick={() => handleAction("period_started")}
                disabled={acting}
                className="flex-1 px-4 py-3 bg-phase-menstrual text-white rounded-2xl font-semibold text-sm transition-all active:scale-95 disabled:opacity-50"
              >
                Period Started
              </button>
              <button
                onClick={() => handleAction("period_ended")}
                disabled={acting || !status.periodStart || !!status.periodEnd}
                className="flex-1 px-4 py-3 bg-text-primary text-white rounded-2xl font-semibold text-sm transition-all active:scale-95 disabled:opacity-30"
              >
                Period Ended
              </button>
            </div>
          </div>

          {/* Recent Cycles */}
          {status.recentCycles.length > 0 && (
            <div className="bg-surface rounded-2xl p-5">
              <h2 className="text-xs text-text-subtle uppercase tracking-widest mb-3">Recent Cycles</h2>
              <div className="space-y-2">
                {status.recentCycles.map((cycle, i) => (
                  <div key={i} className="flex justify-between items-center py-2 border-b border-border last:border-0">
                    <div>
                      <p className="text-sm font-semibold">
                        {new Date(cycle.start).toLocaleDateString("en-US", {
                          month: "short", day: "numeric", year: "numeric",
                        })}
                      </p>
                      <p className="text-xs text-text-subtle">{cycle.periodLength} day period</p>
                    </div>
                    <div className="text-right">
                      <p className="font-display text-lg font-bold">{cycle.length}</p>
                      <p className="text-xs text-text-subtle">days</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </main>
  );
}
