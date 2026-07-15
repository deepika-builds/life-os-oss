import { describe, it, expect, beforeAll } from "vitest";

// First test coverage for lib/rate-limit.ts (none existed for any category).
// Scope: the pure categoryFor mapping + the unconfigured no-op contract.
// The Upstash-backed limiter paths are deliberately NOT tested here — they'd
// need a Redis mock for behavior that's owned by @upstash/ratelimit, and the
// graceful-degradation contract (below) is what self-host actually relies on.
//
// Env is cleared BEFORE the module import (dynamic, inside beforeAll) so the
// module-level `redis = url && token ? ... : null` initializer sees the
// self-host-without-Upstash shape even if the developer's shell happens to
// export UPSTASH_* vars.
delete process.env.UPSTASH_REDIS_REST_URL;
delete process.env.UPSTASH_REDIS_REST_TOKEN;

type RateLimitModule = typeof import("@/lib/rate-limit");
let mod: RateLimitModule;

beforeAll(async () => {
  mod = await import("@/lib/rate-limit");
});

describe("categoryFor", () => {
  it("maps voice token mints to voiceToken", () => {
    expect(mod.categoryFor("/api/voice/openai-token")).toBe("voiceToken");
    expect(mod.categoryFor("/api/voice/gemini-token")).toBe("voiceToken");
  });

  it("maps LLM routes to llm", () => {
    expect(mod.categoryFor("/api/nutrition/parse")).toBe("llm");
    expect(mod.categoryFor("/api/nutrition/analyze-image")).toBe("llm");
    expect(mod.categoryFor("/api/voice/process")).toBe("llm");
  });

  it("maps eval-log to evalLog", () => {
    expect(mod.categoryFor("/api/voice/eval-log")).toBe("evalLog");
  });

  it("maps POST /api/skin-photos to photoUpload — but NOT its GET/DELETE", () => {
    expect(mod.categoryFor("/api/skin-photos", "POST")).toBe("photoUpload");
    // The list read is refetched after every upload/delete (and on expired-
    // URL <img> errors) — it must never burn the 10/min upload budget.
    expect(mod.categoryFor("/api/skin-photos", "GET")).toBeNull();
    expect(mod.categoryFor("/api/skin-photos/some-id", "DELETE")).toBeNull();
    // No method known → fail open (don't limit), per the module's stance.
    expect(mod.categoryFor("/api/skin-photos")).toBeNull();
  });

  it("returns null for ordinary data routes", () => {
    expect(mod.categoryFor("/api/weight")).toBeNull();
    expect(mod.categoryFor("/api/cycle", "POST")).toBeNull();
  });
});

describe("checkRateLimit without Upstash configured", () => {
  it("is a no-op (ok: true) even for limited categories — self-host graceful degradation", async () => {
    expect(mod.rateLimitEnabled).toBe(false);
    await expect(
      mod.checkRateLimit("/api/skin-photos", "ip:1.2.3.4", "POST")
    ).resolves.toEqual({ ok: true });
    await expect(
      mod.checkRateLimit("/api/voice/openai-token", "ip:1.2.3.4")
    ).resolves.toEqual({ ok: true });
  });
});
