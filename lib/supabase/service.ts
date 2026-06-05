// ── Service-role Supabase client ─────────────────────────────────────────────
//
// Bypasses RLS — use ONLY in trusted server contexts where there is no user
// session (e.g. the Razorpay webhook, the migration script). NEVER expose this
// to the browser or use it to serve user-facing reads (it would leak across
// tenants). For user requests, use createServerSupabase() (RLS-scoped) instead.

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

let cached: SupabaseClient | null = null;

export function createServiceSupabase(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error(
      "createServiceSupabase: NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY not set"
    );
  }
  if (!cached) {
    cached = createClient(url, key, { auth: { persistSession: false } });
  }
  return cached;
}
