import { GoogleGenAI } from "@google/genai";
import { NextRequest, NextResponse } from "next/server";
import { safeMessage } from "@/lib/error-response";
import { sanitizeForPrompt } from "@/lib/sanitize";
import { voiceProcessSchema } from "@/lib/schemas/voice";

const SYSTEM_PROMPT = `You are a nutrition assistant for a health tracking app. You have two jobs:

1. FOOD LOGGING: When a user describes what they ate, parse it into structured meal data. Respond with type "log_meal".
2. NUTRITION QUERIES: When a user asks about their nutrition (e.g., "how much protein have I had?"), answer briefly. Respond with type "query_response".

Always respond in this exact JSON format:
{
  "type": "log_meal" | "query_response" | "clarification",
  "message": "A brief conversational response (1-2 sentences)",
  "meals": [
    {
      "name": "Food name",
      "calories": number,
      "protein": number (grams),
      "carbs": number (grams),
      "fat": number (grams),
      "fiber": number (grams),
      "saturatedFat": number (grams)
    }
  ],
  "mealType": "Breakfast" | "Lunch" | "Dinner" | "Snack"
}

Rules:
- For Indian foods, use accurate calorie estimates (dal ~150cal/serving, roti ~120cal, rice ~200cal/cup)
- Auto-detect meal type from time context or food type if not specified
- For queries, set meals to [] and mealType to null
- Be conversational but brief
- ONLY output the JSON, no markdown or extra text`;

export async function POST(req: NextRequest) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: "GEMINI_API_KEY not configured" },
      { status: 500 }
    );
  }

  const json = await req.json().catch(() => null);
  const parsed = voiceProcessSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }
  const { text } = parsed.data;
  if (!text || typeof text !== "string") {
    return NextResponse.json({ error: "Missing text" }, { status: 400 });
  }

  try {
    const ai = new GoogleGenAI({ apiKey });

    const hour = new Date().getHours();
    const timeContext =
      hour < 10 ? "morning (likely breakfast)" :
      hour < 14 ? "midday (likely lunch)" :
      hour < 17 ? "afternoon (likely snack)" :
      "evening (likely dinner)";

    const response = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents: `Current time context: ${timeContext}\n\nUser said: "${sanitizeForPrompt(text)}"`,
      config: {
        systemInstruction: SYSTEM_PROMPT,
        temperature: 0.3,
      },
    });

    const responseText = response.text?.trim() || "";

    let parsed;
    try {
      const jsonStr = responseText.replace(/^```json\n?/, "").replace(/\n?```$/, "");
      parsed = JSON.parse(jsonStr);
    } catch {
      parsed = {
        type: "clarification",
        message: responseText || "I didn't quite get that. Could you describe what you ate?",
        meals: [],
        mealType: null,
      };
    }

    return NextResponse.json(parsed);
  } catch (e: unknown) {
    console.error("Gemini API error:", e);
    return NextResponse.json(
      { error: safeMessage(e, "Failed to process with Gemini") },
      { status: 500 }
    );
  }
}
