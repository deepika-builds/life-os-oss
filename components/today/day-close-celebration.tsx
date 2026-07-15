"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { haptic } from "@/lib/motion";
import { prefersReducedMotion } from "@/lib/prefs";

/**
 * The once-per-day day-close moment (design spec §6.1). The four ticks draw in
 * sequence inside the DomainCards (driven by their `celebrate` prop); this
 * component adds the one restrained full-grid shimmer + a haptic pulse, then
 * gets out of the way. Reduced motion → no shimmer, no sweep (the ticks still
 * snap in instantly via the cards' own reduced-motion handling).
 *
 * Rendered as an absolute overlay over the 2×2 grid (parent must be relative).
 */
export function DayCloseCelebration({ active }: { active: boolean }) {
  // Honors both the OS media query and the manual Profile toggle.
  const reduce = prefersReducedMotion();
  const [show, setShow] = useState(false);

  useEffect(() => {
    if (!active) return;
    haptic(reduce ? 10 : 24);
    if (reduce) return; // no visual sweep for reduced motion
    // Fire the one-shot shimmer when `active` flips true (an external event).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setShow(true);
    const t = setTimeout(() => setShow(false), 1100);
    return () => clearTimeout(t);
  }, [active, reduce]);

  return (
    <AnimatePresence>
      {show && (
        <motion.div
          aria-hidden
          className="pointer-events-none absolute inset-0 z-10 overflow-hidden rounded-[24px]"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.3 }}
        >
          <motion.div
            className="absolute inset-y-0 -left-1/3 w-1/3 -skew-x-12"
            style={{
              background:
                "linear-gradient(90deg, transparent, rgb(var(--good) / 0.14), transparent)",
            }}
            initial={{ x: 0 }}
            animate={{ x: "420%" }}
            transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
          />
        </motion.div>
      )}
    </AnimatePresence>
  );
}
