/**
 * One-shot, idempotent migration: Notion (single user) -> Supabase (multi-tenant).
 *
 * Run with:
 *   TARGET_USER_ID=<uuid> npx tsx scripts/migrate-notion-to-supabase.ts
 *   # or: npx tsx scripts/migrate-notion-to-supabase.ts <uuid>
 *
 * Copies ALL of the current single user's Notion data into the live Supabase
 * Postgres schema (lib/db/schema.ts) under the given TARGET_USER_ID. It writes
 * with a service_role client so it can set an explicit user_id (service_role
 * bypasses RLS).
 *
 * Idempotent: every table is upserted on a natural key (or check-existence-then-
 * insert) so re-running does NOT duplicate rows. Safe to run repeatedly while
 * watching the per-table row-count summary it prints at the end.
 *
 * WHY it queries Notion directly instead of only calling the lib/*.ts readers:
 * several readers are recency/limit-capped (getCycleEntries(limit), getRecent*,
 * getWeekFitness, getNutritionRange's page_size:100) and there is no public
 * reader for meal_log_items at all. To migrate the FULL history we paginate the
 * Notion databases here, reusing the exact property names / parse shapes from
 * lib/notion.ts, lib/cycle.ts, lib/wellness.ts, lib/skincare.ts, lib/fitness.ts.
 *
 * DO NOT run this automatically. A human runs it once, after creating their
 * Supabase account, and watches the row counts.
 */

import dotenv from "dotenv";
dotenv.config({ path: ".env.local" });

import { Client } from "@notionhq/client";
import type {
  PageObjectResponse,
  QueryDatabaseResponse,
} from "@notionhq/client/build/src/api-endpoints";
import { createClient } from "@supabase/supabase-js";

import type { NutrientValues } from "../lib/types";
import { NUTRIENT_KEYS, emptyNutrients } from "../lib/constants";
import type { Workout, WorkoutType } from "../lib/fitness";

// ── Resolve & guard the target user id ─────────────────────────────────────
const TARGET_USER_ID = process.env.TARGET_USER_ID || process.argv[2];

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

if (!TARGET_USER_ID || !UUID_RE.test(TARGET_USER_ID)) {
  console.error(
    [
      "",
      "✗ Missing or invalid TARGET_USER_ID.",
      "",
      "  This script needs the Supabase auth user id to migrate data into.",
      "  Create your account first, copy the user's id (a UUID), then run:",
      "",
      "    TARGET_USER_ID=<uuid> npx tsx scripts/migrate-notion-to-supabase.ts",
      "",
      "  (or pass it as the first argument)",
      "",
    ].join("\n")
  );
  process.exit(1);
}

// ── Required env ───────────────────────────────────────────────────────────
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const NOTION_TOKEN = process.env.NOTION_TOKEN;

function requireEnv(name: string, value: string | undefined): string {
  if (!value) {
    console.error(`✗ Missing required env var: ${name} (check .env.local)`);
    process.exit(1);
  }
  return value;
}

const supabaseUrl = requireEnv("NEXT_PUBLIC_SUPABASE_URL", SUPABASE_URL);
const serviceRoleKey = requireEnv(
  "SUPABASE_SERVICE_ROLE_KEY",
  SERVICE_ROLE_KEY
);
requireEnv("NOTION_TOKEN", NOTION_TOKEN);

const DB = {
  foodLibrary: requireEnv(
    "NOTION_FOOD_LIBRARY_DB",
    process.env.NOTION_FOOD_LIBRARY_DB
  ),
  mealLogItems: requireEnv(
    "NOTION_MEAL_LOG_ITEMS_DB",
    process.env.NOTION_MEAL_LOG_ITEMS_DB
  ),
  dailyNutritionLog: requireEnv(
    "NOTION_DAILY_NUTRITION_LOG_DB",
    process.env.NOTION_DAILY_NUTRITION_LOG_DB
  ),
  healthProfile: requireEnv(
    "NOTION_HEALTH_PROFILE_DB",
    process.env.NOTION_HEALTH_PROFILE_DB
  ),
  cycleTracker: requireEnv(
    "NOTION_CYCLE_TRACKER_DB",
    process.env.NOTION_CYCLE_TRACKER_DB
  ),
  wellnessLog: requireEnv(
    "NOTION_WELLNESS_LOG_DB",
    process.env.NOTION_WELLNESS_LOG_DB
  ),
  skincareLog: requireEnv(
    "NOTION_SKINCARE_LOG_DB",
    process.env.NOTION_SKINCARE_LOG_DB
  ),
  fitnessLog: requireEnv(
    "NOTION_FITNESS_LOG_DB",
    process.env.NOTION_FITNESS_LOG_DB
  ),
};

