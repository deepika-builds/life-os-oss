import { Client } from "@notionhq/client";
import type {
  PageObjectResponse,
  QueryDatabaseResponse,
} from "@notionhq/client/build/src/api-endpoints";
import type {
  FoodItem,
  DailyNutritionLog,
  MealLogItem,
  HealthProfile,
  NutrientValues,
} from "./types";
import { NUTRIENT_KEYS, emptyNutrients } from "./constants";
import { cacheGet, cacheSet, cacheInvalidate, cacheInvalidateMatch } from "./cache";

// ── Client ────────────────────────────────────────────────
const notion = new Client({ auth: process.env.NOTION_TOKEN });

const DB = {
  foodLibrary: process.env.NOTION_FOOD_LIBRARY_DB!,
  mealLogItems: process.env.NOTION_MEAL_LOG_ITEMS_DB!,
  dailyNutritionLog: process.env.NOTION_DAILY_NUTRITION_LOG_DB!,
  healthProfile: process.env.NOTION_HEALTH_PROFILE_DB!,
};

// ── Property name mapping ─────────────────────────────────
// Maps our camelCase keys to the exact Notion property names
const NUTRIENT_PROP_NAMES: Record<string, string> = {
  calories: "Calories",
  protein: "Protein",
  carbs: "Carbs",
  fat: "Fat",
  fiber: "Fiber",
  sugar: "Sugar",
  saturatedFat: "Saturated Fat",
  iron: "Iron",
  zinc: "Zinc",
  magnesium: "Magnesium",
  calcium: "Calcium",
  b12: "B12",
  vitaminD: "Vitamin D",
  folate: "Folate",
  potassium: "Potassium",
  sodium: "Sodium",
};

// ── Helpers ───────────────────────────────────────────────
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Props = Record<string, any>;

function getNumber(props: Props, name: string): number {
  const p = props[name];
  if (p?.type === "number" && p.number !== null) return p.number;
  return 0;
}

function getText(props: Props, name: string): string {
  const p = props[name];
  if (p?.type === "title") return p.title.map((t: { plain_text: string }) => t.plain_text).join("");
  if (p?.type === "rich_text") return p.rich_text.map((t: { plain_text: string }) => t.plain_text).join("");
  return "";
}

function getSelect(props: Props, name: string): string {
  const p = props[name];
  if (p?.type === "select" && p.select) return p.select.name;
  return "";
}

function nutrientsFromProps(props: Props): NutrientValues {
  const n = emptyNutrients();
  for (const key of NUTRIENT_KEYS) {
    const propName = NUTRIENT_PROP_NAMES[key];
    (n as unknown as Record<string, number>)[key] = getNumber(props, propName);
  }
  return n;
}

// Build Notion number properties for all nutrients
function nutrientProperties(
  nutrients: NutrientValues
): Record<string, { number: number }> {
  const result: Record<string, { number: number }> = {};
  for (const key of NUTRIENT_KEYS) {
    const propName = NUTRIENT_PROP_NAMES[key];
    result[propName] = { number: (nutrients as unknown as Record<string, number>)[key] };
  }
  return result;
}

// ── Food Library ──────────────────────────────────────────
export async function getFoodLibrary(): Promise<FoodItem[]> {
  const cached = cacheGet<FoodItem[]>("food-library");
  if (cached) return cached;

  const items: FoodItem[] = [];
  let cursor: string | undefined = undefined;
  let hasMore = true;

  while (hasMore) {
    const response: QueryDatabaseResponse = await notion.databases.query({
      database_id: DB.foodLibrary,
      start_cursor: cursor,
      page_size: 100,
    });

    for (const page of response.results) {
      if (!("properties" in page)) continue;
      const p = page.properties;
      items.push({
        id: page.id,
        name: getText(p, "Name"),
        category: getSelect(p, "Category") as FoodItem["category"],
        cuisine: getSelect(p, "Cuisine") as FoodItem["cuisine"],
        servingSize: getNumber(p, "Serving Size (g/ml)"),
        customPortion: getText(p, "Custom Portion"),
        nutrients: nutrientsFromProps(p),
        frequency: getSelect(p, "Frequency") as FoodItem["frequency"],
        source: getSelect(p, "Source") as FoodItem["source"],
        brand: getText(p, "Brand") || undefined,
        notes: getText(p, "Notes") || undefined,
      });
    }

    hasMore = response.has_more;
    cursor = response.next_cursor ?? undefined;
  }

  cacheSet("food-library", items, 5 * 60_000); // 5 min TTL
  return items;
}

