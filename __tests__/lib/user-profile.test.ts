import { describe, it, expect } from "vitest";
import { deriveUserPrefs, isFoodAllowed } from "@/lib/user-profile";
import type { HealthProfile } from "@/lib/types";

const profile = (over: Partial<HealthProfile> = {}): HealthProfile => ({
  id: "p", weight: 0, height: 0, age: 0, bodyFatPercent: 0, muscleMass: 0, bmr: 0,
  tdee: 0, calorieTarget: 0, proteinTarget: 0, satFatLimit: 0, stepGoal: 0,
  targetWeight: 0, targetBodyFatPercent: 0, expectedMeals: 3, ...over,
});

describe("deriveUserPrefs", () => {
  it("uses generic defaults when the profile has no identity (no 'Deepika')", () => {
    const p = deriveUserPrefs(null);
    expect(p.name).not.toMatch(/deepika/i);
    expect(p.name).toBeTruthy(); // a generic fallback like "there"/""
    expect(p.diet.eatsMeat).toBe(true); // generic default = no restrictions
  });
  it("reads name + diet pattern from the profile", () => {
    const p = deriveUserPrefs(profile({ name: "Asha", dietPattern: "Vegetarian + eggs" }));
    expect(p.name).toBe("Asha");
    expect(p.diet.vegetarian).toBe(true);
    expect(p.diet.eatsEggs).toBe(true);
    expect(p.diet.eatsMeat).toBe(false);
    expect(p.diet.eatsFish).toBe(false);
  });
  it("maps vegan", () => {
    const p = deriveUserPrefs(profile({ dietPattern: "Vegan" }));
    expect(p.diet.eatsEggs).toBe(false);
    expect(p.diet.eatsDairy).toBe(false);
    expect(p.diet.eatsMeat).toBe(false);
  });
  it("carries cuisines + avoid from the profile", () => {
    const p = deriveUserPrefs(profile({ cuisines: ["South Indian"], avoidFoods: ["mushroom"] }));
    expect(p.cuisinePreference).toEqual(["South Indian"]);
    expect(p.avoid).toEqual(["mushroom"]);
  });
});

describe("isFoodAllowed", () => {
  it("blocks meat for a vegetarian pref", () => {
    const p = deriveUserPrefs(profile({ dietPattern: "Vegetarian + eggs" }));
    expect(isFoodAllowed("chicken curry", p)).toBe(false);
    expect(isFoodAllowed("paneer bhurji", p)).toBe(true);
    expect(isFoodAllowed("egg bhurji", p)).toBe(true);
  });
  it("allows everything for an omnivore default", () => {
    const p = deriveUserPrefs(null);
    expect(isFoodAllowed("chicken curry", p)).toBe(true);
  });
  it("blocks an avoided food regardless of diet", () => {
    const p = deriveUserPrefs(profile({ dietPattern: "Omnivore", avoidFoods: ["mushroom"] }));
    expect(isFoodAllowed("mushroom masala", p)).toBe(false);
  });
});
