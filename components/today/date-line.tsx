"use client";

import { useRef } from "react";
import { haptic } from "@/lib/motion";
import { localDateString } from "@/lib/date";
import type { CyclePhase } from "@/lib/cycle";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/** Phase → CSS var token (drives both the dot and the word tint). */
const PHASE_VAR: Record<CyclePhase, string> = {
  Menstrual: "--phase-menstrual",
  Follicular: "--phase-follicular",
  Ovulation: "--phase-ovulation",
  Luteal: "--phase-luteal",
};

function phaseColor(phaseWord: string | null): string | undefined {
  if (!phaseWord) return undefined;
  const lead = phaseWord.split(" ")[0] as CyclePhase;
  const token = PHASE_VAR[lead];
  return token ? `rgb(var(${token}))` : undefined;
}

interface DateLineProps {
  /** yyyy-mm-dd */
  date: string;
  phaseWord: string | null;
  onDateChange: (date: string) => void;
}

/**
 * Caps date line + a phase-tinted dot. Tapping opens the native date picker;
 * the picker is capped at today — no future days.
 */
export function DateLine({ date, phaseWord, onDateChange }: DateLineProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const d = new Date(`${date}T12:00:00`);
  const label = `${DAYS[d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()}`;
  const today = localDateString();
  const color = phaseColor(phaseWord);

  const openPicker = () => {
    haptic();
    const el = inputRef.current;
    if (!el) return;
    // showPicker() is the reliable path; fall back to focus+click for old WebKit.
    if (typeof el.showPicker === "function") {
      try {
        el.showPicker();
        return;
      } catch {
        /* not user-activated — fall through */
      }
    }
    el.focus();
    el.click();
  };

  return (
    <button
      type="button"
      onClick={openPicker}
      className="relative flex items-center gap-2 caps-label !text-[11px]"
      aria-label={`Change date — currently ${label}`}
    >
      <span>{label}</span>
      {phaseWord && (
        <span className="flex items-center gap-1.5">
          <span aria-hidden>·</span>
          <span
            className="h-1.5 w-1.5 rounded-full"
            style={{ backgroundColor: color ?? "rgb(var(--text-3))" }}
          />
          <span style={{ color }}>{phaseWord}</span>
        </span>
      )}
      <input
        ref={inputRef}
        type="date"
        value={date}
        max={today}
        onChange={(e) => e.target.value && onDateChange(e.target.value)}
        // Invisible but present in-flow at the tap origin so showPicker() anchors correctly.
        className="absolute left-0 top-0 h-full w-px opacity-0"
        tabIndex={-1}
        aria-hidden
      />
    </button>
  );
}
