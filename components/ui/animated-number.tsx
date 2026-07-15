"use client";

import { useEffect, useRef, useState } from "react";
import { COUNT_DURATION_MS } from "@/lib/motion";
import { prefersReducedMotion } from "@/lib/prefs";
import { formatCount } from "@/lib/format";

/**
 * Counts up once per mounted value change ("data feels earned" — spec §3.3).
 * Renders the final value immediately if reduced motion is preferred.
 */
export function AnimatedNumber({ value, className }: { value: number; className?: string }) {
  const [display, setDisplay] = useState(0);
  const raf = useRef<number | null>(null);
  // Track the most recent displayed value via ref so the effect dep array
  // only lists `value` (avoid stale-closure lint warning without suppression).
  const displayRef = useRef(0);

  useEffect(() => {
    // Honors both the OS media query and the manual Profile toggle.
    const reducedMotion = prefersReducedMotion();
    const from = displayRef.current;
    if (from === value) return;
    const t0 = performance.now();
    // For reduced motion, set p=1 immediately in the first frame so the value
    // snaps without animating — avoids calling setState synchronously in effect.
    const tick = (t: number) => {
      const p = reducedMotion ? 1 : Math.min((t - t0) / COUNT_DURATION_MS, 1);
      const eased = 1 - Math.pow(1 - p, 4);
      const next = from + (value - from) * eased;
      displayRef.current = next;
      setDisplay(next);
      if (p < 1) raf.current = requestAnimationFrame(tick);
      else raf.current = null;
    };
    raf.current = requestAnimationFrame(tick);
    return () => {
      if (raf.current) cancelAnimationFrame(raf.current);
    };
  }, [value]);

  return <span className={`tnum ${className ?? ""}`}>{formatCount(display)}</span>;
}
