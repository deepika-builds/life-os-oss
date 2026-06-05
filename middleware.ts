import { NextRequest, NextResponse } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";
import { checkRateLimit, rateLimitIdentifier } from "@/lib/rate-limit";

function clientIp(request: NextRequest): string | null {
  const xff = request.headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0]!.trim();
  return request.headers.get("x-real-ip");
}

// ── Middleware: who is allowed to hit /api/* and the app's pages ───────────
//
// Two deployment modes, distinguished purely by whether the public Supabase env
// is configured:
//
//   • Self-host (single-tenant, no Supabase env): UNCHANGED legacy behavior.
//     Same-origin browser requests from the PWA pass; external callers (iOS
//     Shortcut, CLI) must present `Authorization: Bearer <API_SECRET>`; if
//     API_SECRET is unset we deny-by-default with 503. PAGE routes are open —
//     never redirected.
//
//   • Hosted (multi-tenant, Supabase env set): the bearer-token path is
//     PRESERVED verbatim for the apple-sync / iOS-Shortcut integration and any
//     non-browser caller (self-host parity, scripts). On top of that, browser
//     requests to protected API routes additionally require a valid Supabase
//     session. We always refresh the Supabase session cookie so it never goes
//     stale mid-session. PAGE routes additionally require a session: a
//     signed-out user hitting any page other than /login or /auth/* is
//     redirected to /login (with the original path in ?next=).
//
// The new Supabase auth requirement is gated behind THREE conditions, all of
// which must hold, so we never lock out existing routes:
//   (1) Supabase is configured (hosted mode), AND
//   (2) the request is a browser request (same-origin / has Referer / modern
//       Sec-Fetch-Site), AND
//   (3) the path is a protected API path (not a public/auth route).
// A request carrying a valid Bearer token bypasses (2)/(3) entirely — exactly
// as before — so the Shortcut keeps working in both modes.

// Public API routes that must stay reachable without a session (health checks,
// the OAuth/magic-link callback exchange, etc.). Extend cautiously.
const PUBLIC_API_PREFIXES = [
  "/api/health",
  "/api/public",
  "/api/billing/webhook", // Razorpay calls this server-to-server; it authenticates via HMAC signature, not a session.
];

function isPublicApiPath(pathname: string): boolean {
  return PUBLIC_API_PREFIXES.some(
    (p) => pathname === p || pathname.startsWith(`${p}/`)
  );
}

// Page routes that must stay reachable WITHOUT a Supabase session (hosted mode
// only). These are the sign-in surface and the OAuth/magic-link exchange — a
// signed-out user has to be able to reach them, otherwise the login redirect
// would loop. (Static assets are already excluded by the matcher below.)
const PUBLIC_PAGE_PREFIXES = ["/login", "/auth", "/pricing"];

function isPublicPagePath(pathname: string): boolean {
  return PUBLIC_PAGE_PREFIXES.some(
    (p) => pathname === p || pathname.startsWith(`${p}/`)
  );
}

// A request "looks like a browser, same-origin" request from our own PWA.
// Mirrors the legacy same-origin checks below so the two stay consistent.
function isSameOriginBrowserRequest(request: NextRequest): boolean {
  const host = request.headers.get("host");
  const origin = request.headers.get("origin");
  if (origin && host) {
    try {
      if (new URL(origin).host === host) return true;
    } catch {}
  }
  const referer = request.headers.get("referer");
  if (referer && host) {
    try {
      if (new URL(referer).host === host) return true;
    } catch {}
  }
  if (request.headers.get("sec-fetch-site") === "same-origin") return true;
  return false;
}

