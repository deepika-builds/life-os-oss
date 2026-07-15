import { describe, it, expect } from "vitest";
import { SPRING, SPRING_SOFT, EASE_CSS, riseIn, staggerDelay, COUNT_DURATION_MS, pressTo, press, HAPTICS_STORAGE_KEY, HAPTICS_OFF } from "@/lib/motion";

describe("motion vocabulary", () => {
  it("house spring matches spec (stiffness 260, damping 28)", () => {
    expect(SPRING).toEqual({ type: "spring", stiffness: 260, damping: 28 });
    expect(SPRING_SOFT.stiffness).toBeLessThan(SPRING.stiffness);
  });
  it("CSS easing string is the house curve", () => {
    expect(EASE_CSS).toBe("cubic-bezier(.22,1.2,.36,1)");
  });
  it("riseIn produces a 12px rise with per-index stagger", () => {
    const v = riseIn(3);
    expect(v.initial).toEqual({ opacity: 0, y: 12 });
    expect(v.animate.opacity).toBe(1);
    expect(v.animate.y).toBe(0);
    expect(v.transition.delay).toBeCloseTo(staggerDelay(3));
  });
  it("stagger is 40ms per element", () => {
    expect(staggerDelay(0)).toBe(0);
    expect(staggerDelay(5)).toBeCloseTo(0.2);
  });
  it("count-up duration is ~1.3s", () => {
    expect(COUNT_DURATION_MS).toBe(1300);
  });
});

describe("press contract", () => {
  it("press carries the house spring scoped to the gesture", () => {
    expect(press.whileTap.scale).toBe(0.97);
    expect(press.whileTap.transition).toEqual(SPRING);
  });
  it("pressTo parameterizes scale but keeps the spring", () => {
    const p = pressTo(0.94);
    expect(p.whileTap.scale).toBe(0.94);
    expect(p.whileTap.transition).toEqual(SPRING);
    expect(pressTo().whileTap.scale).toBe(0.97);
  });
  it("haptics storage contract is exported", () => {
    expect(HAPTICS_STORAGE_KEY).toBe("lifeos-haptics");
    expect(HAPTICS_OFF).toBe("off");
  });
});
