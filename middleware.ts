import { NextRequest, NextResponse } from "next/server";
export function middleware(request: NextRequest) {
  if (!request.nextUrl.pathname.startsWith("/api/")) return NextResponse.next();
  if (process.env.NODE_ENV === "development") return NextResponse.next();
  // Allow same-origin requests from the PWA
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (origin && host && new URL(origin).host === host) return NextResponse.next();
  // External requests must use Bearer token
  const authHeader = request.headers.get("authorization");
  const expectedToken = process.env.API_SECRET;
  if (!expectedToken) return NextResponse.json({ error: "Server misconfigured" }, { status: 500 });
  if (authHeader !== `Bearer ${expectedToken}`) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.next();
}
export const config = { matcher: "/api/:path*" };
