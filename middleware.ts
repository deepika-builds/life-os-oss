import { NextRequest, NextResponse } from "next/server";

export function middleware(request: NextRequest) {
  if (!request.nextUrl.pathname.startsWith("/api/")) return NextResponse.next();
  if (process.env.NODE_ENV === "development") return NextResponse.next();

  // Allow same-origin requests from the PWA
  // Check Origin header (sent on cross-origin + some same-origin POST)
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (origin && host && new URL(origin).host === host) return NextResponse.next();

  // Check Referer header (sent on same-origin navigations and fetches)
  const referer = request.headers.get("referer");
  if (referer && host) {
    try {
      if (new URL(referer).host === host) return NextResponse.next();
    } catch {}
  }

  // Check Sec-Fetch-Site header (modern browsers set this)
  const secFetchSite = request.headers.get("sec-fetch-site");
  if (secFetchSite === "same-origin") return NextResponse.next();

  // External requests (iOS Shortcut, CLI) must use Bearer token
  const authHeader = request.headers.get("authorization");
  const expectedToken = process.env.API_SECRET;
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

export const config = { matcher: "/api/:path*" };
