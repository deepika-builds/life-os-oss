// ── Sign out ───────────────────────────────────────────────────────────────
//
// POST clears the current session. Two deployment modes:
//
//   • Hosted (Supabase configured): clear the Supabase session server-side so
//     the auth cookies are invalidated. This runs in a Route Handler, where
//     Next allows cookie mutation, so `signOut()` can drop the session cookies
//     via the SSR client's cookie adapter.
//   • Self-host (no Supabase env): there is no session — auth is the API_SECRET
//     bearer, which the browser client can't clear anyway — so this is a no-op.
//
// Either way we return `{ ok: true }`; the client then navigates to /login. The
// Supabase import is dynamic + guarded so the self-host path never pulls in
// @supabase/ssr or next/headers and never crashes when Supabase is unconfigured.

import { NextResponse } from "next/server";
import { activeBackend } from "@/lib/storage";

export async function POST() {
  try {
    if (activeBackend() === "supabase" || process.env.NEXT_PUBLIC_SUPABASE_URL) {
      const { createServerSupabase } = await import("@/lib/supabase/server");
      const supabase = await createServerSupabase();
      await supabase.auth.signOut();
    }
  } catch (error) {
    // Never block the client-side redirect on a server sign-out hiccup: the
    // client navigates to /login regardless. Log for diagnostics only.
    console.error("Sign-out error:", error);
  }
  return NextResponse.json({ ok: true });
}
