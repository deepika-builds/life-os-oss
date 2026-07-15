import { Client } from "@notionhq/client";
import type {
  PageObjectResponse,
  QueryDatabaseResponse,
} from "@notionhq/client/build/src/api-endpoints";
import type {
  FoodItem,
  DailyNutritionLog,
  HealthProfile,
  NutrientValues,
  PushSubscriptionRecord,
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
  // Intentionally NOT `!`-asserted: push notifications are optional. Every
  // function below reads this directly and degrades gracefully when it's
  // unset (see the "Push Subscriptions" section).
  pushSubscriptions: process.env.NOTION_PUSH_SUBSCRIPTIONS_DB,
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

// Read a comma-joined rich-text property as a string[]. Life-OS has no
// multi-select read/write helper, so array profile fields (cuisines,
// avoidFoods) are stored as a single rich-text "a, b, c". Returns undefined
// when the column is absent/empty so absence is distinguishable from [].
function getList(props: Props, name: string): string[] | undefined {
  const items = getText(props, name)
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return items.length ? items : undefined;
}

function nutrientsFromProps(props: Props): NutrientValues {
  const n = emptyNutrients();
  for (const key of NUTRIENT_KEYS) {
    const propName = NUTRIENT_PROP_NAMES[key];
    (n as unknown as Record<string, number>)[key] = getNumber(props, propName);
  }
  return n;
}

// Build Notion number properties for all nutrients. Keys stripped upstream
// (the log route deletes zero micronutrients, P3-1) must be SKIPPED, not sent
// as `{ number: undefined }` — Notion rejects that with a validation_error,
// which 500'd every quick-log whose item had a zero micronutrient.
function nutrientProperties(
  nutrients: NutrientValues
): Record<string, { number: number }> {
  const result: Record<string, { number: number }> = {};
  for (const key of NUTRIENT_KEYS) {
    const value = (nutrients as unknown as Record<string, number | undefined>)[key];
    if (value === undefined) continue;
    result[NUTRIENT_PROP_NAMES[key]] = { number: value };
  }
  return result;
}

// ── Food Library ──────────────────────────────────────────
export async function getFoodLibrary(): Promise<FoodItem[]> {
  const cached = await cacheGet<FoodItem[]>("food-library");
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

  await cacheSet("food-library", items, 5 * 60_000); // 5 min TTL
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

  await cacheInvalidate("food-library");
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

  await invalidateNutritionForDate(log.date);
  return page.id;
}

// Scope cache eviction to just the date that was written:
//   - the exact `nutrition:<date>` key (today's snapshot)
//   - any `nutrition-range:<start>:<end>` key whose window covers that date
// `nutrition:` keys are ISO YYYY-MM-DD, so lexicographic comparison equals
// chronological comparison. Avoids the old broad `cacheInvalidate("nutrition:")`
// that blew every date's cache (incl. unrelated dates) on any single write.
async function invalidateNutritionForDate(date: string): Promise<void> {
  await cacheInvalidate(`nutrition:${date}`);
  await cacheInvalidateMatch((key) => {
    if (!key.startsWith("nutrition-range:")) return false;
    const [, start, end] = key.split(":");
    if (!start || !end) return false;
    return date >= start && date <= end;
  });
}

// ── Query Today's Nutrition ───────────────────────────────
export async function getTodayNutrition(
  date: string
): Promise<DailyNutritionLog[]> {
  const cacheKey = `nutrition:${date}`;
  const cached = await cacheGet<DailyNutritionLog[]>(cacheKey);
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

  await cacheSet(cacheKey, logs, 30_000); // 30s TTL
  return logs;
}

// ── Range Query (last N days) ─────────────────────────────
export async function getNutritionRange(
  startDate: string,
  endDate: string
): Promise<DailyNutritionLog[]> {
  const cacheKey = `nutrition-range:${startDate}:${endDate}`;
  const cached = await cacheGet<DailyNutritionLog[]>(cacheKey);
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

  await cacheSet(cacheKey, logs, 60_000);
  return logs;
}

// ── Health Profile ────────────────────────────────────────
export async function getHealthProfile(): Promise<HealthProfile | null> {
  const cached = await cacheGet<HealthProfile>("health-profile");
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
    // Self-hosters can add an "Expected Meals" number column to override the
    // default. getNumber returns 0 when the column is absent; 0 is falsy so
    // we fall back to 3. If a user deliberately sets it to 0 (fasting day
    // profile), computeDayClose treats expectedMeals 0 as always-met anyway.
    expectedMeals: getNumber(p, "Expected Meals") || 3,
    // Profile / identity (Plan 6). Self-hosters add optional rich-text columns
    // "Name" / "Diet Pattern" / "Units" and comma-joined rich-text "Cuisines" /
    // "Avoid Foods". getText returns "" for a missing column; map "" → undefined
    // so deriveUserPrefs (Task 2) can tell absence from an empty string.
    name: getText(p, "Name") || undefined,
    dietPattern: getText(p, "Diet Pattern") || undefined,
    units:
      getText(p, "Units") === "imperial"
        ? "imperial"
        : getText(p, "Units") === "metric"
          ? "metric"
          : undefined,
    cuisines: getList(p, "Cuisines"),
    avoidFoods: getList(p, "Avoid Foods"),
  };

  await cacheSet("health-profile", profile, 10 * 60_000); // 10 min TTL
  return profile;
}

