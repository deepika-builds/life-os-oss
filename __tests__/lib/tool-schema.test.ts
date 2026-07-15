import { describe, it, expect } from "vitest";
import { TOOLS } from "@/lib/voice-context/tool-schema";
import { getGeminiTools } from "@/lib/voice-context/gemini-adapter";
import { getOpenAITools } from "@/lib/voice-context/openai-adapter";

describe("voice tool schema", () => {
  it("tool names are unique", () => {
    const names = TOOLS.map((t) => t.name);
    expect(new Set(names).size).toBe(names.length);
  });
  it("defines search_food_library with required query", () => {
    const t = TOOLS.find((t) => t.name === "search_food_library");
    expect(t).toBeDefined();
    expect(t!.parameters.required).toContain("query");
  });
  it("both adapters emit every tool", () => {
    expect(getOpenAITools()).toHaveLength(TOOLS.length);
    const gem = getGeminiTools();
    expect(gem[0].functionDeclarations).toHaveLength(TOOLS.length);
  });
});
