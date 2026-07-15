import { describe, it, expect } from "vitest";
import { buildSystemInstruction } from "@/lib/voice-context/session-context";

describe("voice persona", () => {
  const bare = buildSystemInstruction({ profile: null });

  it("has no gendered pronouns for the user", () => {
    expect(bare).not.toMatch(/\b(she|her|hers|herself|girl)\b/i);
  });
  it("hardcodes no personal dishes", () => {
    expect(bare).not.toMatch(/khichdi|paneer|dosa|kulfi|gulab jamun|biryani|sourdough/i);
  });
  it("briefs the model on all write tools + library search", () => {
    for (const t of ["search_food_library", "log_wellness", "log_workout", "log_cycle_event", "log_meal"]) {
      expect(bare).toContain(t);
    }
  });
  it("surfaces profile cuisines when set", () => {
    const withProfile = buildSystemInstruction({
      profile: { cuisines: ["Italian", "Thai"] } as never,
    });
    expect(withProfile).toContain("Italian");
  });
});