const SUPABASE_CONFIGURED =
  !!process.env.NEXT_PUBLIC_SUPABASE_URL &&
  !!process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Only guard the API surface. Page routes (including /login and /auth/*) are
  // handled by the app itself. In hosted mode we still want the session cookie
  // to stay fresh for page navigations, so refresh it for non-API paths too.
  const isApi = pathname.startsWith("/api/");

  if (!isApi) {
    // ── Page / navigation requests ──────────────────────────────────────────
    //
    // Self-host (no Supabase env): UNCHANGED — pages are open, the app handles
    // anything it needs. No redirect, ever. (The 15 self-host middleware tests
    // exercise this path for "/" and "/dashboard".)
    if (!SUPABASE_CONFIGURED) {
      return NextResponse.next();
    }

    // Hosted mode: always refresh the session cookie on every navigation so
    // server components see a valid user. `updateSession` also returns the
    // authenticated user, which we use for the page-auth gate below.
    const { response, user } = await updateSession(request);

    // Public pages (the sign-in surface + the OAuth/magic-link callback) must
    // stay reachable when signed out, or the redirect below would loop. Static
    // assets are already excluded by the matcher, so they never reach here.
    if (isPublicPagePath(pathname)) {
      return response;
    }

    // Any other page with NO authenticated session: bounce to /login. Preserve
    // the originally-requested path in `?next=` so /auth/callback can return the
    // user there after sign-in. We redirect off `request.nextUrl` (clone) and
    // carry over the refreshed cookies from `response` so the session that was
    // just refreshed isn't dropped on the redirect.
    if (!user) {
      const loginUrl = request.nextUrl.clone();
      loginUrl.pathname = "/login";
      loginUrl.search = "";
      loginUrl.searchParams.set("next", pathname);
      const redirect = NextResponse.redirect(loginUrl);
      for (const cookie of response.cookies.getAll()) {
        redirect.cookies.set(cookie);
      }
      return redirect;
    }

    // Signed-in: serve the page with the freshened session cookie.
    return response;
  }

  // ── /api/* below ──────────────────────────────────────────────────────────

  // Dev convenience: unchanged from the original — never gate localhost.
  if (process.env.NODE_ENV === "development") return NextResponse.next();

  // Rate limiting (P0-4): reject floods on the LLM-/billing-fronting routes
  // before doing any Supabase session work, keyed by client IP. No-op for
  // non-sensitive routes and when Upstash is not configured.
  const rl = await checkRateLimit(pathname, rateLimitIdentifier(null, clientIp(request)));
  if (!rl.ok) {
    return NextResponse.json(
      { error: "Too many requests. Please slow down." },
      {
        status: 429,
        headers: { "Retry-After": String(rl.retryAfterSeconds ?? 60) },
      }
    );
  }

  // The bearer-token contract is identical in both modes. Compute it up front so
  // a valid token short-circuits ALL further checks (Shortcut / CLI path).
  const authHeader = request.headers.get("authorization");
  const expectedToken = process.env.API_SECRET;
  const hasValidBearer =
    !!expectedToken &&
    expectedToken !== "placeholder" &&
    authHeader === `Bearer ${expectedToken}`;

  // Refresh the Supabase session (hosted mode only) so the cookie never goes
  // stale; capture the user for the auth gate below. We do this before the
  // legacy branching so the response we eventually return carries fresh cookies.
  let sessionResponse: NextResponse | null = null;
  let sessionUser: Awaited<ReturnType<typeof updateSession>>["user"] = null;
  if (SUPABASE_CONFIGURED) {
    const result = await updateSession(request);
    sessionResponse = result.response;
    sessionUser = result.user;
  }

  // A valid Bearer token always wins — preserves the iOS Shortcut / self-host
  // path exactly as before, in BOTH modes.
  if (hasValidBearer) {
    return sessionResponse ?? NextResponse.next();
  }

  const sameOriginBrowser = isSameOriginBrowserRequest(request);

  if (SUPABASE_CONFIGURED) {
    // ── Hosted mode ──────────────────────────────────────────────────────
    // Public routes (callback, health) are always allowed.
    if (isPublicApiPath(pathname)) {
      return sessionResponse ?? NextResponse.next();
    }

    // Browser requests to protected API routes now require a Supabase session.
    if (sameOriginBrowser) {
      if (sessionUser) {
        return sessionResponse ?? NextResponse.next();
      }
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    // Non-browser, no valid Bearer: reject. (Same posture as self-host: external
    // callers must use the Bearer token.) If API_SECRET is unset, surface the
    // misconfiguration explicitly rather than silently 401-ing.
    if (!expectedToken || expectedToken === "placeholder") {
      return NextResponse.json(
        { error: "Server misconfigured: API_SECRET not set" },
        { status: 503 }
      );
    }
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // ── Self-host mode (no Supabase env): ORIGINAL behavior, unchanged ────────

  // Allow same-origin requests from the PWA.
  if (sameOriginBrowser) return NextResponse.next();

  // External requests (iOS Shortcut, CLI) must use Bearer token.
  if (!expectedToken || expectedToken === "placeholder") {
    return NextResponse.json(
      { error: "Server misconfigured: API_SECRET not set" },
      { status: 503 }
    );
  }
  if (authHeader !== `Bearer ${expectedToken}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return NextResponse.next();
}

// Run on API routes (for the auth gate) AND on page/navigation requests in
// hosted mode (for session-cookie refresh), while excluding static assets and
// image optimization. The function itself early-returns for non-API paths in
// self-host mode, so this wider matcher is a no-op there.
export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|manifest.json|.*\\.(?:png|jpg|jpeg|gif|svg|webp|ico|woff2?)$).*)",
  ],
};
