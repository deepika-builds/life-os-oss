import { cn } from "@/lib/cn";
import type { MonthCell } from "@/lib/cycle-calendar";

// Sunday-start weekday header, one letter each — 9px caps mirrors the
// fitness page's 7-day bar labels (text-[9px] font-semibold).
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/**
 * Presentational 7×6 month grid for the Cycle HISTORY fold-out. Pure render
 * of `monthGrid()`'s 42 cells — no state, no date math here.
 *
 * Token choices (verified against components/cycle/phase-track.tsx +
 * app/globals.css): phase-track deliberately avoids the `-tint` tokens for
 * its segment fill because they invert to dark surfaces in dark mode and it
 * needs equal visual weight in both themes. A calendar cell wash is a
 * different job — a subtle background behind a day number, the same role
 * `bg-good-tint` + `text-good` already play elsewhere (components/log-sheet.tsx,
 * components/today/domain-card.tsx) — so `bg-phase-menstrual-tint` +
 * `text-phase-menstrual` is the right pairing here, not the `/45` segment tint.
 */
export function MonthGrid({ cells }: { cells: MonthCell[] }) {
  return (
    <div>
      <div className="grid grid-cols-7">
        {WEEKDAYS.map((day) => (
          <span
            key={day}
            className="text-center text-[9px] font-semibold uppercase text-text-subtle"
          >
            {day[0]}
          </span>
        ))}
      </div>
      <div className="mt-1.5 grid grid-cols-7 gap-y-1">
        {cells.map((cell) => (
          <div key={cell.date} className="flex items-center justify-center">
            <span
              className={cn(
                "flex h-8 w-8 items-center justify-center rounded-full text-[12px] font-medium tnum",
                !cell.inMonth && "text-text-subtle/40",
                cell.period && "bg-phase-menstrual-tint font-semibold text-phase-menstrual",
                cell.predicted && "border border-dashed border-phase-menstrual/60",
                cell.today && "ring-1 ring-inset ring-text-primary"
              )}
            >
              {Number(cell.date.slice(-2))}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
