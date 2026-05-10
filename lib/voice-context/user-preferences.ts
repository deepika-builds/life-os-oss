// Hardcoded user preferences for the voice coach. Edit here to update.
// Loaded into the system instruction at session start.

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

export const USER_PREFS: UserPreferences = {
  name: "Deepika",
  shortName: "D",
  diet: {
    vegetarian: true,
    eatsEggs: true,
    eatsDairy: true,
    eatsFish: false,
    eatsMeat: false,
  },
  cuisinePreference: ["South Indian", "Indian", "Asian", "Indian-Asian"],
  avoid: [],
};

export function dietSummary(p: UserPreferences = USER_PREFS): string {
  const parts: string[] = [];
  if (p.diet.vegetarian) parts.push("vegetarian (no chicken, no meat, no fish)");
  if (p.diet.eatsEggs) parts.push("eats eggs");
  if (p.diet.eatsDairy) parts.push("eats dairy");
  if (p.cuisinePreference.length)
    parts.push(`prefers ${p.cuisinePreference.join(" / ")}`);
  if (p.avoid.length) parts.push(`avoid: ${p.avoid.join(", ")}`);
  return parts.join("; ");
}

// True if a food's name suggests it violates the user's diet
export function isFoodAllowed(foodName: string, p: UserPreferences = USER_PREFS): boolean {
  const n = foodName.toLowerCase();
  if (p.diet.vegetarian) {
    const meatWords = [
      "chicken", "mutton", "lamb", "beef", "pork", "bacon", "ham",
      "turkey", "duck", "goat", "salami", "sausage", "pepperoni",
    ];
    const fishWords = ["fish", "prawn", "shrimp", "salmon", "tuna", "crab", "lobster", "anchov"];
    if (meatWords.some((w) => n.includes(w))) return false;
    if (!p.diet.eatsFish && fishWords.some((w) => n.includes(w))) return false;
  }
  if (!p.diet.eatsEggs && (n.includes("egg") || n.includes("omelet"))) return false;
  if (!p.diet.eatsDairy) {
    const dairyWords = ["milk", "cheese", "yogurt", "yoghurt", "curd", "paneer", "ghee", "butter", "cream"];
    if (dairyWords.some((w) => n.includes(w))) return false;
  }
  return true;
}
