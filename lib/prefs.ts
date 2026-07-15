/**
 * Client motion preference. The app honors two independent signals:
 *   1. the OS `prefers-reduced-motion` media query, and
 *   2. a manual toggle (the Profile "Haptics & motion" control) stored in
 *      localStorage under {@link MOTION_STORAGE_KEY}.
 *
 * `prefersReducedMotion()` is the single source both the rAF count-up
 * (AnimatedNumber) and the day-close celebration read, so the manual toggle
 * reaches the raw-JS animation paths that Framer's `MotionConfig` can't.
 */

/** localStorage key for the manual reduce-motion preference. `"on"` = reduce. */
export const MOTION_STORAGE_KEY = "lifeos-reduce-motion";

/**
 * True when motion should be reduced — if EITHER the OS prefers reduced motion
 * OR the manual toggle is on. SSR-safe (false with no window). Blocked storage
 * falls back to the OS media query alone.
 */
export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined") return false;
  try {
    if (localStorage.getItem(MOTION_STORAGE_KEY) === "on") return true;
  } catch {
    /* storage blocked — fall back to the OS media query only */
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Set (or clear) the manual reduce-motion preference. No-ops if storage is blocked. */
export function setReduceMotion(on: boolean): void {
  try {
    if (on) localStorage.setItem(MOTION_STORAGE_KEY, "on");
    else localStorage.removeItem(MOTION_STORAGE_KEY);
  } catch {
    /* storage blocked — ignore */
  }
}
