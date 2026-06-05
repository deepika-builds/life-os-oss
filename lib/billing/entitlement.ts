// ── Entitlement & quota ──────────────────────────────────────────────────────
//
// Reads the signed-in user's plan from the `subscriptions` table and their
// month-to-date usage from `usage_counters`, and decides whether a metered
// action is allowed. All reads use the caller's RLS-scoped Supabase client, so
// a user only ever sees their own billing state.

import type { SupabaseClient } from "@supabase/supabase-js";
import { planFor, currentPeriod, type Plan, type Quota } from "./plans";
import { billingEnabled } from "./razorpay";

export interface Entitlement {
  plan: Plan;
  status: string; // "active" | "free" | "cancelled" | …
  currentPeriodEnd: string | null;
}

const num = (v: unknown): number =>
  typeof v === "number" ? v : v == null ? 0 : Number(v) || 0;

/**
 * The user's current entitlement. When billing is disabled (no Razorpay env),
 * everyone is effectively "pro" with no metering — the self-host / OSS default
 * is full features, no paywall.
 */
export async function getEntitlement(
  supabase: SupabaseClient
): Promise<Entitlement> {
  if (!billingEnabled()) {
    return { plan: planFor("pro"), status: "unmetered", currentPeriodEnd: null };
  }
  const { data } = await supabase
    .from("subscriptions")
    .select("plan, status, current_period_end")
    .maybeSingle();

  const active = data?.status === "active";
  return {
    plan: planFor(active ? data?.plan : "free"),
    status: data?.status ?? "free",
    currentPeriodEnd: data?.current_period_end ?? null,
  };
}

export interface UsageState {
  voiceMinutes: number;
  aiCalls: number;
}

export async function getUsage(supabase: SupabaseClient): Promise<UsageState> {
  const { data } = await supabase
    .from("usage_counters")
    .select("voice_minutes, ai_calls")
    .eq("period", currentPeriod())
    .maybeSingle();
  return {
    voiceMinutes: num(data?.voice_minutes),
    aiCalls: num(data?.ai_calls),
  };
}

export type MeterKind = "voiceMinutes" | "aiCalls";

export interface QuotaCheck {
  allowed: boolean;
  used: number;
  limit: number;
  remaining: number;
}

/** Is the user under their quota for `kind`? Unmetered when billing disabled. */
export async function checkQuota(
  supabase: SupabaseClient,
  kind: MeterKind
): Promise<QuotaCheck> {
  if (!billingEnabled()) {
    return { allowed: true, used: 0, limit: Infinity, remaining: Infinity };
  }
  const [ent, usage] = await Promise.all([
    getEntitlement(supabase),
    getUsage(supabase),
  ]);
  const limit = (ent.plan.quota as Quota)[kind];
  const used = usage[kind];
  return {
    allowed: used < limit,
    used,
    limit,
    remaining: Math.max(0, limit - used),
  };
}