// ── Push Subscriptions ────────────────────────────────────
// Optional feature (see DB.pushSubscriptions above): self-hosters who haven't
// added a "Push Subscriptions" Notion DB + NOTION_PUSH_SUBSCRIPTIONS_DB simply
// don't get push notifications — reads return [] and writes throw a clear,
// catchable error rather than crashing (mirrors how lib/rate-limit.ts treats
// an unconfigured Upstash). "Endpoint" is the DB's TITLE property (it's the
// natural key — a browser mints one endpoint per subscription and keeps
// reusing it), so a rich_text write to it would be rejected by Notion; the
// same lesson as Health Profile's "Name" title property. `createdAt` has no
// dedicated column — it's read from Notion's own `created_time` page field,
// which is set once at creation and never touched by the update path.

function notConfiguredError(): Error {
  return new Error(
    "Push subscriptions are not configured: set NOTION_PUSH_SUBSCRIPTIONS_DB " +
      "(and create the matching Notion database) to enable push notifications."
  );
}

/**
 * Builds the Notion properties payload for a push-subscription upsert. Pure —
 * exported for unit testing. Used for both create and update: a resubscribe
 * under the same endpoint can carry refreshed encryption keys, so p256dh/auth
 * are always overwritten too.
 */
export function buildPushSubscriptionProperties(
  sub: Pick<PushSubscriptionRecord, "endpoint" | "p256dh" | "auth">
): Record<string, unknown> {
  return {
    Endpoint: { title: [{ text: { content: sub.endpoint } }] },
    P256dh: { rich_text: [{ text: { content: sub.p256dh } }] },
    Auth: { rich_text: [{ text: { content: sub.auth } }] },
  };
}

/**
 * Parses a Notion page from the Push Subscriptions DB into the domain type.
 * Pure — exported for unit testing. `sentKinds` is stored as a JSON array in
 * a rich-text column; malformed/absent JSON parses to `[]` rather than
 * throwing, so one corrupt row can't take down the whole read.
 */
export function parsePushSubscriptionRecord(page: {
  id: string;
  created_time: string;
  properties: Props;
}): PushSubscriptionRecord {
  const p = page.properties;
  let sentKinds: string[] = [];
  const rawKinds = getText(p, "Sent Kinds");
  if (rawKinds) {
    try {
      const parsed = JSON.parse(rawKinds);
      if (Array.isArray(parsed)) sentKinds = parsed;
    } catch {
      sentKinds = [];
    }
  }

  return {
    id: page.id,
    endpoint: getText(p, "Endpoint"),
    p256dh: getText(p, "P256dh"),
    auth: getText(p, "Auth"),
    createdAt: page.created_time,
    sentDate: getText(p, "Sent Date") || null,
    sentKinds,
  };
}

export async function getPushSubscriptions(): Promise<PushSubscriptionRecord[]> {
  if (!DB.pushSubscriptions) return [];

  const records: PushSubscriptionRecord[] = [];
  let cursor: string | undefined = undefined;
  let hasMore = true;

  while (hasMore) {
    const response: QueryDatabaseResponse = await notion.databases.query({
      database_id: DB.pushSubscriptions,
      start_cursor: cursor,
      page_size: 100,
    });

    for (const page of response.results) {
      if (!("properties" in page) || !("created_time" in page)) continue;
      records.push(
        parsePushSubscriptionRecord(
          page as { id: string; created_time: string; properties: Props }
        )
      );
    }

    hasMore = response.has_more;
    cursor = response.next_cursor ?? undefined;
  }

  return records;
}

/** Finds the existing page for `endpoint`, if any (title-property equality). */
async function findPushSubscriptionPage(
  dbId: string,
  endpoint: string
): Promise<{ id: string } | null> {
  const response = await notion.databases.query({
    database_id: dbId,
    filter: { property: "Endpoint", title: { equals: endpoint } },
    page_size: 1,
  });
  const page = response.results[0];
  return page ? { id: page.id } : null;
}

export async function savePushSubscription(
  sub: Pick<PushSubscriptionRecord, "endpoint" | "p256dh" | "auth">
): Promise<string> {
  if (!DB.pushSubscriptions) throw notConfiguredError();

  const properties = buildPushSubscriptionProperties(sub);
  const existing = await findPushSubscriptionPage(DB.pushSubscriptions, sub.endpoint);

  if (existing) {
    await notion.pages.update({
      page_id: existing.id,
      properties: properties as Record<string, never>,
    });
    return existing.id;
  }

  const page = await notion.pages.create({
    parent: { database_id: DB.pushSubscriptions },
    properties: properties as Record<string, never>,
  });
  return page.id;
}

export async function deletePushSubscription(endpoint: string): Promise<void> {
  if (!DB.pushSubscriptions) throw notConfiguredError();

  const existing = await findPushSubscriptionPage(DB.pushSubscriptions, endpoint);
  if (!existing) return;
  await notion.pages.update({ page_id: existing.id, archived: true });
}

export async function markNudgesSent(
  id: string,
  date: string,
  kinds: string[]
): Promise<void> {
  if (!DB.pushSubscriptions) throw notConfiguredError();

  const properties: Record<string, unknown> = {
    "Sent Date": { rich_text: [{ text: { content: date } }] },
    "Sent Kinds": { rich_text: [{ text: { content: JSON.stringify(kinds) } }] },
  };
  await notion.pages.update({
    page_id: id,
    properties: properties as Record<string, never>,
  });
}
