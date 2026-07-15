import { describe, it, expect } from "vitest";
import { formatWeight, formatHeight } from "@/lib/units";

describe("formatWeight", () => {
  it("formats metric weight in kg, stripping a trailing .0", () => {
    expect(formatWeight(70, "metric")).toBe("70 kg");
  });

  it("keeps one decimal place when it is meaningful", () => {
    expect(formatWeight(70.4, "metric")).toBe("70.4 kg");
  });

  it("converts to whole pounds for imperial", () => {
    expect(formatWeight(70, "imperial")).toBe("154 lb");
  });

  it("handles zero and negative input gracefully", () => {
    expect(formatWeight(0, "metric")).toBe("0 kg");
    expect(formatWeight(-5, "imperial")).toBe("0 lb");
  });
});

describe("formatHeight", () => {
  it("formats metric height in whole cm", () => {
    expect(formatHeight(163, "metric")).toBe("163 cm");
  });

  it("formats imperial height as feet and inches", () => {
    expect(formatHeight(163, "imperial")).toBe("5'4\"");
  });

  it("rounds inches within a foot", () => {
    expect(formatHeight(180, "imperial")).toBe("5'11\"");
  });

  it("rolls a rounded 12 inches up to the next foot", () => {
    // 182cm ≈ 71.65in → 5ft + 11.65in, which rounds to 12in and rolls to 6'0".
    expect(formatHeight(182, "imperial")).toBe("6'0\"");
  });

  it("handles zero input gracefully", () => {
    expect(formatHeight(0, "metric")).toBe("0 cm");
    expect(formatHeight(0, "imperial")).toBe("0'0\"");
  });
});
