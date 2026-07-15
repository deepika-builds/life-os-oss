import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { localDateString } from "@/lib/date";
import type { SkinPhoto } from "@/lib/types";

const APP = "https://app.example.com";

// ── Storage mock (saved-meals.test.ts pattern: mutable store + mocked resolver) ──
const store = {
  photos: [] as SkinPhoto[],
  configured: true,
  uploadThrowsNotConfigured: false,
  uploadThrowsRateLimit: false,
  uploadThrowsGeneric: false,
  deleteThrowsNotConfigured: false,
  deleteThrowsGeneric: false,
  getThrowsGeneric: false,
  uploaded: [] as Array<{ date: string; image: string; mimeType: string }>,
  deleted: [] as string[],
};

const NOT_CONFIGURED_MESSAGE =
  "Skin photos are not configured: set NOTION_SKIN_PHOTOS_DB (and create the matching Notion database) to enable progress photos.";

vi.mock("@/lib/storage/request", () => ({
  getRequestStorage: vi.fn(async () => ({
    getSkinPhotos: vi.fn(async () => {
      if (store.getThrowsGeneric) {
        throw new Error("Notion API error: rate limited");
      }
      return store.photos;
    }),
    isSkinPhotosConfigured: vi.fn(async () => store.configured),
    uploadSkinPhoto: vi.fn(async (date: string, image: string, mimeType: string) => {
      if (store.uploadThrowsNotConfigured) {
        throw new Error(NOT_CONFIGURED_MESSAGE);
      }
      if (store.uploadThrowsRateLimit) {
        throw new Error("Notion file_uploads send failed: 429 Too Many Requests");
      }
      if (store.uploadThrowsGeneric) {
        throw new Error("Notion API error: internal server error");
      }
      store.uploaded.push({ date, image, mimeType });
      return "new-photo-id";
    }),
    deleteSkinPhoto: vi.fn(async (id: string) => {
      if (store.deleteThrowsNotConfigured) {
        throw new Error(NOT_CONFIGURED_MESSAGE);
      }
      if (store.deleteThrowsGeneric) {
        throw new Error("Notion API error: not found");
      }
      store.deleted.push(id);
    }),
  })),
}));

import { GET, POST } from "@/app/api/skin-photos/route";
import { DELETE } from "@/app/api/skin-photos/[id]/route";

function get() {
  return GET();
}

function post(body: unknown) {
  return POST(
    new NextRequest(`${APP}/api/skin-photos`, {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "Content-Type": "application/json" },
    })
  );
}

function del(id: string) {
  return DELETE(new NextRequest(`${APP}/api/skin-photos/${id}`, { method: "DELETE" }), {
    params: Promise.resolve({ id }),
  });
}

function photo(overrides: Partial<SkinPhoto> = {}): SkinPhoto {
  return {
    id: "p1",
    date: "2026-07-10",
    url: "https://notion.example/signed/p1.jpg",
    ...overrides,
  };
}

// ── 5MB decoded-size boundary, hand-derived (not guessed) ───────────────────
// Base64 decode math: every 4 encoded chars = 3 decoded bytes, minus 1 byte
// per trailing '=' pad char. Target decoded sizes:
//   MAX = 5 * 1024 * 1024 = 5,242,880 bytes (exactly 5MB — must be accepted)
//   MAX + 1 = 5,242,881 bytes (one byte over — must be rejected)
// For N=5,242,880: N mod 3 = 2, so the final base64 group needs 1 '=' pad
// char; base64 length = ceil(N/3)*4 = 1,747,627 * 4 = 6,990,508.
// For N=5,242,881: N mod 3 = 0, so no padding; base64 length =
// (N/3)*4 = 1,747,627 * 4 = 6,990,508 (same length, zero vs one '=').
// Verified independently via Node's actual `Buffer.from(s, "base64").length`
// before writing these fixtures (not just the route's own formula).
const MAX_DECODED_BYTES = 5 * 1024 * 1024;
const BASE64_LEN_AT_BOUNDARY = 6_990_508;
const base64AtExactly5MB = "A".repeat(BASE64_LEN_AT_BOUNDARY - 1) + "=";
// Sanity-checked below (independent decode via Node's own Buffer, not the
// route's formula) rather than trusting the hand-derivation on its own.
const base64At5MBPlus1Byte = "A".repeat(BASE64_LEN_AT_BOUNDARY);

