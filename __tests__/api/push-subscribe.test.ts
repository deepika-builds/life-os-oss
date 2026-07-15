import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

// The route resolves data access through getRequestStorage() (self-host/
// hosted, same seam every other route uses — see foods-search.test.ts /
// nutrition-suggest.test.ts). Only the two push methods are asserted on;
// nothing else on StorageAdapter is touched by this route.
const savePushSubscription = vi.fn(async () => "page-1");
const deletePushSubscription = vi.fn(async () => undefined);

vi.mock("@/lib/storage/request", () => ({
  getRequestStorage: vi.fn(async () => ({
    savePushSubscription,
    deletePushSubscription,
  })),
}));

import { POST, DELETE } from "@/app/api/push/subscribe/route";

const URL = "https://app.example.com/api/push/subscribe";

function postReq(body: unknown) {
  return new NextRequest(URL, {
    method: "POST",
    body: typeof body === "string" ? body : JSON.stringify(body),
    headers: { "Content-Type": "application/json" },
  });
}

function deleteReq(body: unknown) {
  return new NextRequest(URL, {
    method: "DELETE",
    body: typeof body === "string" ? body : JSON.stringify(body),
    headers: { "Content-Type": "application/json" },
  });
}

const validSub = {
  endpoint: "https://push.example.com/subscriptions/abc123",
  keys: { p256dh: "p256dh-key-value", auth: "auth-key-value" },
};

// "Push subscriptions are not configured" is the exact substring
// lib/notion.ts's notConfiguredError() throws (see lib/notion.ts:407-412) —
// the route maps any error containing "not configured" to 503.
const notConfiguredError = () =>
  new Error(
    "Push subscriptions are not configured: set NOTION_PUSH_SUBSCRIPTIONS_DB " +
      "(and create the matching Notion database) to enable push notifications."
  );

describe("POST /api/push/subscribe", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("upserts the subscription and returns 200", async () => {
    const res = await POST(postReq(validSub));
    expect(res.status).toBe(200);
    expect(savePushSubscription).toHaveBeenCalledWith({
      endpoint: validSub.endpoint,
      p256dh: "p256dh-key-value",
      auth: "auth-key-value",
    });
  });

  it("returns 400 when keys are missing", async () => {
    const res = await POST(postReq({ endpoint: validSub.endpoint }));
    expect(res.status).toBe(400);
    expect(savePushSubscription).not.toHaveBeenCalled();
  });

  it("returns 400 when endpoint is missing", async () => {
    const res = await POST(postReq({ keys: validSub.keys }));
    expect(res.status).toBe(400);
  });

  it("returns 400 on unparseable JSON", async () => {
    const res = await POST(postReq("not json"));
    expect(res.status).toBe(400);
  });

  it("returns 503 when storage reports push isn't configured", async () => {
    savePushSubscription.mockRejectedValueOnce(notConfiguredError());
    const res = await POST(postReq(validSub));
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.error).toMatch(/not configured/i);
  });

  it("returns 500 with a message on unexpected storage errors", async () => {
    savePushSubscription.mockRejectedValueOnce(new Error("Notion API down"));
    const res = await POST(postReq(validSub));
    expect(res.status).toBe(500);
  });
});

describe("DELETE /api/push/subscribe", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("deletes the subscription and returns 200", async () => {
    const res = await DELETE(deleteReq({ endpoint: validSub.endpoint }));
    expect(res.status).toBe(200);
    expect(deletePushSubscription).toHaveBeenCalledWith(validSub.endpoint);
  });

  it("returns 400 when endpoint is missing", async () => {
    const res = await DELETE(deleteReq({}));
    expect(res.status).toBe(400);
    expect(deletePushSubscription).not.toHaveBeenCalled();
  });

  it("returns 400 on unparseable JSON", async () => {
    const res = await DELETE(deleteReq("not json"));
    expect(res.status).toBe(400);
  });

  it("returns 503 when storage reports push isn't configured", async () => {
    deletePushSubscription.mockRejectedValueOnce(notConfiguredError());
    const res = await DELETE(deleteReq({ endpoint: validSub.endpoint }));
    expect(res.status).toBe(503);
  });

  it("returns 500 with a message on unexpected storage errors", async () => {
    deletePushSubscription.mockRejectedValueOnce(new Error("Notion API down"));
    const res = await DELETE(deleteReq({ endpoint: validSub.endpoint }));
    expect(res.status).toBe(500);
  });
});