// ── Clients ────────────────────────────────────────────────────────────────
const notion = new Client({ auth: NOTION_TOKEN });

// service_role client: no session persistence, bypasses RLS so we can write
// rows with an explicit user_id.
const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

// ── Notion property readers (mirror the lib/*.ts parse helpers) ────────────
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Props = Record<string, any>;

function getNumber(props: Props, name: string): number {
  const p = props[name];
  if (p?.type === "number" && p.number !== null) return p.number;
  return 0;
}

function getText(props: Props, name: string): string {
  const p = props[name];
  if (p?.type === "title")
    return p.title.map((t: { plain_text: string }) => t.plain_text).join("");
  if (p?.type === "rich_text")
    return p.rich_text
      .map((t: { plain_text: string }) => t.plain_text)
      .join("");
  return "";
}

function getSelect(props: Props, name: string): string {
  const p = props[name];
  if (p?.type === "select" && p.select) return p.select.name;
  return "";
}

function getDate(props: Props, name: string): string | null {
  const p = props[name];
  if (p?.type === "date" && p.date) return p.date.start;
  return null;
}

function getMultiSelect(props: Props, name: string): string[] {
  const p = props[name];
  if (p?.type === "multi_select")
    return p.multi_select.map((s: { name: string }) => s.name);
  return [];
}

function getCheckbox(props: Props, name: string): boolean {
  const p = props[name];
  if (p?.type === "checkbox") return p.checkbox;
  return false;
}

function getRelationIds(props: Props, name: string): string[] {
  const p = props[name];
  if (p?.type === "relation")
    return p.relation.map((r: { id: string }) => r.id);
  return [];
}

// Same nutrient property-name map as lib/notion.ts.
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

function nutrientsFromProps(props: Props): NutrientValues {
  const n = emptyNutrients();
  for (const key of NUTRIENT_KEYS) {
    (n as unknown as Record<string, number>)[key] = getNumber(
      props,
      NUTRIENT_PROP_NAMES[key]
    );
  }
  return n;
}

// ── Generic Notion pagination ──────────────────────────────────────────────
// Pulls EVERY page of a database (the lib readers cap page_size; we don't).
async function fetchAllPages(
  databaseId: string,
  sorts?: { property: string; direction: "ascending" | "descending" }[]
): Promise<PageObjectResponse[]> {
  const out: PageObjectResponse[] = [];
  let cursor: string | undefined = undefined;
  let hasMore = true;

  while (hasMore) {
    const response: QueryDatabaseResponse = await notion.databases.query({
      database_id: databaseId,
      start_cursor: cursor,
      page_size: 100,
      ...(sorts ? { sorts } : {}),
    });

    for (const page of response.results) {
      if ("properties" in page) out.push(page as PageObjectResponse);
    }

    hasMore = response.has_more;
    cursor = response.next_cursor ?? undefined;
  }

  return out;
}

// ── numeric helpers ────────────────────────────────────────────────────────
// Drizzle `numeric` columns map to JS strings over PostgREST; integers stay
// numbers. Send numerics as strings, ints as numbers. 0 is meaningful, so only
// collapse to null when Notion genuinely had nothing (handled at call sites).
function num(value: number | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  return String(value);
}

// ── Per-table counters for the final summary ───────────────────────────────
interface Counter {
  read: number;
  wrote: number;
}
const counts: Record<string, Counter> = {
  profiles: { read: 0, wrote: 0 },
  food_library: { read: 0, wrote: 0 },
  daily_nutrition_log: { read: 0, wrote: 0 },
  meal_log_items: { read: 0, wrote: 0 },
  health_profile: { read: 0, wrote: 0 },
  cycle_tracker: { read: 0, wrote: 0 },
  wellness_log: { read: 0, wrote: 0 },
  skincare_log: { read: 0, wrote: 0 },
  fitness_log: { read: 0, wrote: 0 },
};

function fail(table: string, error: unknown): never {
  console.error(`  ✗ ${table}: ${(error as Error).message ?? error}`);
  process.exit(1);
}