beforeEach(() => {
  store.photos = [];
  store.configured = true;
  store.uploadThrowsNotConfigured = false;
  store.uploadThrowsRateLimit = false;
  store.uploadThrowsGeneric = false;
  store.deleteThrowsNotConfigured = false;
  store.deleteThrowsGeneric = false;
  store.getThrowsGeneric = false;
  store.uploaded = [];
  store.deleted = [];
});

describe("GET /api/skin-photos", () => {
  it("returns photos and configured passthrough from storage, with a no-store Cache-Control header", async () => {
    store.photos = [photo(), photo({ id: "p2", date: "2026-07-12" })];
    store.configured = true;
    const res = await get();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ photos: store.photos, configured: true });
    // NO-CACHE deviation: signed URLs expire ~1h, so this route must never
    // let a browser (or intermediary) reuse a cached response full of dead
    // links — see lib/skin-photos.ts's module header for the full rationale.
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("reports configured:false with an empty list when the store isn't set up", async () => {
    store.photos = [];
    store.configured = false;
    const res = await get();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ photos: [], configured: false });
  });

  it("returns 500 via safeMessage on a generic storage error", async () => {
    store.getThrowsGeneric = true;
    const res = await get();
    expect(res.status).toBe(500);
  });
});

describe("POST /api/skin-photos", () => {
  it("uploads with the provided date and mime type", async () => {
    const res = await post({ date: "2026-07-10", image: "aGVsbG8=", mimeType: "image/jpeg" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: "new-photo-id", configured: true });
    expect(store.uploaded).toEqual([
      { date: "2026-07-10", image: "aGVsbG8=", mimeType: "image/jpeg" },
    ]);
  });

  it("defaults date to today when omitted", async () => {
    const res = await post({ image: "aGVsbG8=", mimeType: "image/png" });
    expect(res.status).toBe(200);
    expect(store.uploaded).toHaveLength(1);
    // Today in whatever tz lib/date.ts resolves to — just assert it's a real
    // YYYY-MM-DD shape rather than pinning an exact string (TZ-independent).
    expect(store.uploaded[0].date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("rejects a malformed JSON body", async () => {
    const res = await POST(
      new NextRequest(`${APP}/api/skin-photos`, {
        method: "POST",
        body: "not json",
        headers: { "Content-Type": "application/json" },
      })
    );
    expect(res.status).toBe(400);
    expect(store.uploaded).toHaveLength(0);
  });

  it("rejects a body missing image", async () => {
    const res = await post({ mimeType: "image/jpeg" });
    expect(res.status).toBe(400);
    expect(store.uploaded).toHaveLength(0);
  });

  it("rejects a body missing mimeType", async () => {
    const res = await post({ image: "aGVsbG8=" });
    expect(res.status).toBe(400);
    expect(store.uploaded).toHaveLength(0);
  });

  it("rejects an unsupported mime type", async () => {
    const res = await post({ image: "aGVsbG8=", mimeType: "application/pdf" });
    expect(res.status).toBe(400);
    expect(store.uploaded).toHaveLength(0);
  });

  it("rejects an invalid (rollover) date without touching storage", async () => {
    const res = await post({ date: "2026-02-30", image: "aGVsbG8=", mimeType: "image/jpeg" });
    expect(res.status).toBe(400);
    expect(store.uploaded).toHaveLength(0);
  });

  it("rejects an unparseable date without touching storage", async () => {
    const res = await post({ date: "not-a-date", image: "aGVsbG8=", mimeType: "image/jpeg" });
    expect(res.status).toBe(400);
    expect(store.uploaded).toHaveLength(0);
  });

  it("rejects a future date without touching storage", async () => {
    // Tomorrow via the same localDateString the route compares against
    // (weight.test.ts's daysAhead pattern) — TZ-consistent by construction.
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const res = await post({
      date: localDateString(tomorrow),
      image: "aGVsbG8=",
      mimeType: "image/jpeg",
    });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Date can't be in the future");
    expect(store.uploaded).toHaveLength(0);
  });

  it("rejects a declared Content-Length over the pre-parse ceiling BEFORE reading the body", async () => {
    // The body is deliberately invalid JSON: if the route reached
    // request.json(), this would 400 "Invalid request body" — getting the
    // 413 instead proves the early return fired before a byte was parsed.
    // (Manually-set Content-Length survives NextRequest construction —
    // verified empirically before writing this test.)
    const res = await POST(
      new NextRequest(`${APP}/api/skin-photos`, {
        method: "POST",
        body: "not json",
        headers: { "Content-Type": "application/json", "Content-Length": "9000001" },
      })
    );
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({ error: "Photo too large — try again" });
    expect(store.uploaded).toHaveLength(0);
  });

  it("lets a declared Content-Length of exactly the ceiling fall through to the parse (boundary is exclusive)", async () => {
    // Same invalid-JSON body: at exactly 9,000,000 the pre-parse guard must
    // NOT fire, so the request proceeds to request.json() and 400s there.
    const res = await POST(
      new NextRequest(`${APP}/api/skin-photos`, {
        method: "POST",
        body: "not json",
        headers: { "Content-Type": "application/json", "Content-Length": "9000000" },
      })
    );
    expect(res.status).toBe(400);
    expect(store.uploaded).toHaveLength(0);
  });

  it("sanity: the boundary fixtures decode (via Node's own Buffer, independent of the route's formula) to exactly MAX and MAX+1 bytes", () => {
    expect(Buffer.from(base64AtExactly5MB, "base64").length).toBe(MAX_DECODED_BYTES);
    expect(Buffer.from(base64At5MBPlus1Byte, "base64").length).toBe(MAX_DECODED_BYTES + 1);
  });

  it("accepts a photo decoding to exactly 5MB (the boundary, inclusive)", async () => {
    const res = await post({ image: base64AtExactly5MB, mimeType: "image/jpeg" });
    expect(res.status).toBe(200);
    expect(store.uploaded).toHaveLength(1);
  });

  it("rejects a photo decoding to 5MB + 1 byte with 413", async () => {
    const res = await post({ image: base64At5MBPlus1Byte, mimeType: "image/jpeg" });
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({ error: "Photo too large — try again" });
    expect(store.uploaded).toHaveLength(0);
  });

  it("reports configured:false when the store is unconfigured, without erroring", async () => {
    store.uploadThrowsNotConfigured = true;
    const res = await post({ image: "aGVsbG8=", mimeType: "image/jpeg" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ configured: false });
  });

  it("passes a Notion 429 upload failure through as 429 with Retry-After", async () => {
    store.uploadThrowsRateLimit = true;
    const res = await post({ image: "aGVsbG8=", mimeType: "image/jpeg" });
    // Same convention as app/api/nutrition/parse/route.ts's rate-limit
    // response: 429 (not 503) + a Retry-After hint.
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("15");
    expect(await res.json()).toEqual({ error: "Storage is busy — try again in a moment" });
  });

  it("returns 500 via safeMessage on a non-429 generic storage error", async () => {
    store.uploadThrowsGeneric = true;
    const res = await post({ image: "aGVsbG8=", mimeType: "image/jpeg" });
    expect(res.status).toBe(500);
  });
});

describe("DELETE /api/skin-photos/[id]", () => {
  it("deletes the photo by id", async () => {
    const res = await del("p1");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ configured: true });
    expect(store.deleted).toEqual(["p1"]);
  });

  it("rejects a whitespace-only id without touching the store", async () => {
    const res = await del("   ");
    expect(res.status).toBe(400);
    expect(store.deleted).toHaveLength(0);
  });

  it("reports configured:false when the store is unconfigured, without erroring", async () => {
    store.deleteThrowsNotConfigured = true;
    const res = await del("p1");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ configured: false });
  });

  it("returns 500 on a generic storage error", async () => {
    store.deleteThrowsGeneric = true;
    const res = await del("p1");
    expect(res.status).toBe(500);
  });
});
