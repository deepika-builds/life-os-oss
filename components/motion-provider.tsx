"use client";

import { MotionConfig } from "framer-motion";

/** App-wide prefers-reduced-motion support (spec §3.3). Must wrap ToastProvider too. */
export function MotionProvider({ children }: { children: React.ReactNode }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
}
