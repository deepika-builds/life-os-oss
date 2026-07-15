import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { parseFoodText, ParsedItemsSchema } from "@/lib/parse-food-text";

const geminiReply = (payload: unknown) => ({
  ok: true,
  status: 200,
  json: async () => ({
    candidates: [{ content: { parts: [{ text: JSON.stringify(payload) }] } }],
  }),
});

describe("parseFoodText", () => {
  beforeEach(() => {
    process.env.GEMINI_API_KEY = "test-key";
  });
  afterEach(() => vi.restoreAllMocks());

  it("parses an utterance into typed items", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(
      geminiReply({ items: [{ food: "paneer bhurji", qty: 1 }, { food: "roti", qty: 2 }] })
    ));
    const items = await parseFoodText("paneer bhurji and two rotis");
    expect(items).toEqual([
      { food: "paneer bhurji", qty: 1 },
      { food: "roti", qty: 2 },
    ]);
  });

  it("rejects malformed model output", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(geminiReply({ items: [{ qty: 2 }] })));
    await expect(parseFoodText("two rotis")).rejects.toThrow();
  });

  it("throws without an API key", async () => {
    delete process.env.GEMINI_API_KEY;
    await expect(parseFoodText("idli")).rejects.toThrow(/GEMINI_API_KEY/);
  });

  it("schema allows an optional unit", () => {
    const ok = ParsedItemsSchema.parse({ items: [{ food: "dal", qty: 1, unit: "katori" }] });
    expect(ok.items[0].unit).toBe("katori");
  });

  it("sends the key as a header (not in URL) and embeds config in the body", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      geminiReply({ items: [{ food: "idli", qty: 2 }] })
    );
    vi.stubGlobal("fetch", fetchMock);
    await parseFoodText("two idlis");

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    // URL contains model name but NOT the key
    expect(url).toMatch(/models\/gemini/);
    expect(url).not.toContain("test-key");
    // key is in the header
    expect((init.headers as Record<string, string>)["x-goog-api-key"]).toBe("test-key");
    // body has responseMimeType and the user text
    const body = JSON.parse(init.body as string);
    expect(body.generationConfig.responseMimeType).toBe("application/json");
    expect(body.generationConfig.maxOutputTokens).toBe(1024);
    expect(JSON.stringify(body.contents)).toContain("two idlis");
  });

  it("defaults qty to 1 when the model omits it", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(
      // model returns food but no qty field
      geminiReply({ items: [{ food: "dosa" }] })
    ));
    const items = await parseFoodText("a dosa");
    expect(items[0].qty).toBe(1);
  });

  it("maps upstream 429 to ParseRateLimitError", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 429 }));
    await expect(parseFoodText("idli")).rejects.toMatchObject({ name: "ParseRateLimitError" });
  });
});
