// ── OAuth / magic-link callback (PKCE code exchange) ───────────────────────
//
// Supabase redirects here after a Google OAuth grant or a magic-link click,
// with a `?code=` query param. We exchange that code for a session (which sets
// the auth cookies via the SSR client's cookie adapter), ensure the user has a
// `profiles` row, then redirect into the app.
//
// `next` lets us preserve a post-login destination; we default to "/".

import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabase } from "@/lib/supabase/server";
import { ensureProfile } from "@/lib/supabase/profile";

export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const next = searchParams.get("next") ?? "/";

  // Guard against open-redirect: only allow same-origin relative paths.
  const safeNext = next.startsWith("/") && !next.startsWith("//") ? next : "/";

  if (!code) {
    return NextResponse.redirect(`${origin}/login?error=missing_code`);
  }

  const supabase = await createServerSupabase();
  const { error } = await supabase.auth.exchangeCodeForSession(code);

  if (error) {
    return NextResponse.redirect(`${origin}/login?error=auth_failed`);
  }

  // First-sign-in bootstrap: make sure a profiles row exists for this user.
  // RLS allows the user to insert/select their own row (auth.uid() = id).
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (user) {
    await ensureProfile(supabase, user);
  }

  return NextResponse.redirect(`${origin}${safeNext}`);
}
