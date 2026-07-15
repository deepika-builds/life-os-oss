import Anthropic from "@anthropic-ai/sdk";
import type { AnalyzedFood, FoodItem } from "./types";
import { sanitizeForPrompt } from "./sanitize";
import { emptyNutrients } from "./constants";

const anthropic = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY,
});

/**
 * Parse the model's JSON reply robustly. Models (esp. Haiku) often wrap output
 * in ```json fences and/or add stray prose before/after the object, which trips
 * a naive JSON.parse. Strip fences, then fall back to the outermost {...} slice.
 */
function parseItemsJson(raw: string): unknown {
  let text = raw.trim();
  if (text.startsWith("```")) {
    text = text.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "").trim();
  }
  try {
    return JSON.parse(text);
  } catch {
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start !== -1 && end > start) {
      return JSON.parse(text.slice(start, end + 1));
    }
    throw new Error("Model response did not contain valid JSON");
  }
}

/**
 * Parse a model reply into AnalyzedFood items, zero-filling any nutrient keys
 * the model omitted. Models (esp. Haiku) sometimes return only the macros they
 * could read; downstream scalers iterate Object.entries(nutrients), so an
 * absent key would silently drop out of every log and ring. Normalizing here
 * covers all three LLM entry points (text, plate photo, label photo).
 */
function parseAnalyzedItems(raw: string): AnalyzedFood[] {
  const parsed = parseItemsJson(raw) as { items?: AnalyzedFood[] };
  return (parsed.items ?? []).map((item) => ({
    ...item,
    nutrients: { ...emptyNutrients(), ...(item.nutrients ?? {}) },
  }));
}

/**
 * Model for food text/image analysis. Defaults to Haiku 4.5 for low cost
 * (supports vision). Override with the ANTHROPIC_MODEL env var to use a
 * stronger model (e.g. "claude-sonnet-4-6") without a code change.
 */
export const ANTHROPIC_MODEL = process.env.ANTHROPIC_MODEL ?? "claude-haiku-4-5";

const IMAGE_ANALYSIS_PROMPT = `You are a nutrition analyst specializing in Indian cuisine, particularly South Indian and Andhra dishes. The user is an eggitarian (vegetarian + eggs).

You are given an image. Analyze it and return structured nutrition data as JSON.

Rules based on what you see:
- **Nutrition label**: Extract exact values from the label. Use the per-serving values.
- **Food photo**: Estimate the dish, portion size, and nutritional values as accurately as possible.
- **Menu**: List the items with estimated nutrition. Add a "notes" field recommending the best options for high protein and low saturated fat.

For each food item, provide:
- name: the dish/food name
- quantity: number of servings (default 1)
- portionDescription: human-readable portion (e.g., "1 medium bowl", "2 pieces")
- servingSize: estimated weight in grams for the described portion
- nutrients: per the described portion (NOT per 100g)
  - calories (kcal), protein (g), carbs (g), fat (g), fiber (g), sugar (g), saturatedFat (g)
  - iron (mg), zinc (mg), magnesium (mg), calcium (mg), b12 (mcg), vitaminD (IU), folate (mcg), potassium (mg), sodium (mg)
- confidence: "high" if from a label or well-known dish, "medium" if estimating portions, "low" if hard to identify

Use Indian nutritional databases and typical home-cooked preparation methods where relevant.

Respond ONLY with valid JSON in this format:
{
  "items": [
    {
      "name": "...",
      "quantity": 1,
      "portionDescription": "...",
      "servingSize": 0,
      "nutrients": { "calories": 0, "protein": 0, "carbs": 0, "fat": 0, "fiber": 0, "sugar": 0, "saturatedFat": 0, "iron": 0, "zinc": 0, "magnesium": 0, "calcium": 0, "b12": 0, "vitaminD": 0, "folate": 0, "potassium": 0, "sodium": 0 },
      "confidence": "high"
    }
  ]
}`;

const FOOD_ANALYSIS_PROMPT = `You are a nutrition analyst specializing in Indian cuisine, particularly South Indian and Andhra dishes. The user is an eggitarian (vegetarian + eggs).

Analyze the food description and return structured nutrition data as JSON.

For each food item mentioned, estimate:
- name: the dish/food name
- quantity: number of servings (default 1)
- portionDescription: human-readable portion (e.g., "1 medium bowl", "2 pieces")
- servingSize: estimated weight in grams for the described portion
- nutrients: per the described portion (NOT per 100g)
  - calories (kcal), protein (g), carbs (g), fat (g), fiber (g), sugar (g), saturatedFat (g)
  - iron (mg), zinc (mg), magnesium (mg), calcium (mg), b12 (mcg), vitaminD (IU), folate (mcg), potassium (mg), sodium (mg)
- confidence: "high" if it's a well-known dish with standard preparation, "medium" if portions are ambiguous, "low" if the description is vague

Use Indian nutritional databases and typical home-cooked preparation methods. For Andhra/South Indian dishes, account for the typical use of oil, ghee, tamarind, and spice profiles.

Respond ONLY with valid JSON in this format:
{
  "items": [
    {
      "name": "...",
      "quantity": 1,
      "portionDescription": "...",
      "servingSize": 0,
      "nutrients": { "calories": 0, "protein": 0, ... },
      "confidence": "high"
    }
  ]
}`;

