import { z } from "zod";

export class ParseRateLimitError extends Error {
  constructor() {
    super("Gemini rate limit");
    this.name = "ParseRateLimitError";
  }
}

export const ParsedItemsSchema = z.object({
  items: z
    .array(
      z.object({
        food: z.string().min(1).max(120),
        qty: z.number().positive().max(50).default(1),
        unit: z.string().optional(),
      })
    )
    .max(12),
});

export type ParsedFoodItem = z.infer<typeof ParsedItemsSchema>["items"][number];

const PROMPT = `Extract the foods from this meal description. Return ONLY JSON:
{"items":[{"food":"<dish name, singular, lowercase>","qty":<number>,"unit":"<optional: katori/roti/cup/piece/glass/tbsp>"}]}
Rules: split combined dishes ("dal rice" stays one dish only if it's a named dish), expand number words ("two"→2), qty defaults to 1, ignore non-food chatter.`;

/** Cheap-model utterance → structured items. Gemini Flash; ~instant, fractions of a paisa. */
export async function parseFoodText(text: string): Promise<ParsedFoodItem[]> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("GEMINI_API_KEY is not configured");
  const model = process.env.GEMINI_PARSE_MODEL ?? "gemini-2.5-flash";
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: [{ parts: [{ text: `${PROMPT}\n\nDescription: "${text}"` }] }],
        generationConfig: { responseMimeType: "application/json", temperature: 0, maxOutputTokens: 1024 },
      }),
    }
  );
  if (!res.ok) {
    if (res.status === 429) throw new ParseRateLimitError();
    throw new Error(`Gemini parse failed: HTTP ${res.status}`);
  }
  const data = await res.json();
  const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (typeof raw !== "string") throw new Error("Gemini parse: empty response");
  return ParsedItemsSchema.parse(JSON.parse(raw)).items;
}