// ───────────────────────────────────────────────────────────────────────────
// profiles — ensure the row that owns all the FKs exists.
// Idempotent: onConflict=id does nothing if the profile already exists.
// ───────────────────────────────────────────────────────────────────────────
async function migrateProfile(): Promise<void> {
  console.log("→ profiles");
  counts.profiles.read = 1;

  const { error } = await supabase
    .from("profiles")
    .upsert({ id: TARGET_USER_ID }, { onConflict: "id", ignoreDuplicates: true });
  if (error) fail("profiles", error);

  // Confirm it exists (upsert with ignoreDuplicates returns no row on conflict).
  const { count, error: cErr } = await supabase
    .from("profiles")
    .select("id", { count: "exact", head: true })
    .eq("id", TARGET_USER_ID);
  if (cErr) fail("profiles", cErr);
  counts.profiles.wrote = count ?? 0;

  console.log(`  profiles row present for ${TARGET_USER_ID}`);
}

// ───────────────────────────────────────────────────────────────────────────
// food_library
// Natural key for idempotency: (user_id, name). Returns notionId -> supabaseId
// so meal_log_items can relink to the migrated food rows.
// ───────────────────────────────────────────────────────────────────────────
async function migrateFoodLibrary(): Promise<Map<string, string>> {
  console.log("→ food_library");
  const notionToSupabase = new Map<string, string>();

  const pages = await fetchAllPages(DB.foodLibrary);
  counts.food_library.read = pages.length;

  for (const page of pages) {
    const p = page.properties;
    const name = getText(p, "Name");
    if (!name) continue; // name is NOT NULL in the schema; skip unnamed rows.

    const row = {
      user_id: TARGET_USER_ID,
      name,
      category: getSelect(p, "Category") || null,
      cuisine: getSelect(p, "Cuisine") || null,
      serving_size: num(getNumber(p, "Serving Size (g/ml)")),
      custom_portion: getText(p, "Custom Portion") || null,
      nutrients: nutrientsFromProps(p),
      frequency: getSelect(p, "Frequency") || null,
      source: getSelect(p, "Source") || null,
      brand: getText(p, "Brand") || null,
      notes: getText(p, "Notes") || null,
    };

    // Upsert on (user_id, name). No DB unique constraint exists on that pair, so
    // emulate it: look up existing, update or insert.
    const { data: existing, error: selErr } = await supabase
      .from("food_library")
      .select("id")
      .eq("user_id", TARGET_USER_ID)
      .eq("name", name)
      .limit(1)
      .maybeSingle();
    if (selErr) fail("food_library", selErr);

    let supabaseId: string;
    if (existing) {
      const { error: updErr } = await supabase
        .from("food_library")
        .update(row)
        .eq("id", existing.id);
      if (updErr) fail("food_library", updErr);
      supabaseId = existing.id;
    } else {
      const { data: inserted, error: insErr } = await supabase
        .from("food_library")
        .insert(row)
        .select("id")
        .single();
      if (insErr) fail("food_library", insErr);
      supabaseId = inserted.id;
    }

    notionToSupabase.set(page.id, supabaseId);
    counts.food_library.wrote++;
  }

  console.log(
    `  read ${counts.food_library.read} → wrote ${counts.food_library.wrote}`
  );
  return notionToSupabase;
}

