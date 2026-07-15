import { describe, it, expect, beforeEach } from "vitest";
import { dayCacheGet, dayCacheSet, dayCachePatch, dayCacheClear } from "@/lib/day-cache";
import type { DaySummary } from "@/lib/day-summary";

const sum = (date: string) => ({ date, logs: [] }) as unknown as DaySummary;

beforeEach(() => dayCacheClear());

describe("day-cache", () => {
  it("round-trips a summary by date", () => {
    dayCacheSet("2026-07-09", sum("2026-07-09"), 1000);
    expect(dayCacheGet("2026-07-09")?.summary.date).toBe("2026-07-09");
    expect(dayCacheGet("2026-07-08")).toBeUndefined();
  });
  it("patches an existing entry and ignores absent dates", () => {
    dayCacheSet("2026-07-09", sum("2026-07-09"), 1000);
    dayCachePatch("2026-07-09", (s) => ({ ...s, greeting: "patched" }) as DaySummary);
    dayCachePatch("2026-07-01", (s) => s); // must not throw
    expect((dayCacheGet("2026-07-09")!.summary as { greeting?: string }).greeting).toBe("patched");
  });
  it("evicts the oldest entry beyond 14 dates", () => {
    for (let i = 1; i <= 15; i++) dayCacheSet(`2026-06-${String(i).padStart(2, "0")}`, sum("x"), i);
    expect(dayCacheGet("2026-06-01")).toBeUndefined();
    expect(dayCacheGet("2026-06-15")).toBeDefined();
  });
});
