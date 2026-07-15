import { describe, it, expect } from "vitest";
import {
  emptyOverlay,
  applyLogging,
  applySettled,
  pruneAgainstServer,
  mergedLogs,
  type OverlayState,
} from "@/lib/log-overlay";
import type { DailyNutritionLog, NutrientValues } from "@/lib/types";

const nutrients = (calories = 100): NutrientValues => ({
  calories, protein: 4, carbs: 10, fat: 2, fiber: 1, sugar: 1, saturatedFat: 0.5,
  iron: 1, zinc: 0.5, magnesium: 10, calcium: 10, b12: 0, vitaminD: 0, folate: 5,
  potassium: 50, sodium: 100,
});

const serverLog = (over: Partial<DailyNutritionLog> = {}): DailyNutritionLog => ({
  id: "server-1", date: "2026-07-08", mealType: "Lunch", inputMethod: "Manual",
  nutrients: nutrients(200), name: "Dal", ...over,
});

// A ready-made overlay: 2 rows for the date under test + 1 unrelated row
// (different tempId prefix, different date) to prove operations don't leak.
function twoPlusOne(): OverlayState {
  let st = emptyOverlay;
  st = applyLogging(st, {
    tempIds: ["tmp-1", "tmp-2"],
    date: "2026-07-08",
    mealType: "Breakfast",
    items: [
      { name: "Poha", nutrients: nutrients(150) },
      { name: "Tea", nutrients: nutrients(40) },
    ],
  });
  st = applyLogging(st, {
    tempIds: ["tmp-unrelated"],
    date: "2026-07-01",
    mealType: "Dinner",
    items: [{ name: "Soup", nutrients: nutrients(80) }],
  });
  return st;
}

describe("applyLogging", () => {
  it("appends N pending rows with tempIds as ids", () => {
    const st = applyLogging(emptyOverlay, {
      tempIds: ["tmp-1", "tmp-2"],
      date: "2026-07-08",
      mealType: "Breakfast",
      items: [
        { name: "Poha", nutrients: nutrients(150) },
        { name: "Tea", nutrients: nutrients(40) },
      ],
    });
    expect(st.rows).toHaveLength(2);
    expect(st.rows.map((r) => r.id)).toEqual(["tmp-1", "tmp-2"]);
    expect(st.rows.every((r) => r.pending)).toBe(true);
    expect(st.rows[0]).toMatchObject({
      id: "tmp-1", date: "2026-07-08", mealType: "Breakfast",
      inputMethod: "Quick Log", name: "Poha",
    });
    expect(st.rows[0].nutrients.calories).toBe(150);
    expect(st.rows[1]).toMatchObject({ id: "tmp-2", name: "Tea" });
  });

  it("preserves existing rows when appending more", () => {
    const st = twoPlusOne();
    expect(st.rows).toHaveLength(3);
  });
});

describe("applySettled", () => {
  it("ok:true swaps tempIds to logIds and keeps rows pending", () => {
    const st = applySettled(twoPlusOne(), {
      tempIds: ["tmp-1", "tmp-2"],
      ok: true,
      logIds: ["log-1", "log-2"],
    });
    expect(st.rows).toHaveLength(3);
    const ids = st.rows.map((r) => r.id);
    expect(ids).toContain("log-1");
    expect(ids).toContain("log-2");
    expect(ids).not.toContain("tmp-1");
    expect(ids).not.toContain("tmp-2");
    expect(ids).toContain("tmp-unrelated");
    // Rows stay pending — final settling happens via pruneAgainstServer on revalidate.
    expect(st.rows.every((r) => r.pending)).toBe(true);
  });

  it("ok:false drops exactly the given tempIds; other overlay rows survive", () => {
    const st = applySettled(twoPlusOne(), { tempIds: ["tmp-1", "tmp-2"], ok: false });
    expect(st.rows).toHaveLength(1);
    expect(st.rows[0].id).toBe("tmp-unrelated");
  });

  it("ok:false with REAL ids (post-swap rows) drops them — undo after optimistic", () => {
    // ok:true swap first: tmp-1/tmp-2 become log-1/log-2 (still in the overlay).
    const swapped = applySettled(twoPlusOne(), {
      tempIds: ["tmp-1", "tmp-2"],
      ok: true,
      logIds: ["log-1", "log-2"],
    });
    // undoLog DELETEs those logIds and dispatches ok:false carrying the REAL
    // ids — without this drop, the rows would ghost forever (server logs
    // exclude deleted ids, so pruneAgainstServer never removes them).
    const st = applySettled(swapped, { tempIds: ["log-1", "log-2"], ok: false });
    expect(st.rows).toHaveLength(1);
    expect(st.rows[0].id).toBe("tmp-unrelated");
  });

  it("ok:true with fewer logIds than tempIds swaps the paired rows and drops the rest", () => {
    let st = applyLogging(emptyOverlay, {
      tempIds: ["tmp-1", "tmp-2", "tmp-3"],
      date: "2026-07-08",
      mealType: "Lunch",
      items: [
        { name: "Rice", nutrients: nutrients(200) },
        { name: "Dal", nutrients: nutrients(120) },
        { name: "Curd", nutrients: nutrients(60) },
      ],
    });
    st = applySettled(st, {
      tempIds: ["tmp-1", "tmp-2", "tmp-3"],
      ok: true,
      logIds: ["log-1", "log-2"], // server under-delivered — third row unpairable
    });
    expect(st.rows.map((r) => r.id)).toEqual(["log-1", "log-2"]);
  });

  it('ok:"queued" keeps rows as-is', () => {
    const before = twoPlusOne();
    const st = applySettled(before, { tempIds: ["tmp-1", "tmp-2"], ok: "queued" });
    expect(st).toEqual(before);
  });
});

describe("pruneAgainstServer", () => {
  it("drops only overlay rows whose id exists in serverLogs", () => {
    const st = applySettled(twoPlusOne(), {
      tempIds: ["tmp-1", "tmp-2"],
      ok: true,
      logIds: ["log-1", "log-2"],
    });
    const pruned = pruneAgainstServer(st, [
      serverLog({ id: "log-1" }),
      serverLog({ id: "other-server-row" }),
    ]);
    const ids = pruned.rows.map((r) => r.id);
    expect(ids).not.toContain("log-1");
    expect(ids).toContain("log-2");
    expect(ids).toContain("tmp-unrelated");
  });
});

describe("mergedLogs", () => {
  it("filters overlay rows by date and appends them after server rows", () => {
    const st = twoPlusOne(); // 2 rows dated 2026-07-08, 1 dated 2026-07-01
    const server = [serverLog({ id: "server-1" })];
    const merged = mergedLogs(server, st, "2026-07-08");
    expect(merged).toHaveLength(3);
    expect(merged[0].id).toBe("server-1");
    expect(merged.slice(1).map((r) => r.id).sort()).toEqual(["tmp-1", "tmp-2"]);
    expect(merged.map((r) => r.id)).not.toContain("tmp-unrelated");
  });

  it("returns just the server rows when no overlay rows match the date", () => {
    const st = twoPlusOne();
    const server = [serverLog({ id: "server-1" })];
    const merged = mergedLogs(server, st, "1999-01-01");
    expect(merged).toEqual(server);
  });
});
