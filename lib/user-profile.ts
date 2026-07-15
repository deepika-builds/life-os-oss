// Derives the voice/persona preferences the app uses from a per-user
// HealthProfile. This is the migration seam that replaces the formerly
// hardcoded identity (`lib/voice-context/user-preferences.ts`): when a profile
// has no identity/diet set, GENERIC defaults apply (no personal name), so the
// app is multi-tenant- and OSS-ready.

import type { HealthProfile } from "@/lib/types";

export interface UserPreferences {
  name: string;
  shortName: string;
  diet: {
    vegetarian: boolean;
    eatsEggs: boolean;
    eatsDairy: boolean;
    eatsFish: boolean;
    eatsMeat: boolean;
  };
  cuisinePreference: string[];
  avoid: string[];
}

// Substring patterns a food name is matched against to detect diet violations.
// Ported from the old isFoodAllowed; kept as module constants so both the
// derivation and the checker share one source.
const MEAT_WORDS = [
  "chicken", "mutton", "lamb", "beef", "pork", "bacon", "ham",
  "turkey", "duck", "goat", "salami", "sausage", "pepperoni",
];
const FISH_WORDS = ["fish", "prawn", "shrimp", "salmon", "tuna", "crab", "lobster", "anchov"];
const EGG_WORDS = ["egg", "omelet"];
const DAIRY_WORDS = ["milk", "cheese", "yogurt", "yoghurt", "curd", "paneer", "ghee", "butter", "cream"];

// Neutral, truthy fallback so greetings read "Good evening, there" rather than
// leaking a specific person's name. shortName stays empty when there's no real
// profile name, so avatars fall back to a neutral glyph.
const DEFAULT_NAME = "there";

/**
 * Map a free-text dietary pattern to diet flags (case-insensitive `contains`).
 * - "vegan"        → no meat/fish/eggs/dairy (vegetarian true)
 * - "vegetarian"   → no meat/fish; eggs+dairy default true (lacto-ovo) unless
 *                    "no egg"/"no dairy" appear
 * - "pescatarian"  → fish yes, meat no; eggs+dairy true
 * - else/empty     → omnivore: all true (no restrictions — generic default)
 */
function dietFromPattern(pattern: string | undefined): UserPreferences["diet"] {
  const p = (pattern ?? "").toLowerCase();

  if (p.includes("vegan")) {
    return { vegetarian: true, eatsEggs: false, eatsDairy: false, eatsFish: false, eatsMeat: false };
  }
  if (p.includes("vegetarian")) {
    return {
      vegetarian: true,
      eatsEggs: !p.includes("no egg"),
      eatsDairy: !p.includes("no dairy"),
      eatsFish: false,
      eatsMeat: false,
    };
  }
  if (p.includes("pescatarian")) {
    return { vegetarian: false, eatsEggs: true, eatsDairy: true, eatsFish: true, eatsMeat: false };
  }
  // Omnivore / unrecognized / empty → no restrictions.
  return { vegetarian: false, eatsEggs: true, eatsDairy: true, eatsFish: true, eatsMeat: true };
}

/** Derive the voice/persona preferences from a profile (or generic defaults). */
export function deriveUserPrefs(profile: HealthProfile | null): UserPreferences {
  const realName = profile?.name?.trim();
  const name = realName || DEFAULT_NAME;
  const shortName = realName ? realName.charAt(0).toUpperCase() : "";

  return {
    name,
    shortName,
    diet: dietFromPattern(profile?.dietPattern),
    cuisinePreference: profile?.cuisines ?? [],
    avoid: profile?.avoidFoods ?? [],
  };
}

/** True if a food's name doesn't violate the user's diet or avoid list. */
export function isFoodAllowed(foodName: string, prefs: UserPreferences): boolean {
  const n = foodName.toLowerCase();
  const { diet } = prefs;

  if (!diet.eatsMeat && MEAT_WORDS.some((w) => n.includes(w))) return false;
  if (!diet.eatsFish && FISH_WORDS.some((w) => n.includes(w))) return false;
  if (!diet.eatsEggs && EGG_WORDS.some((w) => n.includes(w))) return false;
  if (!diet.eatsDairy && DAIRY_WORDS.some((w) => n.includes(w))) return false;

  if (prefs.avoid.some((a) => a && n.includes(a.toLowerCase()))) return false;

  return true;
}

/** Short human-readable summary of the diet, for the voice system prompt. */
export function dietSummary(prefs: UserPreferences): string {
  const { diet, cuisinePreference, avoid } = prefs;
  const parts: string[] = [];

  if (diet.vegetarian) {
    if (!diet.eatsEggs && !diet.eatsDairy) {
      parts.push("vegan (no meat, fish, eggs, or dairy)");
    } else {
      parts.push("vegetarian (no chicken, no meat, no fish)");
      if (diet.eatsEggs) parts.push("eats eggs");
      if (diet.eatsDairy) parts.push("eats dairy");
    }
  } else if (diet.eatsFish && !diet.eatsMeat) {
    parts.push("pescatarian (eats fish, no other meat)");
  } else if (!diet.eatsMeat && !diet.eatsFish) {
    parts.push("no meat or fish");
  }
  // else: omnivore — no dietary-restriction line.

  if (cuisinePreference.length) parts.push(`prefers ${cuisinePreference.join(" / ")}`);
  if (avoid.length) parts.push(`avoid: ${avoid.join(", ")}`);
  return parts.join("; ");
}
