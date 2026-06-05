import { z } from "zod";

// Permissive nutrient map. The happy path sends all 16 keys as numbers, but we
// keep every field optional so partial/voice-sourced payloads still parse; the
// route layer fills gaps server-side.
export const nutrientValuesSchema = z
  .object({
    calories: z.number(),
    protein: z.number(),
    carbs: z.number(),
    fat: z.number(),
    fiber: z.number(),
    sugar: z.number(),
    saturatedFat: z.number(),
    iron: z.number(),
    zinc: z.number(),
    magnesium: z.number(),
    calcium: z.number(),
    b12: z.number(),
    vitaminD: z.number(),
    folate: z.number(),
    potassium: z.number(),
    sodium: z.number(),
  })
  .partial()
  .passthrough();

// POST /api/nutrition/analyze
export const analyzeFoodSchema = z
  .object({
    text: z.string(),
    inputMethod: z.enum(["Voice", "Manual"]).optional(),
  })
  .passthrough();

// POST /api/nutrition/analyze-image
const IMAGE_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
] as const;

export const analyzeImageSchema = z
  .object({
    image: z.string(),
    mimeType: z.string(),
  })
  .passthrough();

export const imageMimeTypeSchema = z.enum(IMAGE_MIME_TYPES);

// POST /api/nutrition/log
const logItemSchema = z
  .object({
    foodItemId: z.string().optional(),
    name: z.string(),
    quantity: z.number(),
    portionDescription: z.string(),
    servingSize: z.number(),
    nutrients: nutrientValuesSchema,
    saveToLibrary: z.boolean().optional(),
  })
  .passthrough();

export const logMealSchema = z
  .object({
    date: z.string(),
    mealType: z.string(),
    inputMethod: z.string().optional(),
    items: z.array(logItemSchema),
    hungerLevel: z.number().optional(),
    notes: z.string().optional(),
  })
  .passthrough();

// PATCH /api/nutrition/log/[id]
export const updateMealSchema = z
  .object({
    nutrients: nutrientValuesSchema,
  })
  .passthrough();

// POST /api/foods
export const createFoodSchema = z
  .object({
    name: z.string(),
    category: z.string(),
    cuisine: z.string(),
    servingSize: z.number(),
    customPortion: z.string(),
    nutrients: nutrientValuesSchema,
    frequency: z.string(),
    source: z.string(),
    brand: z.string().optional(),
    notes: z.string().optional(),
  })
  .passthrough();
