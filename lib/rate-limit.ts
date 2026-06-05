// ── Rate limiting (P0-4) ─────────────────────────────────────────────────────
//
// Protects the LLM-/billing-fronting API routes from abuse (e.g. a loop hitting
// /api/voice/openai-token to drain OpenAI Realtime credit). Backed by Upstash
// Redis so it works across serverless invocations / regions.
//
// Graceful degradation: if UPSTASH_REDIS_REST_URL/TOKEN are not configured
// (self-host without Upstash), every check is a no-op (ok: true) so the app
// still works — the operator just has no rate limiting until they add Upstash.
//
// Only the sensitive route categories below are limited; ordinary data routes
// are left untouched (categoryFor returns null → skipped).

import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";

const url = process.env.UPSTASH_REDIS_REST_URL;
const token = process.env.UPSTASH_REDIS_REST_TOKEN;

const redis = url && token ? new Redis({ url, token }) : null;

type Category = "voiceToken" | "llm" | "evalLog";

// Each limiter shares the one Redis connection. Sliding-window for smooth limits.
const limiters = redis
  ? {
      // Voice session mints are the most expensive (~$0.30 each for OpenAI
      // Realtime) — keep tight.
      voiceToken: new Ratelimit({
        redis,
        limiter: Ratelimit.slidingWindow(5, "1 m"),
        prefix: "rl:voiceToken",
        analytics: false,
      }),
      // LLM analyse/transcribe/suggest routes — per-minute burst guard.
      llmMin: new Ratelimit({
        redis,
        limiter: Ratelimit.slidingWindow(20, "1 m"),
        prefix: "rl:llmMin",
        analytics: false,
      }),
      // …plus a per-day ceiling so a slow drip can't rack up a huge bill.
      llmDay: new Ratelimit({
        redis,
        limiter: Ratelimit.slidingWindow(200, "1 d"),
        prefix: "rl:llmDay",
        analytics: false,
      }),
      // Eval-log is cheap but high-frequency; cap it generously.
      evalLog: new Ratelimit({
        redis,
        limiter: Ratelimit.slidingWindow(60, "1 m"),
        prefix: "rl:evalLog",
        analytics: false,
      }),
    }
  : null;

export const rateLimitEnabled = redis !== null;

// Map a request path to a limit category, or null to skip rate limiting.
export function categoryFor(pathname: string): Category | null {
  if (
    pathname === "/api/voice/openai-token" ||
    pathname === "/api/voice/gemini-token"
  ) {
    return "voiceToken";
  }
  if (pathname === "/api/voice/eval-log") return "evalLog";
  if (
    pathname === "/api/nutrition/analyze" ||
    pathname === "/api/nutrition/analyze-image" ||
    pathname === "/api/nutrition/transcribe" ||
    pathname === "/api/foods" ||
    pathname === "/api/voice/process" ||
    pathname === "/api/voice/suggest-meal" ||
    pathname === "/api/memory"
  ) {
    return "llm";
  }
  return null;
}

export interface RateLimitResult {
  ok: boolean;
  retryAfterSeconds?: number;
}

// Check (and consume) the limit for `identifier` on the given path category.
// Returns ok:true when allowed, when there is nothing to limit, or when Upstash
// is not configured. Fails open on a limiter error (never blocks a real user
// because Redis hiccuped) but logs it.
export async function checkRateLimit(
  pathname: string,
  identifier: string
): Promise<RateLimitResult> {
  if (!limiters) return { ok: true };
  const category = categoryFor(pathname);
  if (!category) return { ok: true };

  try {
    if (category === "llm") {
      const [min, day] = await Promise.all([
        limiters.llmMin.limit(`llm:${identifier}`),
        limiters.llmDay.limit(`llm:${identifier}`),
      ]);
      const blocked = !min.success ? min : !day.success ? day : null;
      if (blocked) {
        return {
          ok: false,
          retryAfterSeconds: Math.max(
            1,
            Math.ceil((blocked.reset - Date.now()) / 1000)
          ),
        };
      }
      return { ok: true };
    }

    const limiter =
      category === "voiceToken" ? limiters.voiceToken : limiters.evalLog;
    const res = await limiter.limit(`${category}:${identifier}`);
    if (!res.success) {
      return {
        ok: false,
        retryAfterSeconds: Math.max(1, Math.ceil((res.reset - Date.now()) / 1000)),
      };
    }
    return { ok: true };
  } catch (err) {
    // Fail open — a Redis outage must not take the app down.
    console.error("Rate limit check failed (allowing request):", err);
    return { ok: true };
  }
}

// Best-effort caller identity for rate-limit keying: prefer the authenticated
// user id (stable across IPs), else the client IP.
export function rateLimitIdentifier(
  userId: string | null,
  ip: string | null
): string {
  if (userId) return `u:${userId}`;
  return `ip:${ip || "unknown"}`;
}
