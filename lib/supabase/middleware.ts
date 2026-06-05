// ── Supabase session refresh for Next middleware (@supabase/ssr) ───────────
//
// `updateSession` runs inside the root `middleware.ts`. It creates a Supabase
// client bound to the incoming request's cookies, calls `getUser()` to refresh
// the access/refresh token if needed, and propagates any updated auth cookies
// onto BOTH the request (so downstream handlers in this same pass see the fresh
// session) and the response (so the browser persists it).
//
// IMPORTANT: per the @supabase/ssr docs you must call `getUser()` here (not just
// `getSession()`) so the token is actually validated/refreshed, and you must
// return the exact `supabaseResponse` object — copying cookies onto a different
// response can desync the session and cause silent logouts.
//
// This helper is only invoked when the public Supabase env is configured
// (hosted mode). Self-host deployments (no Supabase env) never reach here.

import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

export interface UpdateSessionResult {
  /** The response carrying refreshed auth cookies; return this from middleware. */
  response: NextResponse;
  /** The authenticated user, or null when there is no valid session. */
  user: Awaited<
    ReturnType<ReturnType<typeof createServerClient>["auth"]["getUser"]>
  >["data"]["user"];
}

export async function updateSession(
  request: NextRequest
): Promise<UpdateSessionResult> {
  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          // Write refreshed cookies onto the request (for this pass) ...
          for (const { name, value } of cookiesToSet) {
            request.cookies.set(name, value);
          }
          // ... and rebuild the response so it carries them to the browser.
          supabaseResponse = NextResponse.next({ request });
          for (const { name, value, options } of cookiesToSet) {
            supabaseResponse.cookies.set(name, value, options);
          }
        },
      },
    }
  );

  // Refresh + validate the session. Do not run other logic between client
  // creation and this call (per @supabase/ssr guidance).
  const {
    data: { user },
  } = await supabase.auth.getUser();

  return { response: supabaseResponse, user };
}
