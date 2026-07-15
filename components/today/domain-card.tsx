"use client";

import { motion } from "framer-motion";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { IconCheck } from "@/components/icons";
import { pressTo, haptic } from "@/lib/motion";
import { cn } from "@/lib/cn";

interface DomainCardProps {
  label: string;
  /** Numeric value → animated count-up. Omit for string-valued cards (Mind/Skin). */
  value?: number;
  /** String value (e.g. "AM", "Great", "—") for non-numeric cards. */
  text?: string;
  /** Small trailing unit rendered inside the Bricolage value — a suffix like
   *  "k" (6.2k) or a word like " left" (1,510 left). Leading space matters. */
  unit?: string;
  /** Support line under the value. */
  support: string;
  tick: boolean;
  onTap: () => void;
  /** Muted the value (e.g. Mind with nothing logged renders a soft dot). */
  muted?: boolean;
  /** Delay index for the day-close tick-draw sequence. */
  tickIndex?: number;
  /** When true, the tick animates in (day-close celebration). */
  celebrate?: boolean;
}

/**
 * One of the four Today domain cards. Outline card, caps label, Bricolage value
 * (numeric → AnimatedNumber), support line, and a soft green-tint tick disc
 * top-right when the domain has closed. Tappable (pressTo + haptic).
 */
export function DomainCard({
  label,
  value,
  text,
  unit,
  support,
  tick,
  onTap,
  muted,
  tickIndex = 0,
  celebrate,
}: DomainCardProps) {
  return (
    <motion.button
      type="button"
      {...pressTo(0.98)}
      onTapStart={() => haptic()}
      onClick={onTap}
      className="relative min-h-[96px] rounded-[22px] border border-border bg-bg p-4 text-left"
    >
      {tick && (
        <motion.span
          initial={celebrate ? { scale: 0, opacity: 0 } : false}
          animate={{ scale: 1, opacity: 1 }}
          transition={
            celebrate
              ? { type: "spring", stiffness: 260, damping: 20, delay: tickIndex * 0.12 }
              : undefined
          }
          className="absolute right-3.5 top-3.5 flex h-4 w-4 items-center justify-center rounded-full bg-good-tint text-good"
          aria-label="Closed"
        >
          <IconCheck size={9} strokeWidth={3.6} />
        </motion.span>
      )}

      <div className="caps-label !text-[10px]">{label}</div>

      <div
        className={cn(
          "mt-2.5 font-display text-[24px] font-bold leading-none tracking-[-0.01em] tnum",
          muted && "text-text-subtle/60"
        )}
      >
        {value !== undefined ? (
          <AnimatedNumber value={value} />
        ) : (
          text
        )}
        {unit && (
          <span className="font-sans text-[13px] font-semibold tracking-normal text-text-subtle">
            {unit}
          </span>
        )}
      </div>

      <div className="mt-1.5 text-[11.5px] text-text-subtle">{support}</div>
    </motion.button>
  );
}