// ───────────────────────────────────────────────────────────────────────────
// daily_nutrition_log
// One Notion page per logged food line. Append-only table (no updated_at), so
// idempotency is check-existence-then-insert on a deterministic content key:
// (user_id, date, meal_type, name, calories). Returns notionPageId -> rowId so
// meal_log_items can relink to their parent log.
// ───────────────────────────────────────────────────────────────────────────
async function migrateDailyNutrition(): Promise<Map<string, string>> {
  console.log("→ daily_nutrition_log");
  const notionToSupabase = new Map<string, string>();

  const pages = await fetchAllPages(DB.dailyNutritionLog, [
    { property: "Date", direction: "ascending" },
  ]);
  counts.daily_nutrition_log.read = pages.length;

  for (const page of pages) {
    const p = page.properties;
    const date = getDate(p, "Date");
    if (!date) continue; // date is NOT NULL in the schema.

    const mealType = getSelect(p, "Meal Type") || null;
    const name = getText(p, "Name") || null;
    const nutrients = nutrientsFromProps(p);
    const hungerLevel = getNumber(p, "Hunger Level") || null;

    const row = {
      user_id: TARGET_USER_ID,
      date,
      meal_type: mealType,
      input_method: getSelect(p, "Input Method") || null,
      name,
      nutrients,
      hunger_level: hungerLevel,
      notes: getText(p, "Notes") || null,
    };

    // Deterministic existence check. There is no unique constraint here (the
    // table is append-only), so match on the content that identifies this line.
    let q = supabase
      .from("daily_nutrition_log")
      .select("id")
      .eq("user_id", TARGET_USER_ID)
      .eq("date", date)
      .eq("nutrients->>calories", String(nutrients.calories));
    q = mealType === null ? q.is("meal_type", null) : q.eq("meal_type", mealType);
    q = name === null ? q.is("name", null) : q.eq("name", name);

    const { data: existing, error: selErr } = await q.limit(1).maybeSingle();
    if (selErr) fail("daily_nutrition_log", selErr);

    let rowId: string;
    if (existing) {
      rowId = existing.id;
    } else {
      const { data: inserted, error: insErr } = await supabase
        .from("daily_nutrition_log")
        .insert(row)
        .select("id")
        .single();
      if (insErr) fail("daily_nutrition_log", insErr);
      rowId = inserted.id;
      counts.daily_nutrition_log.wrote++;
    }

    notionToSupabase.set(page.id, rowId);
  }

  console.log(
    `  read ${counts.daily_nutrition_log.read} → wrote ${counts.daily_nutrition_log.wrote} (new)`
  );
  return notionToSupabase;
}

// ───────────────────────────────────────────────────────────────────────────
// meal_log_items
// No public reader exists, so query the DB directly. Relink via the Notion
// relations: "Daily Log" -> parent daily_nutrition_log; "Food Item" -> food
// library. Append-only; idempotency via existence check on
// (user_id, parent_log_id, food_item_id, quantity, portion_description).
// ───────────────────────────────────────────────────────────────────────────
async function migrateMealLogItems(
  dailyLogMap: Map<string, string>,
  foodMap: Map<string, string>
): Promise<void> {
  console.log("→ meal_log_items");

  const pages = await fetchAllPages(DB.mealLogItems);
  counts.meal_log_items.read = pages.length;

  let skippedNoRelation = 0; // meal item has no "Daily Log" link in Notion
  let skippedUnmappedParent = 0; // link points to a daily-log page that didn't migrate

  for (const page of pages) {
    const p = page.properties;

    const parentNotionIds = getRelationIds(p, "Daily Log");
    const parentNotionId = parentNotionIds[0];
    const parentLogId = parentNotionId
      ? dailyLogMap.get(parentNotionId)
      : undefined;

    // parent_log_id is NOT NULL + FK; without a migrated parent we cannot
    // insert. Skip and report (keeps the run idempotent and non-fatal).
    if (!parentLogId) {
      if (!parentNotionId) skippedNoRelation++;
      else skippedUnmappedParent++;
      continue;
    }

    const foodNotionId = getRelationIds(p, "Food Item")[0];
    const foodItemId = foodNotionId ? foodMap.get(foodNotionId) ?? null : null;

    const quantity = getNumber(p, "Quantity");
    const portionDescription = getText(p, "Portion Description") || null;

    const row = {
      user_id: TARGET_USER_ID,
      parent_log_id: parentLogId,
      food_item_id: foodItemId,
      quantity: num(quantity),
      portion_description: portionDescription,
      nutrients: nutrientsFromProps(p),
    };

    let q = supabase
      .from("meal_log_items")
      .select("id")
      .eq("user_id", TARGET_USER_ID)
      .eq("parent_log_id", parentLogId)
      .eq("quantity", String(quantity));
    q =
      foodItemId === null
        ? q.is("food_item_id", null)
        : q.eq("food_item_id", foodItemId);
    q =
      portionDescription === null
        ? q.is("portion_description", null)
        : q.eq("portion_description", portionDescription);

    const { data: existing, error: selErr } = await q.limit(1).maybeSingle();
    if (selErr) fail("meal_log_items", selErr);

    if (existing) continue;

    const { error: insErr } = await supabase.from("meal_log_items").insert(row);
    if (insErr) fail("meal_log_items", insErr);
    counts.meal_log_items.wrote++;
  }

  const skipParts: string[] = [];
  if (skippedNoRelation > 0)
    skipParts.push(`${skippedNoRelation} with no "Daily Log" link in Notion`);
  if (skippedUnmappedParent > 0)
    skipParts.push(`${skippedUnmappedParent} whose parent log did not migrate`);
  const skipNote = skipParts.length ? ` (skipped: ${skipParts.join("; ")})` : "";
  console.log(
    `  read ${counts.meal_log_items.read} → wrote ${counts.meal_log_items.wrote} (new)${skipNote}`
  );
}

