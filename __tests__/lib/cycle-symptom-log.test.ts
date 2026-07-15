// TDD for the "Symptom Log" rich_text column (Track 1b, Task 1):
// - parseEntry's tolerant read (mirrors parseSavedMeal's tolerance)
// - updateCycleEntry's write (chunked JSON, same technique as buildSavedMealProperties)
// - the unknown-column degrade: a self-host Notion DB that predates this
//   column must never fail the primary (Symptoms, etc.) write.
import { describe, it, expect, vi, beforeEach } from "vitest";

// lib/cycle.ts talks to Notion via its own module-level `Client` instance
// (mirrors __tests__/api/health-profile.test.ts's pattern for the adapter's
// inline writes) — mock only the Client constructor, keep every other
// export (APIErrorCode, APIResponseError, ...) real so isUnknownPropertyError's
// `instanceof`/error-code checks operate on genuine error instances.
const { mockUpdate, mockCreate, mockQuery } = vi.hoisted(() => ({
  mockUpdate: vi.fn(),
  mockCreate: vi.fn(),
  mockQuery: vi.fn(),
}));

vi.mock("@notionhq/client", async () => {
  const actual = await vi.importActual<typeof import("@notionhq/client")>(
    "@notionhq/client"
  );
  return {
    ...actual,
    Client: vi.fn().mockImplementation(() => ({
      pages: { update: mockUpdate, create: mockCreate },
      databases: { query: mockQuery },
    })),
  };
});

// getCycleEntries caches by `cycle-entries:${limit}` (lib/cycle.ts) — every
// parseEntry test below uses the same limit, so without stubbing the cache
// the first test's result would be served to every later one. Stub it to a
// permanent miss/no-op rather than juggling distinct limits per test.
vi.mock("@/lib/cache", () => ({
  cacheGet: vi.fn(async () => null),
  cacheSet: vi.fn(async () => {}),
  cacheInvalidate: vi.fn(async () => {}),
}));

import { APIErrorCode, APIResponseError } from "@notionhq/client";
import { updateCycleEntry } from "@/lib/cycle";

/** Builds a real APIResponseError shaped like Notion's "unknown property" 400. */
function unknownPropertyError(propertyName: string): APIResponseError {
  return new APIResponseError({
    code: APIErrorCode.ValidationError,
    status: 400,
    message: `${propertyName} is not a property that exists.`,
    headers: new Headers(),
    rawBodyText: JSON.stringify({
      object: "error",
      status: 400,
      code: APIErrorCode.ValidationError,
      message: `${propertyName} is not a property that exists.`,
    }),
  });
}

beforeEach(() => {
  mockUpdate.mockReset();
  mockCreate.mockReset();
  mockQuery.mockReset();
});

describe("updateCycleEntry — Symptom Log unknown-column degrade", () => {
  it("retries without Symptom Log and succeeds when the column doesn't exist", async () => {
    mockUpdate
      .mockRejectedValueOnce(unknownPropertyError("Symptom Log"))
      .mockResolvedValueOnce({});

    await expect(
      updateCycleEntry("page-1", {
        symptoms: ["Cramps"],
        symptomLog: { Cramps: ["2026-07-14"] },
      })
    ).resolves.toBeUndefined();

    expect(mockUpdate).toHaveBeenCalledTimes(2);
    // First attempt included Symptom Log.
    const firstProps = mockUpdate.mock.calls[0][0].properties;
    expect(firstProps).toHaveProperty("Symptom Log");
    expect(firstProps).toHaveProperty("Symptoms");
    // Retry dropped Symptom Log but kept the primary Symptoms write intact.
    const secondProps = mockUpdate.mock.calls[1][0].properties;
    expect(secondProps).not.toHaveProperty("Symptom Log");
    expect(secondProps).toHaveProperty("Symptoms");
  });

  it("does not retry (and rethrows) a validation error unrelated to Symptom Log", async () => {
    const unrelated = unknownPropertyError("Some Other Field");
    mockUpdate.mockRejectedValueOnce(unrelated);

    await expect(
      updateCycleEntry("page-1", {
        symptoms: ["Cramps"],
        symptomLog: { Cramps: ["2026-07-14"] },
      })
    ).rejects.toBe(unrelated);

    expect(mockUpdate).toHaveBeenCalledTimes(1);
  });

  it("does not retry when symptomLog wasn't part of the update at all", async () => {
    const err = unknownPropertyError("Symptom Log");
    mockUpdate.mockRejectedValueOnce(err);

    await expect(
      updateCycleEntry("page-1", { symptoms: ["Cramps"] })
    ).rejects.toBe(err);

    expect(mockUpdate).toHaveBeenCalledTimes(1);
  });

  it("writes Symptom Log as chunked JSON rich_text on the happy path", async () => {
    mockUpdate.mockResolvedValueOnce({});

    await updateCycleEntry("page-1", {
      symptomLog: { Cramps: ["2026-07-12", "2026-07-14"], Bloating: ["2026-07-14"] },
    });

    const props = mockUpdate.mock.calls[0][0].properties;
    const segments = props["Symptom Log"].rich_text as { text: { content: string } }[];
    const joined = segments.map((s) => s.text.content).join("");
    expect(JSON.parse(joined)).toEqual({
      Cramps: ["2026-07-12", "2026-07-14"],
      Bloating: ["2026-07-14"],
    });
  });
});

describe("parseEntry (via getCycleEntries) — Symptom Log tolerant read", () => {
  function page(symptomLogText?: string) {
    return {
      id: "page-1",
      properties: {
        "Cycle Number": { type: "number", number: 3 },
        "Period Start": { type: "date", date: { start: "2026-07-01" } },
        "Period End": { type: "date", date: null },
        "Period Length (days)": { type: "number", number: 5 },
        "Cycle Length (days)": { type: "number", number: 28 },
        "Current Phase": { type: "select", select: { name: "Luteal" } },
        Symptoms: { type: "multi_select", multi_select: [] },
        ...(symptomLogText !== undefined
          ? {
              "Symptom Log": {
                type: "rich_text",
                rich_text: [{ plain_text: symptomLogText }],
              },
            }
          : {}),
        Notes: { type: "rich_text", rich_text: [] },
      },
    };
  }

  async function queryReturns(pages: ReturnType<typeof page>[]) {
    mockQuery.mockResolvedValueOnce({ results: pages, has_more: false, next_cursor: null });
    const { getCycleEntries } = await import("@/lib/cycle");
    return getCycleEntries(10);
  }

  it("parses a valid Record<string, string[]> blob", async () => {
    const entries = await queryReturns([
      page(JSON.stringify({ Cramps: ["2026-07-12", "2026-07-14"] })),
    ]);
    expect(entries[0].symptomLog).toEqual({ Cramps: ["2026-07-12", "2026-07-14"] });
  });

  it("treats an absent column as undefined", async () => {
    const entries = await queryReturns([page(undefined)]);
    expect(entries[0].symptomLog).toBeUndefined();
  });

  it("treats malformed JSON as undefined rather than throwing", async () => {
    const entries = await queryReturns([page("{not valid json")]);
    expect(entries[0].symptomLog).toBeUndefined();
  });

  it("treats a non-object parsed value (array) as undefined", async () => {
    const entries = await queryReturns([page(JSON.stringify(["Cramps"]))]);
    expect(entries[0].symptomLog).toBeUndefined();
  });

  it("treats a value whose entries aren't string arrays as undefined", async () => {
    const entries = await queryReturns([
      page(JSON.stringify({ Cramps: "2026-07-12" })),
    ]);
    expect(entries[0].symptomLog).toBeUndefined();
  });
});
