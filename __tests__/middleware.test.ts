import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

// The hosted-mode tests below flip the Supabase env on, which sends
// middleware() through updateSession() — and the real updateSession calls
// supabase.auth.getUser() over the network. Mock it with a "no session"
// result; the self-host tests never reach it, so they're unaffected.
vi.mock("@/lib/supabase/middleware", async () => {
  const { NextResponse } = await import("next/server");
  return {
    updateSession: vi.fn(async () => ({
      response: NextResponse.next(),
      user: null,
    })),
  };
});

import { middleware } from "@/middleware";
import { NextRequest } from "next/server";

const APP = "https://myapp.example.com";

function req(pathname: string, headers: Record<string, string> = {}): NextRequest {
  return new NextRequest(`${APP}${pathname}`, { headers });
}

// These tests run with no Supabase env loaded (vitest does not read .env.local),
// so middleware() operates in SELF-HOST mode — the legacy bearer/same-origin
// contract. middleware() is async (the @supabase/ssr session refresh), so every
// call is awaited.
describe("middleware", () => {
  const savedNodeEnv = process.env.NODE_ENV;
  const savedSecret = process.env.API_SECRET;

  beforeEach(() => {
    // Default: act like production with a real secret
    (process.env as Record<string, string>).NODE_ENV = "production";
    process.env.API_SECRET = "test-secret";
  });

  afterEach(() => {
    (process.env as Record<string, string>).NODE_ENV = savedNodeEnv ?? "test";
    process.env.API_SECRET = savedSecret;
  });

  // ── Non-API routes ────────────────────────────────────────────────────────

  it("passes through non-API routes without auth checks", async () => {
    const res = await middleware(req("/dashboard"));
    expect(res.status).not.toBe(401);
  });

  it("passes through root route", async () => {
    const res = await middleware(req("/"));
    expect(res.status).not.toBe(401);
  });

  // ── Development bypass ────────────────────────────────────────────────────

  it("allows all API requests in development regardless of auth", async () => {
    (process.env as Record<string, string>).NODE_ENV = "development";
    const res = await middleware(req("/api/nutrition/today")); // no auth headers
    expect(res.status).not.toBe(401);
  });

  // ── Same-origin checks ────────────────────────────────────────────────────

  it("allows requests whose Origin matches the Host", async () => {
    const res = await middleware(
      req("/api/nutrition/today", {
        origin: APP,
        host: "myapp.example.com",
      })
    );
    expect(res.status).not.toBe(401);
  });

  it("blocks requests whose Origin differs from the Host", async () => {
    const res = await middleware(
      req("/api/nutrition/today", {
        origin: "https://evil.example.com",
        host: "myapp.example.com",
      })
    );
    expect(res.status).toBe(401);
  });

  it("allows requests whose Referer matches the Host", async () => {
    const res = await middleware(
      req("/api/nutrition/today", {
        referer: `${APP}/log-food`,
        host: "myapp.example.com",
      })
    );
    expect(res.status).not.toBe(401);
  });

  it("allows requests with Sec-Fetch-Site: same-origin", async () => {
    const res = await middleware(
      req("/api/nutrition/today", { "sec-fetch-site": "same-origin" })
    );
    expect(res.status).not.toBe(401);
  });

  it("blocks requests with Sec-Fetch-Site: cross-site", async () => {
    const res = await middleware(
      req("/api/nutrition/today", { "sec-fetch-site": "cross-site" })
    );
    expect(res.status).toBe(401);
  });

  // ── Bearer token auth ─────────────────────────────────────────────────────

  it("allows external requests with the correct Bearer token", async () => {
    const res = await middleware(
      req("/api/nutrition/today", { authorization: "Bearer test-secret" })
    );
    expect(res.status).not.toBe(401);
  });

  it("blocks external requests with a wrong Bearer token", async () => {
    const res = await middleware(
      req("/api/nutrition/today", { authorization: "Bearer wrong" })
    );
    expect(res.status).toBe(401);
  });

  it("blocks external requests with no authorization header", async () => {
    const res = await middleware(req("/api/nutrition/today"));
    expect(res.status).toBe(401);
  });

  it("blocks when the authorization value is not prefixed with Bearer", async () => {
    const res = await middleware(
      req("/api/nutrition/today", { authorization: "test-secret" })
    );
    expect(res.status).toBe(401);
  });

  // ── Fail-closed when no secret configured ────────────────────────────────

  it("returns 503 for external requests when API_SECRET is 'placeholder'", async () => {
    process.env.API_SECRET = "placeholder";
    const res = await middleware(req("/api/nutrition/today")); // no auth
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.error).toMatch(/API_SECRET/);
  });

  it("returns 503 for external requests when API_SECRET is unset", async () => {
    delete process.env.API_SECRET;
    const res = await middleware(req("/api/nutrition/today"));
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.error).toMatch(/API_SECRET/);
  });

  // ── Response body on 401 ─────────────────────────────────────────────────

  it("returns a JSON error body on 401", async () => {
    const res = await middleware(req("/api/nutrition/today"));
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body).toHaveProperty("error");
  });
});

