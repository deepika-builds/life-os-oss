// ── Usage metering ───────────────────────────────────────────────────────────
//
// Increments the signed-in user's month-to-date counters in `usage_counters`.
// Called after a metered action succeeds (a voice minute consumed, an LLM call
// made). No-op when billing is disabled. Uses the caller's RLS-scoped client;
// the user_id is stamped from the authenticated session so the RLS INSERT
// policy (auth.uid() = user_id) is satisfied.

import type { SupabaseClient } from "@supabase/supabase-js";
import { currentPeriod } from "./plans";
import { billingEnabled } from "./razorpay";
import type { MeterKind } from "./entitlement";

const COLUMN: Record<MeterKind, "voice_minutes" | "ai_calls"> = {
  voiceMinutes: "voice_minutes",
  aiCalls: "ai_calls",
};

/**
 * Add `amount` to the user's counter for `kind` in the current period.
 * Best-effort: metering must never break a real user action, so failures are
 * logged and swallowed.
 */
export async function incrementUsage(
  supabase: SupabaseClient,
  kind: MeterKind,
  amount = 1
): Promise<void> {
  if (!billingEnabled()) return;
  try {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return;

    const period = currentPeriod();
    const col = COLUMN[kind];

    // Read-modify-write on the (user_id, period) row. The UNIQUE(user_id,period)
    // constraint + upsert keeps it to a single row per month.
    const { data: existing } = await supabase
      .from("usage_counters")
      .select("voice_minutes, ai_calls")
      .eq("period", period)
      .maybeSingle();

    const next = {
      user_id: user.id,
      period,
      voice_minutes:
        (Number(existing?.voice_minutes) || 0) +
        (kind === "voiceMinutes" ? amount : 0),
      ai_calls:
        (Number(existing?.ai_calls) || 0) + (kind === "aiCalls" ? amount : 0),
    };
    // Re-stamp the column we're touching explicitly (handles the no-existing-row
    // case cleanly).
    void col;

    await supabase
      .from("usage_counters")
      .upsert(next, { onConflict: "user_id,period" });
  } catch (err) {
    console.error("incrementUsage failed (non-fatal):", err);
  }
}
