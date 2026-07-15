import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { PushSubscriptionRecord } from "@/lib/types";

// lib/push-sender.ts caches "have we called webpush.setVapidDetails yet" in
// module-level state, so each test that cares about a specific VAPID env
// configuration resets the module registry and re-imports it fresh — that's
// also why env vars are set/restored per test rather than once in beforeAll.
const sendNotification = vi.fn();
const setVapidDetails = vi.fn();

vi.mock("web-push", () => ({
  default: {
    sendNotification: (...args: unknown[]) => sendNotification(...args),
    setVapidDetails: (...args: unknown[]) => setVapidDetails(...args),
  },
}));

const SUB: PushSubscriptionRecord = {
  id: "sub-1",
  endpoint: "https://push.example.com/subscriptions/abc123",
  p256dh: "p256dh-value",
  auth: "auth-value",
  createdAt: "2026-07-01",
  sentDate: null,
  sentKinds: [],
};

const PAYLOAD = { title: "Lunch not logged", body: "Say it or snap it", url: "/" };

const ENV_KEYS = ["VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "VAPID_SUBJECT"] as const;
const savedEnv: Record<string, string | undefined> = {};

beforeEach(() => {
  vi.clearAllMocks();
  vi.resetModules();
  for (const key of ENV_KEYS) savedEnv[key] = process.env[key];
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
});

function setConfigured() {
  process.env.VAPID_PUBLIC_KEY = "public-key";
  process.env.VAPID_PRIVATE_KEY = "private-key";
  process.env.VAPID_SUBJECT = "mailto:test@example.com";
}

describe("isPushConfigured", () => {
  it("is true when all three VAPID vars are set", async () => {
    setConfigured();
    const { isPushConfigured } = await import("@/lib/push-sender");
    expect(isPushConfigured()).toBe(true);
  });

  it("is false when any VAPID var is missing", async () => {
    delete process.env.VAPID_PUBLIC_KEY;
    delete process.env.VAPID_PRIVATE_KEY;
    delete process.env.VAPID_SUBJECT;
    const { isPushConfigured } = await import("@/lib/push-sender");
    expect(isPushConfigured()).toBe(false);
  });

  it("is false when the subject is missing but keys are set", async () => {
    process.env.VAPID_PUBLIC_KEY = "public-key";
    process.env.VAPID_PRIVATE_KEY = "private-key";
    delete process.env.VAPID_SUBJECT;
    const { isPushConfigured } = await import("@/lib/push-sender");
    expect(isPushConfigured()).toBe(false);
  });
});

describe("sendPush", () => {
  it("returns \"sent\" when web-push resolves", async () => {
    setConfigured();
    sendNotification.mockResolvedValueOnce(undefined);
    const { sendPush } = await import("@/lib/push-sender");

    const result = await sendPush(SUB, PAYLOAD);

    expect(result).toBe("sent");
    expect(setVapidDetails).toHaveBeenCalledWith(
      "mailto:test@example.com",
      "public-key",
      "private-key"
    );
    expect(sendNotification).toHaveBeenCalledWith(
      { endpoint: SUB.endpoint, keys: { p256dh: SUB.p256dh, auth: SUB.auth } },
      JSON.stringify(PAYLOAD)
    );
  });

  it("returns \"gone\" when web-push rejects with statusCode 410", async () => {
    setConfigured();
    sendNotification.mockRejectedValueOnce({ statusCode: 410, message: "Gone" });
    const { sendPush } = await import("@/lib/push-sender");

    const result = await sendPush(SUB, PAYLOAD);

    expect(result).toBe("gone");
  });

  it("returns \"gone\" when web-push rejects with statusCode 404", async () => {
    setConfigured();
    sendNotification.mockRejectedValueOnce({ statusCode: 404, message: "Not Found" });
    const { sendPush } = await import("@/lib/push-sender");

    const result = await sendPush(SUB, PAYLOAD);

    expect(result).toBe("gone");
  });

  it("returns \"failed\" on a generic rejection, without throwing", async () => {
    setConfigured();
    sendNotification.mockRejectedValueOnce(new Error("network error"));
    const { sendPush } = await import("@/lib/push-sender");

    const result = await sendPush(SUB, PAYLOAD);

    expect(result).toBe("failed");
  });

  it("returns \"failed\" without calling web-push when VAPID env is absent", async () => {
    delete process.env.VAPID_PUBLIC_KEY;
    delete process.env.VAPID_PRIVATE_KEY;
    delete process.env.VAPID_SUBJECT;
    const { sendPush } = await import("@/lib/push-sender");

    const result = await sendPush(SUB, PAYLOAD);

    expect(result).toBe("failed");
    expect(sendNotification).not.toHaveBeenCalled();
  });
});
