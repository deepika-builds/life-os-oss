// ── Supabase browser client (@supabase/ssr) ────────────────────────────────
//
// Creates a browser-side Supabase client for Client Components. It reads and
// writes the auth session from cookies (the same cookies the server client and
// middleware use), so the session stays in sync across the server/client seam.
//
// Used by the login page (magic-link + Google OAuth). Only meaningful in hosted
// mode where the public Supabase env is configured.

import { createBrowserClient } from "@supabase/ssr";

export function createBrowserSupabase() {
  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  );
}
