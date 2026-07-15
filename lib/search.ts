import Anthropic from "@anthropic-ai/sdk";
import type { AnalyzedFood } from "./types";
import { ANTHROPIC_MODEL } from "./claude";

const anthropic = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY,
});

const SEARCH_PROMPT = `You are a nutrition database. Estimate nutrition data for the queried food.

For the food item, provide:
- name: the dish/food name (use common name)
- quantity: 1
- portionDescription: a typical single serving (e.g., "1 medium bowl", "2 pieces", "1 plate")
- servingSize: estimated weight in grams for the described portion
- nutrients: per the described portion (NOT per 100g)
  - calories (kcal), protein (g), carbs (g), fat (g), fiber (g), sugar (g), saturatedFat (g)
  - iron (mg), zinc (mg), magnesium (mg), calcium (mg), b12 (mcg), vitaminD (IU), folate (mcg), potassium (mg), sodium (mg)
- confidence: "medium" (since these are estimates)

If the query could refer to multiple items or variations, return the most common version.
If the query names multiple foods, return each as a separate item.

Respond ONLY with valid JSON in this format:
{
  "items": [
    {
      "name": "...",
      "quantity": 1,
      "portionDescription": "...",
      "servingSize": 0,
      "nutrients": { "calories": 0, "protein": 0, "carbs": 0, "fat": 0, "fiber": 0, "sugar": 0, "saturatedFat": 0, "iron": 0, "zinc": 0, "magnesium": 0, "calcium": 0, "b12": 0, "vitaminD": 0, "folate": 0, "potassium": 0, "sodium": 0 },
      "confidence": "medium"
    }
  ]
}`;

export async function searchFoods(query: string): Promise<AnalyzedFood[]> {
  const response = await anthropic.messages.create({
    model: ANTHROPIC_MODEL,
    max_tokens: 1024,
    messages: [
      {
        role: "user",
        content: `${SEARCH_PROMPT}\n\nEstimate nutrition for: "${query}"`,
      },
    ],
  });

  const content = response.content[0];
  if (content.type !== "text") {
    throw new Error("Unexpected response format from Claude");
  }

  let jsonText = content.text.trim();
  if (jsonText.startsWith("```")) {
    jsonText = jsonText
      .replace(/^```(?:json)?\s*\n?/, "")
      .replace(/\n?```\s*$/, "");
  }

  const parsed = JSON.parse(jsonText);
  return parsed.items as AnalyzedFood[];
}
