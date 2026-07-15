"use client";

import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { useRouter } from "next/navigation";
import { pressTo, haptic } from "@/lib/motion";
import { initials } from "@/lib/format";

/** Neutral fallback when the profile has no name yet. */
function PersonGlyph() {
  return (
    <svg
      width={18}
      height={18}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <circle cx="12" cy="8" r="3.5" />
      <path d="M5.5 20a6.5 6.5 0 0 1 13 0" />
    </svg>
  );
}

/**
 * Round avatar button, top-right in Today's header → Profile. Shows initials
 * from the profile name (bg-accent) or a neutral glyph when no name is set.
 * Rendered outside Today's riseIn stagger so it's always present. Self-fetches
 * the name (cheap, cached) unless the parent passes one.
 */
export function ProfileAvatar({ name: nameProp }: { name?: string }) {
  const router = useRouter();
  // Only used for the self-fetch path; when the parent passes `name` we use it
  // directly, so no synchronous setState is needed in the effect.
  const [fetchedName, setFetchedName] = useState<string | undefined>();

  useEffect(() => {
    if (nameProp !== undefined) return;
    let cancelled = false;
    fetch("/api/health-profile")
      .then((r) => (r.ok ? r.json() : null))
      .then((p) => {
        if (!cancelled && p && typeof p.name === "string") setFetchedName(p.name);
      })
      .catch(() => {
        /* no name → neutral glyph */
      });
    return () => {
      cancelled = true;
    };
  }, [nameProp]);

  const chars = initials(nameProp ?? fetchedName);

  return (
    <motion.button
      {...pressTo(0.94)}
      type="button"
      aria-label="Profile"
      onClick={() => {
        haptic();
        router.push("/profile");
      }}
      className="flex h-10 w-10 flex-none items-center justify-center rounded-full bg-accent text-[13px] font-semibold tracking-[0.02em] text-accent-ink"
    >
      {chars ?? <PersonGlyph />}
    </motion.button>
  );
}
