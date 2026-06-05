// ── Supabase server client (App Router, @supabase/ssr) ─────────────────────
//
// Creates a request-scoped Supabase client that reads and writes the auth
// session via Next's `cookies()` store. Use this in Server Components, Route
// Handlers, and Server Actions. It honours Row Level Security: queries run as
// the signed-in user (RLS owner-only policies apply), unlike the service-role
// client which bypasses RLS.
//
// Hosted (multi-tenant) mode only — this requires the public Supabase env to be
// set. Self-host (Notion / no Supabase env) never calls this.

import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

/**
 * Build a Supabase client bound to the current request's cookies.
 *
 * Note: in some contexts (e.g. rendering a Server Component) Next disallows
 * writing cookies. We swallow the write error there — the session is refreshed
 * from middleware (see `lib/supabase/middleware.ts`), so a failed write in a
 * read-only render is harmless.
 */
export async function createServerSupabase() {
  const cookieStore = await cookies();

  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            for (const { name, value, options } of cookiesToSet) {
              cookieStore.set(name, value, options);
            }
          } catch {
            // `cookies().set` throws when called from a Server Component render.
            // Safe to ignore: middleware refreshes the session cookie instead.
          }
        },
      },
    }
  );
}
