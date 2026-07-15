// ── Nutrition ──────────────────────────────────────────────
export interface NutrientValues {
  calories: number; protein: number; carbs: number; fat: number;
  fiber: number; sugar: number; saturatedFat: number;
  iron: number; zinc: number; magnesium: number; calcium: number;
  b12: number; vitaminD: number; folate: number; potassium: number; sodium: number;
}

export interface FoodItem {
  id: string; name: string;
  category: "Breakfast" | "Lunch" | "Dinner" | "Snack" | "Beverage";
  cuisine: "South Indian" | "Andhra" | "North Indian" | "Continental" | "Other";
  servingSize: number; customPortion: string;
  nutrients: NutrientValues;
  frequency: "Daily Staple" | "Regular" | "Occasional";
  source: "Home-cooked" | "Restaurant" | "Packaged";
  brand?: string; notes?: string;
}

export interface MealLogItem {
  id: string; parentLogId: string; foodItemId: string;
  foodItem?: FoodItem; quantity: number; portionDescription: string;
  nutrients: NutrientValues;
}

export interface DailyNutritionLog {
  id: string; date: string; name?: string;
  mealType: "Breakfast" | "Mid Morning Snack" | "Lunch" | "Dinner" | "Evening Snack" | "Snack" | "Supplement";
  inputMethod: "Voice" | "Image" | "Quick Log" | "Manual";
  nutrients: NutrientValues; hungerLevel?: 1 | 2 | 3 | 4 | 5;
  notes?: string; items?: MealLogItem[];
}

export interface DailyTotals {
  date: string; nutrients: NutrientValues; meals: DailyNutritionLog[];
  targets: NutrientValues; remaining: NutrientValues;
}

export interface HealthProfile {
  id: string; weight: number; height: number; age: number;
  bodyFatPercent: number; muscleMass: number; bmr: number; tdee: number;
  calorieTarget: number; proteinTarget: number; satFatLimit: number;
  stepGoal: number; targetWeight: number; targetBodyFatPercent: number;
  /** How many meal logs constitute a "complete" food day for the day-close tick.
   *  Self-hosters can add an "Expected Meals" number column to their Notion
   *  Health Profile DB to override the default of 3. */
  expectedMeals: number;
  // ── Profile / identity (Plan 6) ──────────────────────────────────────────
  // All optional so no construction site breaks and self-hosters without the
  // columns default cleanly (deriveUserPrefs supplies generic fallbacks).
  /** Display name — replaces the formerly hardcoded identity. */
  name?: string;
  /** Free-text dietary pattern, e.g. "Vegetarian + eggs", "Vegan", "Omnivore".
   *  deriveUserPrefs maps known patterns to diet flags. */
  dietPattern?: string;
  /** Preferred cuisines (was USER_PREFS.cuisinePreference). */
  cuisines?: string[];
  /** Foods to avoid, matched as substrings by isFoodAllowed. */
  avoidFoods?: string[];
  /** Display units; defaults to "metric" when unset. */
  units?: "metric" | "imperial";
}

// ── Weight log ─────────────────────────────────────────────
/** One dated weight measurement. One entry per date (upsert-on-date). */
export interface WeightEntry {
  id: string;
  /** YYYY-MM-DD local date the measurement is for. */
  date: string;
  weightKg: number;
}

/** A named, reusable multi-item meal (frozen AnalyzedFood snapshots). */
export interface SavedMeal {
  id: string;
  name: string;
  items: AnalyzedFood[];
}

// ── Skin progress photos ──────────────────────────────────────
/**
 * One dated skin progress photo. `url` is a signed, short-lived (~1h) link
 * to the underlying blob — never persisted or cached (see lib/skin-photos.ts
 * module header for why). Re-fetch the list to get a fresh URL once one
 * expires; do not store this value.
 */
export interface SkinPhoto {
  id: string;
  /** YYYY-MM-DD local date the photo was taken. */
  date: string;
  url: string;
}

export interface AnalyzedFood {
  name: string; quantity: number; portionDescription: string; servingSize: number;
  nutrients: NutrientValues; confidence: "high" | "medium" | "low";
  matchedFoodId?: string;
  /** Where this result came from: user library, bundled food index, LLM estimate, or a scanned barcode. */
  source?: "library" | "index" | "estimate" | "barcode";
}

export interface FoodAnalysisResult {
  items: AnalyzedFood[]; rawInput: string; inputMethod: "Voice" | "Manual" | "Image";
}

export interface LogMealRequest {
  date: string; mealType: DailyNutritionLog["mealType"];
  inputMethod: DailyNutritionLog["inputMethod"];
  items: {
    foodItemId?: string; name: string; quantity: number;
    portionDescription: string; servingSize: number;
    nutrients: NutrientValues; saveToLibrary?: boolean;
  }[];
  hungerLevel?: 1 | 2 | 3 | 4 | 5; notes?: string;
}

export interface AnalyzeFoodRequest { text: string; inputMethod: "Voice" | "Manual"; }

// ── Weekly recap (Track 1b) ────────────────────────────────────
/**
 * One Monday-start week `[start, end]` digested across the five domains plus
 * weight. Built by the pure engine `buildWeekRecap` (lib/recap.ts). Every
 * domain is independently nullable — null means "no data in this window",
 * NEVER a fabricated zero (honesty rules in the week-recap design spec):
 * - `food`: null iff 0 days logged; averages are over LOGGED days only.
 * - `move`: null iff no fitness entries in the window.
 * - `mind`: null iff NO wellness entries in the window; entries without mood
 *   scores keep the domain non-null with `moodAvg: null, moodCount: 0`.
 * - `skin`: null iff zero skincare entries in the window; `routineDays`
 *   counts only days whose entry has AM or PM actually done (an entry with
 *   neither done keeps the domain non-null but does not count).
 * - `cycle`: null iff no usable cycle data; phase evaluated at
 *   `min(end, today)`.
 * - `weight`: null iff fewer than 2 entries in the window (a delta needs
 *   two points); `deltaKg` = last − first by date.
 */
export interface WeekRecap {
  /** Monday, YYYY-MM-DD. */
  start: string;
  /** Sunday (start + 6), YYYY-MM-DD. */
  end: string;
  food: {
    daysLogged: number;
    avgKcal: number;
    avgProtein: number;
    /**
     * Protein target passed through for "avg vs target" copy. Null only when
     * the engine is fed null `targets`; the /api/recap route always supplies
     * day-summary's fallback-inclusive targets (defaultTargets() overridden
     * by any profile values), so over the API this is always numeric.
     */
    proteinTarget: number | null;
  } | null;
  move: { totalSteps: number; daysWithData: number; workouts: number } | null;
  mind: { moodAvg: number | null; moodCount: number; topTags: string[] } | null;
  skin: { routineDays: number } | null;
  cycle: { phaseWord: string; phaseDay: number; periodDaysInWeek: number } | null;
  weight: { deltaKg: number; count: number } | null;
}

// ── Push notifications (Phase D) ──────────────────────────────
export interface PushSubscriptionRecord {
  id: string;
  /** Unique key for upsert/delete — the browser's push endpoint URL. */
  endpoint: string;
  /** Encryption keys from `PushSubscription.toJSON()`. */
  p256dh: string;
  auth: string;
  /** ISO date the subscription was first saved. */
  createdAt: string;
  /** Nudge-dedupe state: kinds sent on `sentDate` (one-day window). */
  sentDate: string | null;
  sentKinds: string[];
}
