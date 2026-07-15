import { describe, it, expect } from "vitest";
import {
  splitForRichText,
  buildSavedMealProperties,
  parseSavedMeal,
} from "@/lib/saved-meals";
import { emptyNutrients } from "@/lib/constants";
import type { AnalyzedFood } from "@/lib/types";

function item(overrides: Partial<AnalyzedFood> = {}): AnalyzedFood {
  return {
    name: "Idli Sambar",
    quantity: 1,
    portionDescription: "",
    servingSize: 1,
    nutrients: { ...emptyNutrients(), calories: 220 },
    confidence: "high",
    ...overrides,
  };
}

describe("splitForRichText", () => {
  it("returns [] for an empty string", () => {
    expect(splitForRichText("")).toEqual([]);
  });

  it("returns a single chunk for a string at exactly the 2000-char boundary", () => {
    const s = "a".repeat(2000);
    const chunks = splitForRichText(s);
    expect(chunks).toHaveLength(1);
    expect(chunks[0]).toHaveLength(2000);
  });

  it("splits a string just past the boundary into two chunks", () => {
    const s = "a".repeat(2001);
    const chunks = splitForRichText(s);
    expect(chunks).toHaveLength(2);
    expect(chunks[0]).toHaveLength(2000);
    expect(chunks[1]).toHaveLength(1);
  });

  it("splits evenly across multiple full chunks", () => {
    const s = "a".repeat(2000) + "b".repeat(2000) + "c".repeat(2000);
    const chunks = splitForRichText(s);
    expect(chunks).toHaveLength(3);
    expect(chunks[0]).toBe("a".repeat(2000));
    expect(chunks[1]).toBe("b".repeat(2000));
    expect(chunks[2]).toBe("c".repeat(2000));
  });

  it("joins back losslessly", () => {
    const s = "x".repeat(6543);
    expect(splitForRichText(s).join("")).toBe(s);
  });
});

describe("buildSavedMealProperties", () => {
  it("writes Name as a title property", () => {
    const props = buildSavedMealProperties({ name: "Usual breakfast", items: [item()] });
    expect(props["Name"]).toEqual({
      title: [{ text: { content: "Usual breakfast" } }],
    });
  });

  it("chunks large Items JSON across multiple rich_text segments that round-trip", () => {
    const items = Array.from({ length: 20 }, (_, i) => item({ name: `Item ${i}` }));
    const props = buildSavedMealProperties({ name: "Big combo", items });
    const richText = (props["Items"] as { rich_text: { text: { content: string } }[] }).rich_text;
    expect(richText.length).toBeGreaterThan(1);
    const joined = richText.map((t) => t.text.content).join("");
    expect(JSON.parse(joined)).toEqual(items);
  });

  it("writes a small Items payload as a single rich_text segment", () => {
    const props = buildSavedMealProperties({ name: "Small combo", items: [item()] });
    const richText = (props["Items"] as { rich_text: { text: { content: string } }[] }).rich_text;
    expect(richText).toHaveLength(1);
    expect(JSON.parse(richText[0].text.content)).toEqual([item()]);
  });
});

describe("parseSavedMeal", () => {
  function makePage(properties: Record<string, unknown>) {
    return { id: "page-id-1", properties };
  }

  it("parses Name (title) and Items (JSON rich_text)", () => {
    const meal = parseSavedMeal(
      makePage({
        Name: { type: "title", title: [{ plain_text: "Usual breakfast" }] },
        Items: {
          type: "rich_text",
          rich_text: [{ plain_text: JSON.stringify([item()]) }],
        },
      })
    );

    expect(meal.id).toBe("page-id-1");
    expect(meal.name).toBe("Usual breakfast");
    expect(meal.items).toEqual([item()]);
  });

  it("reassembles Items JSON split across multiple rich_text segments", () => {
    const items = Array.from({ length: 20 }, (_, i) => item({ name: `Item ${i}` }));
    const json = JSON.stringify(items);
    const chunks = splitForRichText(json);
    expect(chunks.length).toBeGreaterThan(1);

    const meal = parseSavedMeal(
      makePage({
        Name: { type: "title", title: [{ plain_text: "Big combo" }] },
        Items: {
          type: "rich_text",
          rich_text: chunks.map((c) => ({ plain_text: c })),
        },
      })
    );

    expect(meal.items).toEqual(items);
  });

  it("recovers to [] rather than throwing on malformed Items JSON", () => {
    const meal = parseSavedMeal(
      makePage({
        Name: { type: "title", title: [{ plain_text: "Broken combo" }] },
        Items: { type: "rich_text", rich_text: [{ plain_text: "not json" }] },
      })
    );

    expect(meal.items).toEqual([]);
  });

  it("recovers to [] when Items JSON parses but isn't an array", () => {
    const meal = parseSavedMeal(
      makePage({
        Name: { type: "title", title: [{ plain_text: "Broken combo" }] },
        Items: { type: "rich_text", rich_text: [{ plain_text: '{"not":"an array"}' }] },
      })
    );

    expect(meal.items).toEqual([]);
  });

  it("defaults items to [] when the Items property is absent", () => {
    const meal = parseSavedMeal(
      makePage({
        Name: { type: "title", title: [{ plain_text: "No items yet" }] },
      })
    );

    expect(meal.items).toEqual([]);
  });
});