// ───────────────────────────────────────────────────────────────────────────
// health_profile — single row per user (user_id UNIQUE). Upsert on user_id.
// ───────────────────────────────────────────────────────────────────────────
async function migrateHealthProfile(): Promise<void> {
  console.log("→ health_profile");

  const pages = await fetchAllPages(DB.healthProfile);
  if (pages.length === 0) {
    console.log("  read 0 → wrote 0 (no Notion health profile)");
    return;
  }

  // Mirror getHealthProfile(): the app uses the first row.
  const p = pages[0].properties;
  counts.health_profile.read = 1;

  const row = {
    user_id: TARGET_USER_ID,
    weight: num(getNumber(p, "Weight (kg)")),
    height: num(getNumber(p, "Height (cm)")),
    age: getNumber(p, "Age") || null,
    body_fat_percent: num(getNumber(p, "Body Fat %")),
    muscle_mass: num(getNumber(p, "Muscle Mass (kg)")),
    bmr: num(getNumber(p, "BMR")),
    tdee: num(getNumber(p, "TDEE")),
    calorie_target: num(getNumber(p, "Calorie Target")),
    protein_target: num(getNumber(p, "Protein Target (g)")),
    sat_fat_limit: num(getNumber(p, "Sat Fat Limit (g)")),
    step_goal: getNumber(p, "Step Goal") || null,
    target_weight: num(getNumber(p, "Target Weight (kg)")),
    target_body_fat_percent: num(getNumber(p, "Target Body Fat %")),
  };

  const { error } = await supabase
    .from("health_profile")
    .upsert(row, { onConflict: "user_id" });
  if (error) fail("health_profile", error);
  counts.health_profile.wrote = 1;

  console.log(
    `  read ${counts.health_profile.read} → wrote ${counts.health_profile.wrote}`
  );
}

// ───────────────────────────────────────────────────────────────────────────
// cycle_tracker — one row per cycle. `date` column = periodStart (sort key).
// Idempotency: upsert on (user_id, cycle_number) when cycle_number is present,
// else existence check on (user_id, date).
// ───────────────────────────────────────────────────────────────────────────
async function migrateCycle(): Promise<void> {
  console.log("→ cycle_tracker");

  const pages = await fetchAllPages(DB.cycleTracker, [
    { property: "Period Start", direction: "descending" },
  ]);
  counts.cycle_tracker.read = pages.length;

  for (const page of pages) {
    const p = page.properties;
    const periodStart = getDate(p, "Period Start");
    if (!periodStart) continue; // date is NOT NULL (it = periodStart).

    const cycleNumber = getNumber(p, "Cycle Number") || null;
    const symptoms = getMultiSelect(p, "Symptoms");

    const row = {
      user_id: TARGET_USER_ID,
      date: periodStart,
      cycle_number: cycleNumber,
      period_start: periodStart,
      period_end: getDate(p, "Period End"),
      period_length: getNumber(p, "Period Length (days)") || null,
      cycle_length: getNumber(p, "Cycle Length (days)") || null,
      current_phase: getSelect(p, "Current Phase") || null,
      symptoms: symptoms.length > 0 ? symptoms : null,
      notes: getText(p, "Notes") || null,
    };

    // Existence check: prefer cycle_number when present (stable identity),
    // else fall back to the date.
    let q = supabase
      .from("cycle_tracker")
      .select("id")
      .eq("user_id", TARGET_USER_ID);
    q =
      cycleNumber !== null
        ? q.eq("cycle_number", cycleNumber)
        : q.eq("date", periodStart);

    const { data: existing, error: selErr } = await q.limit(1).maybeSingle();
    if (selErr) fail("cycle_tracker", selErr);

    if (existing) {
      const { error: updErr } = await supabase
        .from("cycle_tracker")
        .update(row)
        .eq("id", existing.id);
      if (updErr) fail("cycle_tracker", updErr);
    } else {
      const { error: insErr } = await supabase.from("cycle_tracker").insert(row);
      if (insErr) fail("cycle_tracker", insErr);
    }
    counts.cycle_tracker.wrote++;
  }

  console.log(
    `  read ${counts.cycle_tracker.read} → wrote ${counts.cycle_tracker.wrote}`
  );
}

