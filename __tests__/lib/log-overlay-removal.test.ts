import { describe, it, expect } from "vitest";
import { applyRemoval, pruneRemoved } from "@/lib/log-overlay";
import type { DailyNutritionLog } from "@/lib/types";
import { emptyNutrients } from "@/lib/constants";

function log(id: string, date = "2026-07-12"): DailyNutritionLog {
  return { id, date, mealType: "Snack", inputMethod: "Manual", nutrients: emptyNutrients() };
}

describe("applyRemoval", () => {
  it("adds an id→date entry without mutating the input map", () => {
    const before = new Map<string, string>([["a", "2026-07-11"]]);
    const after = applyRemoval(before, "b", "2026-07-12");
    expect(after.get("a")).toBe("2026-07-11");
    expect(after.get("b")).toBe("2026-07-12");
    expect(before.has("b")).toBe(false);
  });
});

describe("pruneRemoved", () => {
  it("drops a confirmed-gone id when the load is for its own date", () => {
    const removed = new Map<string, string>([
      ["still-there", "2026-07-12"],
      ["gone", "2026-07-12"],
    ]);
    const server = [log("still-there"), log("other")];
    const pruned = pruneRemoved(removed, "2026-07-12", server);
    expect(pruned.has("still-there")).toBe(true); // archive lag — keep hiding
    expect(pruned.has("gone")).toBe(false); // server confirmed — forget it
  });
  it("cross-date load never prunes another day's removal", () => {
    // Delete on A, swipe to B before A's revalidate lands: B's server logs
    // don't contain the A-id, but that's no evidence it's gone — only an
    // A-load can confirm. Without the date scope the row flashes back on A.
    const removed = new Map<string, string>([["a-id", "2026-07-11"]]);
    const pruned = pruneRemoved(removed, "2026-07-12", [log("b-id", "2026-07-12")]);
    expect(pruned.has("a-id")).toBe(true);
  });
  it("keeps an archive-lagged id the server still returns", () => {
    const removed = new Map<string, string>([["lagged", "2026-07-12"]]);
    const pruned = pruneRemoved(removed, "2026-07-12", [log("lagged")]);
    expect(pruned.has("lagged")).toBe(true);
  });
  it("returns the same map instance when nothing changes (render stability)", () => {
    const empty = new Map<string, string>();
    expect(pruneRemoved(empty, "2026-07-12", [])).toBe(empty);
    const removed = new Map<string, string>([["x", "2026-07-12"]]);
    const pruned = pruneRemoved(removed, "2026-07-12", [log("x")]);
    expect(pruned).toBe(removed);
  });
});
