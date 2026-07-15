import { describe, it, expect } from "vitest";
import { looksMultiItem } from "@/lib/query-shape";

describe("looksMultiItem", () => {
  it("single food names are lookups", () => {
    expect(looksMultiItem("dosa")).toBe(false);
    expect(looksMultiItem("masala dosa")).toBe(false);
    expect(looksMultiItem("paneer butter masala")).toBe(false);
    expect(looksMultiItem("")).toBe(false);
    expect(looksMultiItem("   ")).toBe(false);
  });
  it("quantities read as described meals", () => {
    expect(looksMultiItem("2 idli")).toBe(true);
    expect(looksMultiItem("idli x3")).toBe(true);
  });
  it("connectors read as described meals", () => {
    expect(looksMultiItem("idli with sambar")).toBe(true);
    expect(looksMultiItem("idli and coffee")).toBe(true);
    expect(looksMultiItem("rice, dal, papad")).toBe(true);
    expect(looksMultiItem("2 idli with sambar and a coffee")).toBe(true);
  });
  it("4+ words read as described meals (documented tradeoff)", () => {
    expect(looksMultiItem("curd rice with extra pickle")).toBe(true);
    expect(looksMultiItem("spicy mixed vegetable curry")).toBe(true); // no digit, no connector — word-count branch only
  });
  it("does not false-positive on 'sandwich' containing 'and'", () => {
    expect(looksMultiItem("sandwich")).toBe(false);
  });
});
