import { describe, it, expect } from "vitest";
import {
  buildPushSubscriptionProperties,
  parsePushSubscriptionRecord,
} from "@/lib/notion";

describe("buildPushSubscriptionProperties", () => {
  it("writes Endpoint as a title property (the natural key)", () => {
    const props = buildPushSubscriptionProperties({
      endpoint: "https://push.example.com/abc123",
      p256dh: "p256dh-key",
      auth: "auth-secret",
    });

    expect(props["Endpoint"]).toEqual({
      title: [{ text: { content: "https://push.example.com/abc123" } }],
    });
  });

  it("writes P256dh and Auth as rich_text properties", () => {
    const props = buildPushSubscriptionProperties({
      endpoint: "https://push.example.com/abc123",
      p256dh: "p256dh-key",
      auth: "auth-secret",
    });

    expect(props["P256dh"]).toEqual({
      rich_text: [{ text: { content: "p256dh-key" } }],
    });
    expect(props["Auth"]).toEqual({
      rich_text: [{ text: { content: "auth-secret" } }],
    });
  });

  it("does not touch Sent Date / Sent Kinds (owned by markNudgesSent)", () => {
    const props = buildPushSubscriptionProperties({
      endpoint: "https://push.example.com/abc123",
      p256dh: "p256dh-key",
      auth: "auth-secret",
    });

    expect(props).not.toHaveProperty("Sent Date");
    expect(props).not.toHaveProperty("Sent Kinds");
  });
});

describe("parsePushSubscriptionRecord", () => {
  function makePage(properties: Record<string, unknown>) {
    return {
      id: "page-id-1",
      created_time: "2026-07-01T12:00:00.000Z",
      properties,
    };
  }

  it("parses Endpoint (title), P256dh, and Auth", () => {
    const record = parsePushSubscriptionRecord(
      makePage({
        Endpoint: { type: "title", title: [{ plain_text: "https://push.example.com/xyz" }] },
        P256dh: { type: "rich_text", rich_text: [{ plain_text: "p256dh-key" }] },
        Auth: { type: "rich_text", rich_text: [{ plain_text: "auth-secret" }] },
        "Sent Date": { type: "rich_text", rich_text: [] },
        "Sent Kinds": { type: "rich_text", rich_text: [] },
      })
    );

    expect(record.id).toBe("page-id-1");
    expect(record.endpoint).toBe("https://push.example.com/xyz");
    expect(record.p256dh).toBe("p256dh-key");
    expect(record.auth).toBe("auth-secret");
  });

  it("reads createdAt from the page's created_time, not a Notion property", () => {
    const record = parsePushSubscriptionRecord(
      makePage({
        Endpoint: { type: "title", title: [{ plain_text: "https://push.example.com/xyz" }] },
        P256dh: { type: "rich_text", rich_text: [] },
        Auth: { type: "rich_text", rich_text: [] },
      })
    );

    expect(record.createdAt).toBe("2026-07-01T12:00:00.000Z");
  });

  it("parses Sent Date and JSON-encoded Sent Kinds when present", () => {
    const record = parsePushSubscriptionRecord(
      makePage({
        Endpoint: { type: "title", title: [{ plain_text: "https://push.example.com/xyz" }] },
        P256dh: { type: "rich_text", rich_text: [] },
        Auth: { type: "rich_text", rich_text: [] },
        "Sent Date": { type: "rich_text", rich_text: [{ plain_text: "2026-07-09" }] },
        "Sent Kinds": {
          type: "rich_text",
          rich_text: [{ plain_text: '["breakfast","dinner"]' }],
        },
      })
    );

    expect(record.sentDate).toBe("2026-07-09");
    expect(record.sentKinds).toEqual(["breakfast", "dinner"]);
  });

  it("defaults sentDate to null and sentKinds to [] when absent", () => {
    const record = parsePushSubscriptionRecord(
      makePage({
        Endpoint: { type: "title", title: [{ plain_text: "https://push.example.com/xyz" }] },
        P256dh: { type: "rich_text", rich_text: [] },
        Auth: { type: "rich_text", rich_text: [] },
      })
    );

    expect(record.sentDate).toBeNull();
    expect(record.sentKinds).toEqual([]);
  });

  it("recovers to [] rather than throwing on malformed Sent Kinds JSON", () => {
    const record = parsePushSubscriptionRecord(
      makePage({
        Endpoint: { type: "title", title: [{ plain_text: "https://push.example.com/xyz" }] },
        P256dh: { type: "rich_text", rich_text: [] },
        Auth: { type: "rich_text", rich_text: [] },
        "Sent Date": { type: "rich_text", rich_text: [] },
        "Sent Kinds": { type: "rich_text", rich_text: [{ plain_text: "not json" }] },
      })
    );

    expect(record.sentKinds).toEqual([]);
  });

  it("recovers to [] when Sent Kinds JSON parses but isn't an array", () => {
    const record = parsePushSubscriptionRecord(
      makePage({
        Endpoint: { type: "title", title: [{ plain_text: "https://push.example.com/xyz" }] },
        P256dh: { type: "rich_text", rich_text: [] },
        Auth: { type: "rich_text", rich_text: [] },
        "Sent Date": { type: "rich_text", rich_text: [] },
        "Sent Kinds": { type: "rich_text", rich_text: [{ plain_text: '{"not":"an array"}' }] },
      })
    );

    expect(record.sentKinds).toEqual([]);
  });
});
