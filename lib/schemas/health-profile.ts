import { z } from "zod";

// PATCH /api/health-profile — partial update. Every known field is an optional
// number; unknown fields are ignored by the route's fieldMap but allowed
// through here so the existing "ignores unknown fields" / "empty body"
// behaviour is preserved.
export const healthProfilePatchSchema = z
  .object({
    weight: z.number().optional(),
    height: z.number().optional(),
    age: z.number().optional(),
    bodyFatPercent: z.number().optional(),
    muscleMass: z.number().optional(),
    bmr: z.number().optional(),
    tdee: z.number().optional(),
    calorieTarget: z.number().optional(),
    proteinTarget: z.number().optional(),
    satFatLimit: z.number().optional(),
    stepGoal: z.number().optional(),
    targetWeight: z.number().optional(),
    targetBodyFatPercent: z.number().optional(),
    expectedMeals: z.number().optional(),
    // Profile / identity (Plan 6).
    name: z.string().optional(),
    dietPattern: z.string().optional(),
    cuisines: z.array(z.string()).optional(),
    avoidFoods: z.array(z.string()).optional(),
    units: z.enum(["metric", "imperial"]).optional(),
  })
  .passthrough();
