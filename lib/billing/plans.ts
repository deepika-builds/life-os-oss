// ── Plans & quotas ───────────────────────────────────────────────────────────
//
// Single source of truth for what each plan includes. Quotas are enforced per
// calendar month (the usage_counters.period column, "YYYY-MM"). Re-verify the
// pricing against live provider costs before any paid launch — LLM voice prices
// move fast. See the frozen pricing notes.

export type PlanId = "free" | "pro";

export interface Quota {
  /** Realtime voice minutes per month. */
  voiceMinutes: number;
  /** LLM analyse/transcribe/suggest calls per month. */
  aiCalls: number;
}

export interface Plan {
  id: PlanId;
  name: string;
  /** Monthly price in paise (₹999 = 99900). 0 for free. */
  pricePaise: number;
  quota: Quota;
}

export const PLANS: Record<PlanId, Plan> = {
  free: {
    id: "free",
    name: "Free",
    pricePaise: 0,
    quota: { voiceMinutes: 10, aiCalls: 50 },
  },
  pro: {
    id: "pro",
    name: "Pro",
    pricePaise: 99900, // ₹999/mo
    quota: { voiceMinutes: 60, aiCalls: 400 },
  },
};

export function planFor(planId: string | null | undefined): Plan {
  return PLANS[(planId as PlanId) || "free"] ?? PLANS.free;
}

/** Current usage period key, e.g. "2026-06", in the configured timezone. */
export function currentPeriod(tz = process.env.USER_TZ || "Asia/Kolkata"): string {
  // en-CA gives YYYY-MM-DD; take the YYYY-MM prefix in the user's timezone.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
  })
    .format(new Date())
    .slice(0, 7);
}
