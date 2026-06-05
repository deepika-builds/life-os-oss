// ── Profile bootstrap ──────────────────────────────────────────────────────
//
// Ensures a `profiles` row exists for a freshly-authenticated user. Called from
// the auth callback on first sign-in (and idempotently on every sign-in).
//
// The insert runs through a user-scoped server client, so RLS applies: the
// owner-only INSERT/SELECT policies (auth.uid() = id) permit a user to create
// exactly their own profile row and nothing else. `profiles.id` IS the
// `auth.users.id` (no separate user_id column — see lib/db/schema.ts).
//
// We use upsert with `ignoreDuplicates` so a second sign-in is a no-op and we
// never clobber a display name / preferences the user has already set.

import type { SupabaseClient, User } from "@supabase/supabase-js";

export async function ensureProfile(
  supabase: SupabaseClient,
  user: User
): Promise<void> {
  // Seed a sensible display name from OAuth metadata when available; the user
  // can change it later. Email is the fallback for magic-link sign-ins.
  const displayName =
    (user.user_metadata?.full_name as string | undefined) ??
    (user.user_metadata?.name as string | undefined) ??
    user.email ??
    null;

  const { error } = await supabase
    .from("profiles")
    .upsert(
      { id: user.id, display_name: displayName },
      { onConflict: "id", ignoreDuplicates: true }
    );

  if (error) {
    // Non-fatal: don't block the login redirect on a profile write. The row can
    // be created lazily on next sign-in. Log for observability.
    console.error("ensureProfile: failed to upsert profile", error.message);
  }
}