const LABEL_ANALYSIS_PROMPT = `You are reading a photo of a packaged food's nutrition facts panel (often Indian FSSAI format: per-100g table plus optional per-serving column).

Extract exactly ONE food item — the packaged product itself, not each nutrient row:
- name: the product name from visible packaging text; if none is legible, a sensible generic name for what the panel describes
- quantity: 1
- portionDescription: human-readable portion (e.g., "1 serving (30 g)")
- servingSize: the label's stated serving size in grams (or ml); if only per-100g values are shown, use 100
- nutrients: FOR THAT SERVING (not per 100g)
  - calories (kcal), protein (g), carbs (g), fat (g), fiber (g), sugar (g), saturatedFat (g)
  - iron (mg), zinc (mg), magnesium (mg), calcium (mg), b12 (mcg), vitaminD (IU), folate (mcg), potassium (mg), sodium (mg)
- confidence: "high" if the panel's numbers are clearly legible, "medium" if some values are estimated or partly illegible, "low" if the panel is hard to read

Sodium must be in mg. Omit nothing — unknown values are 0. If the photo is not a legible nutrition facts panel, return {"items":[]}. Otherwise return exactly one item.

Respond ONLY with valid JSON in this format:
{
  "items": [
    {
      "name": "...",
      "quantity": 1,
      "portionDescription": "...",
      "servingSize": 0,
      "nutrients": { "calories": 0, "protein": 0, "carbs": 0, "fat": 0, "fiber": 0, "sugar": 0, "saturatedFat": 0, "iron": 0, "zinc": 0, "magnesium": 0, "calcium": 0, "b12": 0, "vitaminD": 0, "folate": 0, "potassium": 0, "sodium": 0 },
      "confidence": "high"
    }
  ]
}`;

export async function analyzeFood(
  text: string,
  savedFoods: FoodItem[]
): Promise<AnalyzedFood[]> {
  // TRUST BOUNDARY: food names come from the Notion food library (user-authored,
  // shareable post-OSS). Sanitize each name before splicing it into the prompt
  // so a malicious entry can't break out of its line / inject instructions.
  const savedFoodContext = savedFoods.length > 0
    ? `\n\nThe user has these saved foods in their library. If any match, use their exact nutrition values and include matchedFoodId:\n${savedFoods.map((f) => `- ${sanitizeForPrompt(f.name)} (id: ${f.id}, ${f.nutrients.calories} cal per ${f.servingSize}g serving)`).join("\n")}`
    : "";

  const response = await anthropic.messages.create({
    model: ANTHROPIC_MODEL,
    max_tokens: 2048,
    messages: [{
      role: "user",
      content: [
        {
          // Static instruction + food-library block. Marked cacheable so
          // repeated analyze calls within 5 min hit Anthropic's prompt cache
          // instead of re-billing the (large) library each time.
          type: "text",
          text: `${FOOD_ANALYSIS_PROMPT}${savedFoodContext}`,
          cache_control: { type: "ephemeral" },
        },
        {
          // Dynamic per-request input — must stay OUTSIDE the cached block.
          type: "text",
          text: `\n\nFood description: "${text}"`,
        },
      ],
    }],
  });

  const content = response.content[0];
  if (content.type !== "text") {
    throw new Error("Unexpected response format from Claude");
  }

  return parseAnalyzedItems(content.text);
}

export async function analyzeFoodImage(
  imageBase64: string,
  mimeType: string,
  savedFoods: FoodItem[]
): Promise<AnalyzedFood[]> {
  // TRUST BOUNDARY: see analyzeFood — sanitize each Notion-sourced food name
  // before it is concatenated into the prompt.
  const savedFoodContext =
    savedFoods.length > 0
      ? `\n\nThe user has these saved foods in their library. If any match, use their exact nutrition values and include matchedFoodId:\n${savedFoods.map((f) => `- ${sanitizeForPrompt(f.name)} (id: ${f.id}, ${f.nutrients.calories} cal per ${f.servingSize}g serving)`).join("\n")}`
      : "";

  const response = await anthropic.messages.create({
    model: ANTHROPIC_MODEL,
    max_tokens: 2048,
    messages: [
      {
        role: "user",
        content: [
          {
            type: "image",
            source: {
              type: "base64",
              media_type: mimeType as "image/jpeg" | "image/png" | "image/gif" | "image/webp",
              data: imageBase64,
            },
          },
          {
            // Static instruction + food-library block. Cacheable across calls
            // (the per-request image above stays uncached).
            type: "text",
            text: `${IMAGE_ANALYSIS_PROMPT}${savedFoodContext}\n\nAnalyze this image and extract nutrition data.`,
            cache_control: { type: "ephemeral" },
          },
        ],
      },
    ],
  });

  const content = response.content[0];
  if (content.type !== "text") {
    throw new Error("Unexpected response format from Claude");
  }

  return parseAnalyzedItems(content.text);
}

/**
 * Read a nutrition-facts-panel photo (packaged food) and return the single
 * item it describes, scaled to the label's own serving. Sibling of
 * analyzeFoodImage — same client/model/parseItemsJson plumbing, no saved-food
 * matching (a label already carries a real product's numbers).
 */
export async function analyzeNutritionLabel(
  imageBase64: string,
  mimeType: string
): Promise<AnalyzedFood[]> {
  const response = await anthropic.messages.create({
    model: ANTHROPIC_MODEL,
    max_tokens: 2048,
    messages: [
      {
        role: "user",
        content: [
          {
            type: "image",
            source: {
              type: "base64",
              media_type: mimeType as "image/jpeg" | "image/png" | "image/gif" | "image/webp",
              data: imageBase64,
            },
          },
          {
            type: "text",
            text: `${LABEL_ANALYSIS_PROMPT}\n\nAnalyze this nutrition facts panel and extract the label data.`,
            cache_control: { type: "ephemeral" },
          },
        ],
      },
    ],
  });

  const content = response.content[0];
  if (content.type !== "text") {
    throw new Error("Unexpected response format from Claude");
  }

  return parseAnalyzedItems(content.text);
}
