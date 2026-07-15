/** One spring, everywhere — design spec §3.3. */
export const SPRING = { type: "spring", stiffness: 260, damping: 28 } as const;

/** Softer spring for celebratory moments (day close). */
export const SPRING_SOFT = { type: "spring", stiffness: 160, damping: 22 } as const;

/** CSS twin of the house spring for non-Framer transitions. consumers using CSS transitions must pair with `motion-reduce:` variants since MotionConfig can't reach raw CSS. */
export const EASE_CSS = "cubic-bezier(.22,1.2,.36,1)";

/** 40ms chosen from the spec's 40–60ms range — tightest that still reads as sequential. */
export const STAGGER_S = 0.04;
export const COUNT_DURATION_MS = 1300;

export const staggerDelay = (index: number) => index * STAGGER_S;

/** Enter rule: rise 12px + settle, staggered. Spread into a motion.div. */
export const riseIn = (index = 0) => ({
  initial: { opacity: 0, y: 12 },
  animate: { opacity: 1, y: 0 },
  transition: { ...SPRING, delay: staggerDelay(index) },
});

/**
 * Touch rule: compress + settle with the house spring, scoped to the gesture
 * target so an enter-stagger delay (riseIn) never lags tap feedback.
 * Default 0.97 for content surfaces; small circular controls may pass 0.94–0.95.
 */
export const pressTo = (scale = 0.97) => ({
  whileTap: { scale, transition: SPRING },
});

export const press = { whileTap: { scale: 0.97, transition: SPRING } } as const;

/** localStorage key for the haptics preference (Profile "Haptics & motion" toggle writes this). */
export const HAPTICS_STORAGE_KEY = "lifeos-haptics";
/** Sentinel value meaning the user disabled haptics. Any other value (or blocked storage) = on. */
export const HAPTICS_OFF = "off";

/** Haptic tap — default ON; only an explicit "off" preference disables it. No-ops where unsupported. */
export function haptic(durationMs = 10) {
  if (typeof navigator === "undefined" || !("vibrate" in navigator)) return;
  let enabled = true;
  try {
    enabled = localStorage.getItem(HAPTICS_STORAGE_KEY) !== HAPTICS_OFF;
  } catch {
    /* storage blocked — stay default-on */
  }
  if (enabled) navigator.vibrate(durationMs);
}
