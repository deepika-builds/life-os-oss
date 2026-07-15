import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import type { DailyNutritionLog, HealthProfile, PushSubscriptionRecord } from "@/lib/types";

// The route resolves data through getStorage() (self-host path — see
// lib/storage/index.ts) and delivery through lib/push-sender.ts. Both are
// mocked directly per the plan's "mock storage + sender" test strategy —
// this route is self-host-only, so there's no per-request session to fake.
const getTodayNutrition = vi.fn();
const getHealthProfile = vi.fn();
const getPushSubscriptions = vi.fn();
const markNudgesSent = vi.fn();
const deletePushSubscription = vi.fn();

vi.mock("@/lib/storage", () => ({
  getStorage: vi.fn(() => ({
    getTodayNutrition,
    getHealthProfile,
    getPushSubscriptions,
    markNudgesSent,
    deletePushSubscription,
  })),
}));

const isPushConfigured = vi.fn(() => true);
const sendPush = vi.fn();

vi.mock("@/lib/push-sender", () => ({
  isPushConfigured: () => isPushConfigured(),
  sendPush: (...args: unknown[]) => sendPush(...args),
}));

import { GET } from "@/app/api/cron/nudges/route";

const URL = "https://app.example.com/api/cron/nudges";

function cronReq(headers: Record<string, string> = {}): NextRequest {
  return new NextRequest(URL, { headers });
}

function sub(overrides: Partial<PushSubscriptionRecord> = {}): PushSubscriptionRecord {
  return {
    id: "sub-1",
    endpoint: "https://push.example.com/subscriptions/1",
    p256dh: "p256dh",
    auth: "auth",
    createdAt: "2026-01-01",
    sentDate: null,
    sentKinds: [],
    ...overrides,
  };
}

const PROFILE: HealthProfile = {
  id: "profile-1",
  weight: 0, height: 0, age: 0, bodyFatPercent: 0, muscleMass: 0, bmr: 0, tdee: 0,
  calorieTarget: 0, proteinTarget: 0, satFatLimit: 0, stepGoal: 0,
  targetWeight: 0, targetBodyFatPercent: 0,
  // < 3 suppresses the breakfast-missing signal so the fixtures below only
  // ever exercise lunch-missing — keeps the assertions on sendPush/markNudgesSent
  // call args unambiguous (one nudge per subscription, not two).
  expectedMeals: 2,
};

const savedEnv: Record<string, string | undefined> = {};
const ENV_KEYS = [
  "CRON_SECRET",
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "NEXT_PUBLIC_USER_TZ",
  "USER_TZ",
] as const;

beforeEach(() => {
  vi.clearAllMocks();
  isPushConfigured.mockReturnValue(true);
  getTodayNutrition.mockResolvedValue([] as DailyNutritionLog[]);
  getHealthProfile.mockResolvedValue(PROFILE);
  getPushSubscriptions.mockResolvedValue([]);
  for (const key of ENV_KEYS) savedEnv[key] = process.env[key];
  process.env.CRON_SECRET = "test-cron-secret";
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  process.env.NEXT_PUBLIC_USER_TZ = "Asia/Kolkata";
  delete process.env.USER_TZ;
  // 09:30 UTC = 15:00 IST — inside the lunch-missing fire window [14, 21).
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-07-09T09:30:00.000Z"));
});

afterEach(() => {
  vi.useRealTimers();
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
});

describe("GET /api/cron/nudges — auth", () => {
  it("returns 401 when the Authorization header is missing", async () => {
    const res = await GET(cronReq());
    expect(res.status).toBe(401);
    expect(getPushSubscriptions).not.toHaveBeenCalled();
  });

  it("returns 401 when the bearer token doesn't match CRON_SECRET", async () => {
    const res = await GET(cronReq({ authorization: "Bearer wrong-secret" }));
    expect(res.status).toBe(401);
  });

  it("returns 503 when CRON_SECRET is not set, even with a bearer header", async () => {
    delete process.env.CRON_SECRET;
    const res = await GET(cronReq({ authorization: "Bearer whatever" }));
    expect(res.status).toBe(503);
    expect(getPushSubscriptions).not.toHaveBeenCalled();
  });
});

