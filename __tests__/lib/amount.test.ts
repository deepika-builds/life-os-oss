import { describe, it, expect } from "vitest";
import { clampCount, parseAmountInput, countFromGrams, gramsFromCount } from "@/lib/amount";

describe("parseAmountInput", () => {
  it("parses plain and decimal numbers", () => {
    expect(parseAmountInput("2")).toBe(2);
    expect(parseAmountInput("1.25")).toBe(1.25);
    expect(parseAmountInput(" 45 ")).toBe(45);
  });
  it("rejects junk, zero, and negatives", () => {
    expect(parseAmountInput("")).toBeNull();
    expect(parseAmountInput("abc")).toBeNull();
    expect(parseAmountInput("0")).toBeNull();
    expect(parseAmountInput("-3")).toBeNull();
  });
});

describe("clampCount", () => {
  it("clamps to the 0.1–50 range", () => {
    expect(clampCount(0.01)).toBe(0.1);
    expect(clampCount(999)).toBe(50);
    expect(clampCount(1.25)).toBe(1.25);
  });
});

describe("grams ⇄ count", () => {
  it("round-trips through a 30g per-unit serving", () => {
    expect(countFromGrams(45, 30)).toBeCloseTo(1.5);
    expect(gramsFromCount(1.5, 30)).toBe(45);
  });
  it("guards a zero/negative per-unit weight", () => {
    expect(countFromGrams(45, 0)).toBe(1);
    expect(countFromGrams(45, -2)).toBe(1);
  });
});
