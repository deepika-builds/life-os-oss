"use client";

import { useState, useEffect } from "react";
import type { CyclePhase } from "@/lib/cycle";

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

interface CycleTips {
  nutrition: string;
  fitness: string;
  wellness: string;
}

interface CycleData {
  status: CycleStatus | null;
  tips: CycleTips | null;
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

export default function CyclePage() {
  const [data, setData] = useState<CycleData | null>(null);
  const [loading, setLoading] = useState(true);
  const [acting, setActing] = useState(false);

  const fetchData = () => {
    setLoading(true);
    fetch("/api/cycle")
      .then((r) => r.json())
      .then(setData)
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
  const tips = data?.tips;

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
                <p className="text-text-subtle text-xs">Phase day</p>
                <p className="font-display text-2xl font-bold">
                  {status.phaseDay}
                  <span className="text-text-subtle text-base font-normal">/{status.phaseTotalDays}</span>
                </p>
              </div>
            </div>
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
                    weekday: "short",
                    month: "short",
                    day: "numeric",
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
                    weekday: "short",
                    month: "short",
                    day: "numeric",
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

          {/* Phase Tips */}
          {tips && (
            <div className="bg-surface rounded-2xl p-5">
              <h2 className="text-xs text-text-subtle uppercase tracking-widest mb-3">
                {status.currentPhase} Phase Tips
              </h2>
              <div className="space-y-3">
                {[
                  { label: "Nutrition", emoji: "🥗", text: tips.nutrition },
                  { label: "Fitness", emoji: "💪", text: tips.fitness },
                  { label: "Wellness", emoji: "🧘", text: tips.wellness },
                ].map(({ label, emoji, text }) => (
                  <div key={label} className="flex gap-3">
                    <span className="text-lg mt-0.5">{emoji}</span>
                    <div>
                      <p className="text-xs font-semibold text-text-secondary">{label}</p>
                      <p className="text-sm text-text-subtle mt-0.5 leading-relaxed">{text}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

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
                          month: "short",
                          day: "numeric",
                          year: "numeric",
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
