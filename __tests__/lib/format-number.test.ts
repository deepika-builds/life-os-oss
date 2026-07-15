import { describe, it, expect } from "vitest";
import { formatCount } from "@/lib/format";

describe("formatCount", () => {
  it("groups thousands with commas", () => {
    expect(formatCount(1240)).toBe("1,240");
  });
  it("handles zero and negatives", () => {
    expect(formatCount(0)).toBe("0");
    expect(formatCount(-320)).toBe("-320");
  });
  it("rounds fractions", () => {
    expect(formatCount(659.6)).toBe("660");
  });
});
