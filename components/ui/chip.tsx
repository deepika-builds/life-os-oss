"use client";

import { motion, HTMLMotionProps } from "framer-motion";
import { cn } from "@/lib/cn";
import { pressTo, haptic } from "@/lib/motion";

interface ChipProps extends HTMLMotionProps<"button"> {
  selected?: boolean;
}

export function Chip({ selected, className, children, ...props }: ChipProps) {
  return (
    <motion.button
      {...pressTo(0.95)}
      onTapStart={() => haptic()}
      className={cn(
        "rounded-full border px-3.5 py-2 text-[12.5px] font-medium transition-colors",
        selected
          ? "bg-accent text-accent-ink border-accent"
          : "bg-bg text-text-primary border-border",
        className
      )}
      type="button"
      aria-pressed={selected}
      {...props}
    >
      {children}
    </motion.button>
  );
}
