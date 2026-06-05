import { describe, it, expect, beforeEach, afterEach } from "vitest";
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