// ───────────────────────────────────────────────────────────────────────────
// wellness_log — idempotency via existence check on (user_id, date, time).
// (A date can have multiple entries differentiated by the free-text time.)
// ───────────────────────────────────────────────────────────────────────────
async function migrateWellness(): Promise<void> {
  console.log("→ wellness_log");

  const pages = await fetchAllPages(DB.wellnessLog, [
    { property: "Date", direction: "descending" },
  ]);
  counts.wellness_log.read = pages.length;

  for (const page of pages) {
    const p = page.properties;
    const date = getDate(p, "Date");
    if (!date) continue; // date is NOT NULL.

    const time = getText(p, "Time") || null;
    const moodTags = getMultiSelect(p, "Mood Tags");

    const row = {
      user_id: TARGET_USER_ID,
      date,
      time,
      mood_score: getSelect(p, "Mood Score") || null,
      mood_tags: moodTags.length > 0 ? moodTags : null,
      journal_entry: getText(p, "Journal Entry") || null,
      journal_prompt: getText(p, "Journal Prompt") || null,
      meditation_done: getCheckbox(p, "Meditation Done"),
      meditation_duration: num(getNumber(p, "Meditation Duration (min)")),
      meditation_type: getSelect(p, "Meditation Type") || null,
      cycle_phase: getSelect(p, "Cycle Phase") || null,
    };

    let q = supabase
      .from("wellness_log")
      .select("id")
      .eq("user_id", TARGET_USER_ID)
      .eq("date", date);
    q = time === null ? q.is("time", null) : q.eq("time", time);

    const { data: existing, error: selErr } = await q.limit(1).maybeSingle();
    if (selErr) fail("wellness_log", selErr);

    if (existing) {
      const { error: updErr } = await supabase
        .from("wellness_log")
        .update(row)
        .eq("id", existing.id);
      if (updErr) fail("wellness_log", updErr);
    } else {
      const { error: insErr } = await supabase.from("wellness_log").insert(row);
      if (insErr) fail("wellness_log", insErr);
    }
    counts.wellness_log.wrote++;
  }

  console.log(
    `  read ${counts.wellness_log.read} → wrote ${counts.wellness_log.wrote}`
  );
}

// ───────────────────────────────────────────────────────────────────────────
// skincare_log — idempotency via existence check on (user_id, date). The app
// keeps one skincare entry per date.
// ───────────────────────────────────────────────────────────────────────────
async function migrateSkincare(): Promise<void> {
  console.log("→ skincare_log");

  const pages = await fetchAllPages(DB.skincareLog, [
    { property: "Date", direction: "descending" },
  ]);
  counts.skincare_log.read = pages.length;

  for (const page of pages) {
    const p = page.properties;
    const date = getDate(p, "Date");
    if (!date) continue; // date is NOT NULL.

    const amProducts = getMultiSelect(p, "AM Products");
    const pmProducts = getMultiSelect(p, "PM Products");

    const row = {
      user_id: TARGET_USER_ID,
      date,
      am_done: getCheckbox(p, "AM Done"),
      am_products: amProducts.length > 0 ? amProducts : null,
      pm_done: getCheckbox(p, "PM Done"),
      pm_products: pmProducts.length > 0 ? pmProducts : null,
      skin_notes: getText(p, "Skin Notes") || null,
    };

    const { data: existing, error: selErr } = await supabase
      .from("skincare_log")
      .select("id")
      .eq("user_id", TARGET_USER_ID)
      .eq("date", date)
      .limit(1)
      .maybeSingle();
    if (selErr) fail("skincare_log", selErr);

    if (existing) {
      const { error: updErr } = await supabase
        .from("skincare_log")
        .update(row)
        .eq("id", existing.id);
      if (updErr) fail("skincare_log", updErr);
    } else {
      const { error: insErr } = await supabase.from("skincare_log").insert(row);
      if (insErr) fail("skincare_log", insErr);
    }
    counts.skincare_log.wrote++;
  }

  console.log(
    `  read ${counts.skincare_log.read} → wrote ${counts.skincare_log.wrote}`
  );
}