export async function createFoodItem(
  item: Omit<FoodItem, "id">
): Promise<string> {
  const properties: Record<string, unknown> = {
    Name: { title: [{ text: { content: item.name } }] },
    Category: { select: { name: item.category } },
    Cuisine: { select: { name: item.cuisine } },
    "Serving Size (g/ml)": { number: item.servingSize },
    "Custom Portion": { rich_text: [{ text: { content: item.customPortion } }] },
    Frequency: { select: { name: item.frequency } },
    Source: { select: { name: item.source } },
    ...nutrientProperties(item.nutrients),
  };
  if (item.brand) {
    properties["Brand"] = { rich_text: [{ text: { content: item.brand } }] };
  }
  if (item.notes) {
    properties["Notes"] = { rich_text: [{ text: { content: item.notes } }] };
  }

  const page = await notion.pages.create({
    parent: { database_id: DB.foodLibrary },
    properties: properties as Record<string, never>,
  });

  cacheInvalidate("food-library");
  return page.id;
}

// ── Daily Nutrition Log ───────────────────────────────────
export async function createDailyLog(
  log: Omit<DailyNutritionLog, "id" | "items">
): Promise<string> {
  const properties: Record<string, unknown> = {
    Name: { title: [{ text: { content: log.name || `${log.mealType}` } }] },
    Date: { date: { start: log.date } },
    "Meal Type": { select: { name: log.mealType } },
    "Input Method": { select: { name: log.inputMethod } },
    ...nutrientProperties(log.nutrients),
  };

  if (log.hungerLevel !== undefined) {
    properties["Hunger Level"] = { number: log.hungerLevel };
  }
  if (log.notes) {
    properties["Notes"] = { rich_text: [{ text: { content: log.notes } }] };
  }

  const page = await notion.pages.create({
    parent: { database_id: DB.dailyNutritionLog },
    properties: properties as Record<string, never>,
  });

  invalidateNutritionForDate(log.date);
  return page.id;
}

// Scope cache eviction to just the date that was written:
//   - the exact `nutrition:<date>` key (today's snapshot)
//   - any `nutrition-range:<start>:<end>` key whose window covers that date
// `nutrition:` keys are ISO YYYY-MM-DD, so lexicographic comparison equals
// chronological comparison. Avoids the old broad `cacheInvalidate("nutrition:")`
// that blew every date's cache (incl. unrelated dates) on any single write.
function invalidateNutritionForDate(date: string): void {
  cacheInvalidate(`nutrition:${date}`);
  cacheInvalidateMatch((key) => {
    if (!key.startsWith("nutrition-range:")) return false;
    const [, start, end] = key.split(":");
    if (!start || !end) return false;
    return date >= start && date <= end;
  });
}

// ── Meal Log Items ────────────────────────────────────────
export async function createMealLogItem(
  item: Omit<MealLogItem, "id" | "foodItem">
): Promise<string> {
  const properties: Record<string, unknown> = {
    "Daily Log": { relation: [{ id: item.parentLogId }] },
    Quantity: { number: item.quantity },
    "Portion Description": {
      rich_text: [{ text: { content: item.portionDescription } }],
    },
    ...nutrientProperties(item.nutrients),
  };

  // Only add Food Item relation when foodItemId is truthy
  if (item.foodItemId) {
    properties["Food Item"] = { relation: [{ id: item.foodItemId }] };
  }

  const page = await notion.pages.create({
    parent: { database_id: DB.mealLogItems },
    properties: properties as Record<string, never>,
  });

  return page.id;
}

