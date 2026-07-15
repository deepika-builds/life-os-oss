import type { SymptomFrequency, TimingPattern } from "@/lib/symptom-patterns";

/**
 * Presentational PATTERNS rows for the Cycle PATTERNS fold-out — read-only,
 * no edit affordances, no state. Mirrors MonthGrid's shape (pure render of
 * pre-computed data; the page owns the fold toggle chrome, the fetch, and
 * the useMemo computations that produce `frequencies`/`timing`).
 *
 * Two lists, each a single dash-joined line per row:
 * - SYMPTOMS: cross-cycle prevalence, e.g. "Cramps — 8 of 11 cycles".
 * - TIMING: day-of-cycle window, e.g. "Tired — usually days 25–28 · 6×".
 *   A single-day window (dayLo === dayHi) collapses to "usually day 25"
 *   rather than "days 25–25".
 *
 * `sinceLabel` is the pre-formatted earliest dated-symptom date from THIS
 * install's own history (earliestSymptomLogDate in lib/symptom-patterns.ts)
 * — never a hardcoded ship date, which would only be true for one install
 * (CLAUDE.md's no-hard-coded-personal-data rule). `null` = no dated
 * symptoms recorded yet; the footer falls back to generic copy.
 *
 * The caller hides the whole fold — header included — when both lists are
 * empty; this component assumes at least one is non-empty and doesn't
 * re-check, so it always renders its footer once mounted.
 */
export function PatternsList({
  frequencies,
  timing,
  sinceLabel,
}: {
  frequencies: SymptomFrequency[];
  timing: TimingPattern[];
  sinceLabel: string | null;
}) {
  return (
    <div className="space-y-4 pt-1">
      {frequencies.length > 0 && (
        <div>
          <p className="mb-2 text-[11.5px] font-medium text-text-secondary">Symptoms</p>
          <div className="space-y-1.5">
            {frequencies.map((f) => (
              <p key={f.symptom} className="text-[12.5px]">
                {f.symptom}{" "}
                <span className="tnum text-text-subtle">
                  — {f.cycles} of {f.totalCycles} cycles
                </span>
              </p>
            ))}
          </div>
        </div>
      )}

      {timing.length > 0 && (
        <div>
          <p className="mb-2 text-[11.5px] font-medium text-text-secondary">Timing</p>
          <div className="space-y-1.5">
            {timing.map((t) => (
              <p key={t.label} className="text-[12.5px]">
                {t.label}{" "}
                <span className="tnum text-text-subtle">
                  — usually {t.dayLo === t.dayHi ? `day ${t.dayLo}` : `days ${t.dayLo}–${t.dayHi}`} ·{" "}
                  {t.count}×
                </span>
              </p>
            ))}
          </div>
        </div>
      )}

      <p className="text-[11px] leading-[1.5] text-text-subtle">
        {sinceLabel
          ? `Timing sharpens as you log — symptom dates recorded since ${sinceLabel}.`
          : "Timing sharpens as you keep logging symptoms."}
      </p>
    </div>
  );
}