// ───────────────────────────────────────────────────────────────────────────
// fitness_log — backed by a UNIQUE(user_id, date) constraint, so a real upsert.
// Notion stored only the first workout in dedicated columns; we reconstruct the
// single-element workouts[] array (mirrors lib/fitness.ts parseEntry).
// ───────────────────────────────────────────────────────────────────────────
async function migrateFitness(): Promise<void> {
  console.log("→ fitness_log");

  const pages = await fetchAllPages(DB.fitnessLog, [
    { property: "Date", direction: "ascending" },
  ]);
  counts.fitness_log.read = pages.length;

  // Multiple Notion rows could share a date; the unique constraint keeps the
  // last write. Track which dates we've sent to report accurately.
  const seenDates = new Set<string>();

  for (const page of pages) {
    const p = page.properties;
    const date = getDate(p, "Date");
    if (!date) continue; // date is NOT NULL.

    const workoutType = getSelect(p, "Workout Type");
    const workouts: Workout[] = [];
    if (workoutType) {
      const avgHeartRate = getNumber(p, "Avg Heart Rate") || undefined;
      const maxHeartRate = getNumber(p, "Max Heart Rate") || undefined;
      workouts.push({
        type: workoutType as WorkoutType,
        duration: getNumber(p, "Workout Duration (min)"),
        calories: getNumber(p, "Total Calories Burned"),
        ...(avgHeartRate !== undefined ? { avgHeartRate } : {}),
        ...(maxHeartRate !== undefined ? { maxHeartRate } : {}),
      });
    }

    const row = {
      user_id: TARGET_USER_ID,
      date,
      steps: Math.round(getNumber(p, "Steps")) || null, // Notion "Steps" can be fractional; column is integer
      active_calories: num(getNumber(p, "Active Calories")),
      resting_calories: num(getNumber(p, "Resting Calories")),
      workouts: workouts.length > 0 ? workouts : null,
      move_ring_percent: num(getNumber(p, "Move Ring %")),
      exercise_ring_percent: num(getNumber(p, "Exercise Ring %")),
      stand_ring_percent: num(getNumber(p, "Stand Ring %")),
      vo2_max: num(getNumber(p, "VO2 Max")),
    };

    const { error } = await supabase
      .from("fitness_log")
      .upsert(row, { onConflict: "user_id,date" });
    if (error) fail("fitness_log", error);

    if (!seenDates.has(date)) {
      seenDates.add(date);
      counts.fitness_log.wrote++;
    }
  }

  console.log(
    `  read ${counts.fitness_log.read} → wrote ${counts.fitness_log.wrote} (distinct dates)`
  );
}

// ── Driver ─────────────────────────────────────────────────────────────────
async function main(): Promise<void> {
  console.log("");
  console.log("Life-OS Notion → Supabase migration");
  console.log(`Target user_id: ${TARGET_USER_ID}`);
  console.log(`Supabase:       ${supabaseUrl}`);
  console.log("");

  // profiles first (owns the FKs), then food_library + daily_nutrition_log
  // (which meal_log_items depend on), then the independent domain tables.
  await migrateProfile();
  const foodMap = await migrateFoodLibrary();
  const dailyLogMap = await migrateDailyNutrition();
  await migrateMealLogItems(dailyLogMap, foodMap);
  await migrateHealthProfile();
  await migrateCycle();
  await migrateWellness();
  await migrateSkincare();
  await migrateFitness();

  // ── Summary ──────────────────────────────────────────────────────────────
  console.log("");
  console.log("──────────────────────────────────────────────");
  console.log("Migration summary (read from Notion → wrote to Supabase):");
  console.log("──────────────────────────────────────────────");
  const tableOrder = [
    "profiles",
    "food_library",
    "daily_nutrition_log",
    "meal_log_items",
    "health_profile",
    "cycle_tracker",
    "wellness_log",
    "skincare_log",
    "fitness_log",
  ];
  for (const table of tableOrder) {
    const c = counts[table];
    console.log(
      `  ${table.padEnd(22)} read ${String(c.read).padStart(5)} → wrote ${String(
        c.wrote
      ).padStart(5)}`
    );
  }
  console.log("──────────────────────────────────────────────");
  console.log("");
  console.log("Done. Re-running is safe (idempotent); 'wrote' counts new/updated rows.");
  console.log("");
}

main().catch((err) => {
  console.error("✗ Migration failed:", err);
  process.exit(1);
});
