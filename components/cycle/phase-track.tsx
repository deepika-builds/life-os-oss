import type { CyclePhase } from "@/lib/cycle";
import { cn } from "@/lib/cn";

interface PhaseSegment {
  name: CyclePhase;
  startDay: number;
  endDay: number;
}

/**
 * The four cycle phases as a LINEAR track (design spec §5 / remaining-screens
 * Cycle panel) — NOT a wheel. Each segment is sized by its day-span and tinted
 * in its phase color; a white day-marker dot sits above the track at the
 * current cycle day. Tints use the full phase color at a fixed alpha (rather
 * than the `-tint` tokens, which invert to dark surfaces in dark mode) so the
 * track reads with equal weight in both themes.
 */

const SEG_TINT: Record<CyclePhase, string> = {
  Menstrual: "bg-phase-menstrual/45",
  Follicular: "bg-phase-follicular/45",
  Ovulation: "bg-phase-ovulation/55",
  Luteal: "bg-phase-luteal/45",
};

const SEG_ACTIVE: Record<CyclePhase, string> = {
  Menstrual: "bg-phase-menstrual",
  Follicular: "bg-phase-follicular",
  Ovulation: "bg-phase-ovulation",
  Luteal: "bg-phase-luteal",
};

const DOT_BORDER: Record<CyclePhase, string> = {
  Menstrual: "border-phase-menstrual",
  Follicular: "border-phase-follicular",
  Ovulation: "border-phase-ovulation",
  Luteal: "border-phase-luteal",
};

const SHORT: Record<CyclePhase, string> = {
  Menstrual: "Period",
  Follicular: "Follicular",
  Ovulation: "Ovul.",
  Luteal: "Luteal",
};

export function PhaseTrack({
  phases,
  currentPhase,
  cycleDay,
  cycleLength,
}: {
  phases: PhaseSegment[];
  currentPhase: CyclePhase;
  cycleDay: number;
  cycleLength: number;
}) {
  // Total span used for both segment widths and the marker offset. Fall back to
  // cycleLength if the phase table is somehow empty.
  const span = phases.length ? phases[phases.length - 1].endDay : cycleLength || 1;

  // Clamp the marker into the track so an overdue day (cycleDay > span) still
  // pins to the far end instead of overflowing.
  const markerPct = Math.min(100, Math.max(0, ((cycleDay - 0.5) / span) * 100));

  return (
    <div className="mt-[18px]">
      <div className="flex h-2 gap-0.5 overflow-hidden rounded-full">
        {phases.map((p) => {
          const days = p.endDay - p.startDay + 1;
          const active = p.name === currentPhase;
          return (
            <div
              key={p.name}
              className={cn("h-full", active ? SEG_ACTIVE[p.name] : SEG_TINT[p.name])}
              style={{ flexGrow: Math.max(days, 0.5) }}
            />
          );
        })}
      </div>

      {/* Marker sits on a zero-height row so it floats over the track above. */}
      <div className="relative h-0">
        <span
          className={cn(
            "absolute -top-[13px] h-4 w-4 -translate-x-1/2 rounded-full border-[3px] bg-bg shadow-[0_1px_4px_rgba(0,0,0,0.2)]",
            DOT_BORDER[currentPhase]
          )}
          style={{ left: `${markerPct}%` }}
          aria-hidden
        />
      </div>

      <div className="mt-[10px] flex justify-between text-[9.5px] font-semibold uppercase tracking-[0.06em] text-text-subtle">
        {phases.map((p) => (
          <span key={p.name} className={cn(p.name === currentPhase && "text-text-primary")}>
            {SHORT[p.name]}
          </span>
        ))}
      </div>
    </div>
  );
}