// ── Query Today's Nutrition ───────────────────────────────
export async function getTodayNutrition(
  date: string
): Promise<DailyNutritionLog[]> {
  const cacheKey = `nutrition:${date}`;
  const cached = cacheGet<DailyNutritionLog[]>(cacheKey);
  if (cached) return cached;

  const response = await notion.databases.query({
    database_id: DB.dailyNutritionLog,
    filter: {
      property: "Date",
      date: { equals: date },
    },
    sorts: [{ property: "Date", direction: "ascending" }],
  });

  const logs: DailyNutritionLog[] = [];
  for (const page of response.results) {
    if (!("properties" in page)) continue;
    const p = page.properties;
    logs.push({
      id: page.id,
      date,
      name: getText(p, "Name") || undefined,
      mealType: getSelect(p, "Meal Type") as DailyNutritionLog["mealType"],
      inputMethod: getSelect(p, "Input Method") as DailyNutritionLog["inputMethod"],
      nutrients: nutrientsFromProps(p),
      hungerLevel: (getNumber(p, "Hunger Level") || undefined) as
        | 1 | 2 | 3 | 4 | 5
        | undefined,
      notes: getText(p, "Notes") || undefined,
    });
  }

  cacheSet(cacheKey, logs, 30_000); // 30s TTL
  return logs;
}

// ── Range Query (last N days) ─────────────────────────────
export async function getNutritionRange(
  startDate: string,
  endDate: string
): Promise<DailyNutritionLog[]> {
  const cacheKey = `nutrition-range:${startDate}:${endDate}`;
  const cached = cacheGet<DailyNutritionLog[]>(cacheKey);
  if (cached) return cached;

  const response = await notion.databases.query({
    database_id: DB.dailyNutritionLog,
    filter: {
      and: [
        { property: "Date", date: { on_or_after: startDate } },
        { property: "Date", date: { on_or_before: endDate } },
      ],
    },
    sorts: [{ property: "Date", direction: "descending" }],
    page_size: 100,
  });

  const logs: DailyNutritionLog[] = [];
  for (const page of response.results) {
    if (!("properties" in page)) continue;
    const p = page.properties;
    const dateProp = p["Date"];
    const date =
      dateProp && "date" in dateProp && dateProp.date && "start" in dateProp.date
        ? (dateProp.date.start as string)
        : startDate;
    logs.push({
      id: page.id,
      date,
      name: getText(p, "Name") || undefined,
      mealType: getSelect(p, "Meal Type") as DailyNutritionLog["mealType"],
      inputMethod: getSelect(p, "Input Method") as DailyNutritionLog["inputMethod"],
      nutrients: nutrientsFromProps(p),
      hungerLevel: (getNumber(p, "Hunger Level") || undefined) as
        | 1 | 2 | 3 | 4 | 5
        | undefined,
      notes: getText(p, "Notes") || undefined,
    });
  }

  cacheSet(cacheKey, logs, 60_000);
  return logs;
}

// ── Health Profile ────────────────────────────────────────
export async function getHealthProfile(): Promise<HealthProfile | null> {
  const cached = cacheGet<HealthProfile>("health-profile");
  if (cached) return cached;

  const response = await notion.databases.query({
    database_id: DB.healthProfile,
    page_size: 1,
  });

  if (response.results.length === 0) return null;
  const page = response.results[0];
  if (!("properties" in page)) return null;

  const p = page.properties;
  const profile: HealthProfile = {
    id: page.id,
    weight: getNumber(p, "Weight (kg)"),
    height: getNumber(p, "Height (cm)"),
    age: getNumber(p, "Age"),
    bodyFatPercent: getNumber(p, "Body Fat %"),
    muscleMass: getNumber(p, "Muscle Mass (kg)"),
    bmr: getNumber(p, "BMR"),
    tdee: getNumber(p, "TDEE"),
    calorieTarget: getNumber(p, "Calorie Target"),
    proteinTarget: getNumber(p, "Protein Target (g)"),
    satFatLimit: getNumber(p, "Sat Fat Limit (g)"),
    stepGoal: getNumber(p, "Step Goal"),
    targetWeight: getNumber(p, "Target Weight (kg)"),
    targetBodyFatPercent: getNumber(p, "Target Body Fat %"),
  };

  cacheSet("health-profile", profile, 10 * 60_000); // 10 min TTL
  return profile;
}
