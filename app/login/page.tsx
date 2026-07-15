"use client";

// ── Login page ─────────────────────────────────────────────────────────────
//
// Two sign-in paths against Supabase Auth:
//   • Email magic link  → supabase.auth.signInWithOtp
//   • Google OAuth      → supabase.auth.signInWithOAuth({ provider: "google" })
//
// Both redirect back to /auth/callback, which exchanges the code for a session
// and bootstraps the user's profiles row. Styling matches the app's Tailwind
// design tokens (bg / surface / text.* / font-display).

import { useState, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { createBrowserSupabase } from "@/lib/supabase/client";

const ERROR_MESSAGES: Record<string, string> = {
  missing_code: "Sign-in link was incomplete. Please try again.",
  auth_failed: "We couldn't sign you in. The link may have expired.",
};

function LoginForm() {
  const searchParams = useSearchParams();
  const initialError = searchParams.get("error");

  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState<string | null>(
    initialError ? ERROR_MESSAGES[initialError] ?? "Something went wrong." : null
  );

  const redirectTo =
    typeof window !== "undefined"
      ? `${window.location.origin}/auth/callback`
      : undefined;

  async function handleMagicLink(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim()) return;
    setStatus("sending");
    setError(null);

    const supabase = createBrowserSupabase();
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: { emailRedirectTo: redirectTo },
    });

    if (error) {
      setError(error.message);
      setStatus("idle");
      return;
    }
    setStatus("sent");
  }

  async function handleGoogle() {
    setError(null);
    const supabase = createBrowserSupabase();
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo },
    });
    // On success the browser is redirected to Google; only errors return here.
    if (error) setError(error.message);
  }

  return (
    <main className="min-h-screen flex flex-col items-center justify-center px-6 bg-bg">
      <div className="w-full max-w-sm">
        {/* Brand */}
        <div className="text-center mb-10">
          <h1 className="font-display text-4xl font-bold tracking-tight">
            Life OS
          </h1>
          <p className="text-text-subtle text-sm mt-2">
            Sign in to your health dashboard
          </p>
        </div>

        {status === "sent" ? (
          <div className="bg-surface rounded-2xl p-6 text-center">
            <p className="text-sm font-semibold">Check your inbox</p>
            <p className="text-text-subtle text-sm mt-2">
              We sent a sign-in link to{" "}
              <span className="text-text-secondary font-medium">{email}</span>.
            </p>
            <button
              onClick={() => {
                setStatus("idle");
                setError(null);
              }}
              className="text-text-subtle text-xs mt-4 underline"
            >
              Use a different email
            </button>
          </div>
        ) : (
          <>
            {/* Google OAuth */}
            <button
              onClick={handleGoogle}
              className="w-full flex items-center justify-center gap-3 bg-surface text-text-primary rounded-2xl py-3.5 text-sm font-medium transition-all duration-150 active:scale-[0.98] hover:bg-border"
            >
              <svg className="w-5 h-5" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.27-4.74 3.27-8.1Z"
                />
                <path
                  fill="#34A853"
                  d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.99.66-2.26 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23Z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.84 14.1a6.6 6.6 0 0 1 0-4.2V7.06H2.18a11 11 0 0 0 0 9.88l3.66-2.84Z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 1.46 14.97.5 12 .5A11 11 0 0 0 2.18 7.06l3.66 2.84C6.71 7.3 9.14 4.75 12 4.75Z"
                />
              </svg>
              Continue with Google
            </button>

            {/* Divider */}
            <div className="flex items-center gap-3 my-5">
              <div className="h-px flex-1 bg-border" />
              <span className="text-text-subtle text-xs uppercase tracking-widest">
                or
              </span>
              <div className="h-px flex-1 bg-border" />
            </div>

            {/* Magic link */}
            <form onSubmit={handleMagicLink} className="space-y-3">
              <input
                type="email"
                inputMode="email"
                autoComplete="email"
                required
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full bg-surface rounded-2xl px-4 py-3.5 text-sm placeholder:text-text-subtle focus:outline-none focus:ring-2 focus:ring-text-primary/10"
              />
              <button
                type="submit"
                disabled={status === "sending" || !email.trim()}
                className="w-full bg-accent text-accent-ink rounded-2xl py-3.5 text-sm font-medium transition-all duration-150 active:scale-[0.98] disabled:bg-surface disabled:text-text-subtle disabled:cursor-not-allowed"
              >
                {status === "sending" ? "Sending…" : "Send magic link"}
              </button>
            </form>
          </>
        )}

        {error && (
          <p className="text-status-red text-xs text-center mt-4">{error}</p>
        )}

        <p className="text-text-subtle text-[11px] text-center mt-8 leading-relaxed">
          By signing in you agree to keep your health data private to your
          account.
        </p>
      </div>
    </main>
  );
}

export default function LoginPage() {
  // useSearchParams() requires a Suspense boundary in the App Router.
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  );
}