describe("GET /api/cron/nudges — hosted mode", () => {
  it("skips with 200 {skipped: 'hosted-mode'} when Supabase is configured, without touching storage", async () => {
    // isHostedMode() (lib/deploy-mode.ts) requires BOTH public Supabase vars —
    // the same predicate middleware.ts uses.
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://project.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key";
    const res = await GET(cronReq({ authorization: "Bearer test-cron-secret" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ skipped: "hosted-mode" });
    expect(getPushSubscriptions).not.toHaveBeenCalled();
  });
});

describe("GET /api/cron/nudges — self-host", () => {
  it("returns 503 when push isn't configured (VAPID env missing)", async () => {
    isPushConfigured.mockReturnValue(false);
    const res = await GET(cronReq({ authorization: "Bearer test-cron-secret" }));
    expect(res.status).toBe(503);
    expect(getPushSubscriptions).not.toHaveBeenCalled();
  });

  it("resets a stale sentDate, sends the fired nudge, and marks the union of kinds sent today", async () => {
    const staleSub = sub({
      id: "sub-stale",
      endpoint: "https://push.example.com/subscriptions/stale",
      sentDate: "2026-07-08", // yesterday — must be treated as reset, not carried forward
      sentKinds: ["dinner-missing"],
    });
    getPushSubscriptions.mockResolvedValue([staleSub]);
    sendPush.mockResolvedValueOnce("sent");

    const res = await GET(cronReq({ authorization: "Bearer test-cron-secret" }));

    expect(res.status).toBe(200);
    expect(sendPush).toHaveBeenCalledTimes(1);
    expect(sendPush).toHaveBeenCalledWith(
      staleSub,
      expect.objectContaining({ title: expect.any(String), body: expect.any(String), url: "/" })
    );
    // sentToday was reset to [] (stale date), so the union is just the one
    // newly-sent kind — proves the reset actually happened rather than
    // silently carrying "dinner-missing" forward.
    expect(markNudgesSent).toHaveBeenCalledWith("sub-stale", "2026-07-09", ["lunch-missing"]);
    expect(deletePushSubscription).not.toHaveBeenCalled();

    const body = await res.json();
    expect(body).toEqual({ sent: 1, gone: 0, skipped: 0, failed: 0 });
  });

  it("deletes a subscription whose endpoint the push service reports gone, without marking it sent", async () => {
    const deadSub = sub({ id: "sub-dead", endpoint: "https://push.example.com/subscriptions/dead" });
    getPushSubscriptions.mockResolvedValue([deadSub]);
    sendPush.mockResolvedValueOnce("gone");

    const res = await GET(cronReq({ authorization: "Bearer test-cron-secret" }));

    expect(deletePushSubscription).toHaveBeenCalledWith(deadSub.endpoint);
    expect(markNudgesSent).not.toHaveBeenCalled();

    const body = await res.json();
    expect(body).toEqual({ sent: 0, gone: 1, skipped: 0, failed: 0 });
  });

  it("skips a subscription that already hit today's nudge cap without calling sendPush", async () => {
    const cappedSub = sub({
      id: "sub-capped",
      endpoint: "https://push.example.com/subscriptions/capped",
      sentDate: "2026-07-09", // today — not reset
      sentKinds: ["lunch-missing", "dinner-missing"], // MAX_NUDGES_PER_DAY already hit
    });
    getPushSubscriptions.mockResolvedValue([cappedSub]);

    const res = await GET(cronReq({ authorization: "Bearer test-cron-secret" }));

    expect(sendPush).not.toHaveBeenCalled();
    expect(markNudgesSent).not.toHaveBeenCalled();
    expect(deletePushSubscription).not.toHaveBeenCalled();

    const body = await res.json();
    expect(body).toEqual({ sent: 0, gone: 0, skipped: 1, failed: 0 });
  });

  it("counts a delivery error as failed, distinct from skipped (no signal) subscriptions", async () => {
    const failingSub = sub({
      id: "sub-failing",
      endpoint: "https://push.example.com/subscriptions/failing",
    });
    getPushSubscriptions.mockResolvedValue([failingSub]);
    sendPush.mockResolvedValueOnce("failed");

    const res = await GET(cronReq({ authorization: "Bearer test-cron-secret" }));

    expect(markNudgesSent).not.toHaveBeenCalled();
    expect(deletePushSubscription).not.toHaveBeenCalled();

    const body = await res.json();
    expect(body).toEqual({ sent: 0, gone: 0, skipped: 0, failed: 1 });
  });

  it("aggregates counts across multiple subscriptions in one run", async () => {
    const staleSub = sub({
      id: "sub-a",
      endpoint: "https://push.example.com/subscriptions/a",
      sentDate: "2026-07-08",
      sentKinds: ["dinner-missing"],
    });
    const deadSub = sub({
      id: "sub-b",
      endpoint: "https://push.example.com/subscriptions/b",
    });
    getPushSubscriptions.mockResolvedValue([staleSub, deadSub]);
    sendPush.mockResolvedValueOnce("sent").mockResolvedValueOnce("gone");

    const res = await GET(cronReq({ authorization: "Bearer test-cron-secret" }));

    const body = await res.json();
    expect(body).toEqual({ sent: 1, gone: 1, skipped: 0, failed: 0 });
    expect(markNudgesSent).toHaveBeenCalledTimes(1);
    expect(deletePushSubscription).toHaveBeenCalledTimes(1);
  });
});