// ── Public vs self-authenticating API paths ──────────────────────────────────
//
// Pins the split introduced by the Phase D cron work (and the regression it
// fixed): SELF_AUTHENTICATING_API_PREFIXES (/api/cron, /api/billing/webhook)
// bypass the middleware gate in BOTH modes because each route verifies its own
// secret/signature; PUBLIC_API_PREFIXES (/api/health, /api/public) are open in
// HOSTED mode only — in self-host they keep the legacy API_SECRET bearer gate,
// because /api/health/apple-sync is a data write with no in-route auth.
describe("middleware — public vs self-authenticating API paths", () => {
  const savedNodeEnv = process.env.NODE_ENV;
  const savedSecret = process.env.API_SECRET;
  const savedSupabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const savedSupabaseAnon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  beforeEach(() => {
    (process.env as Record<string, string>).NODE_ENV = "production";
    process.env.API_SECRET = "test-secret";
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  });

  afterEach(() => {
    (process.env as Record<string, string>).NODE_ENV = savedNodeEnv ?? "test";
    process.env.API_SECRET = savedSecret;
    if (savedSupabaseUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = savedSupabaseUrl;
    if (savedSupabaseAnon === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = savedSupabaseAnon;
  });

  // REGRESSION PIN: an earlier revision hoisted the public-path bypass out of
  // the hosted-only branch, which stripped auth from /api/health/apple-sync in
  // self-host mode — an unauthenticated cross-site POST (a data write) started
  // returning 200 where it previously 401'd. This test keeps that from
  // reoccurring.
  it("self-host: blocks an unauthenticated POST to /api/health/apple-sync (regression pin)", async () => {
    const res = await middleware(
      new NextRequest(`${APP}/api/health/apple-sync`, { method: "POST" })
    );
    expect(res.status).toBe(401);
  });

  it("self-host: lets /api/cron/nudges through without any bearer (route enforces CRON_SECRET itself)", async () => {
    const res = await middleware(req("/api/cron/nudges"));
    // Middleware must not block it; the ROUTE answers 401/503 on its own.
    expect(res.status).not.toBe(401);
    expect(res.status).not.toBe(503);
  });

  it("self-host: lets /api/billing/webhook through without any bearer (route verifies HMAC itself)", async () => {
    const res = await middleware(
      new NextRequest(`${APP}/api/billing/webhook`, { method: "POST" })
    );
    expect(res.status).not.toBe(401);
    expect(res.status).not.toBe(503);
  });

  it("hosted: keeps /api/health/* public exactly as before", async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://project.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key";
    const res = await middleware(
      new NextRequest(`${APP}/api/health/apple-sync`, { method: "POST" })
    );
    // The pre-existing, documented "apple-sync hosted gap" (deferred to the
    // hosted cutover): public in hosted mode, deliberately not changed here.
    expect(res.status).not.toBe(401);
  });

  it("self-host: still blocks /api/nutrition/today without a bearer (behavior pin)", async () => {
    const res = await middleware(req("/api/nutrition/today"));
    expect(res.status).toBe(401);
  });
});
