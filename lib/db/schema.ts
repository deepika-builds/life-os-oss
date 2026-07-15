// ── Multi-tenant Postgres schema (Drizzle ORM) ─────────────────────────────
//
// Defines the Supabase Postgres schema that backs the hosted (multi-tenant)
// deployment of Life-OS. It mirrors the operations of the current Notion data
// layer (`lib/notion.ts`, `lib/cycle.ts`, `lib/wellness.ts`, `lib/skincare.ts`,
// `lib/fitness.ts`) so a Supabase StorageAdapter can be dropped in behind the
// seam at `lib/storage/index.ts`.
//
// Conventions:
//   • Every per-user domain table carries `user_id uuid NOT NULL` referencing
//     `auth.users(id) ON DELETE CASCADE`. (`profiles.id` *is* the auth user id.)
//   • Rich / variable nutrient and preference blobs are stored as `jsonb` so the
//     full `NutrientValues` shape (and future additions) survives without a
//     migration per nutrient.
//   • Multi-select fields (symptoms, mood tags, skincare products, cuisines) are
//     Postgres `text[]`.
//   • Dates that the app treats as `YYYY-MM-DD` strings are `date` columns;
//     timestamps are `timestamptz`.
//   • RLS, triggers, and indexes are applied via the SQL migration
//     (`lib/db/migrations/0001_init.sql`) — Drizzle's type layer does not emit
//     those, so the migration is the source of truth for them.
//
// NOTE: `auth.users` lives in Supabase's `auth` schema. Drizzle cannot reference
// a foreign-schema table via `.references()` cleanly here, so the FK to
// `auth.users(id)` is declared in the SQL migration. The `userId` columns below
// are plain `uuid NOT NULL` so the generated types still require a user id.

import {
  pgTable,
  uuid,
  text,
  numeric,
  integer,
  boolean,
  date,
  jsonb,
  timestamp,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import type { NutrientValues, AnalyzedFood } from "../types";
import type { Workout } from "../fitness";

// ── profiles ───────────────────────────────────────────────────────────────
// One row per auth user. `id` equals `auth.users.id` (no separate user_id).
export const profiles = pgTable("profiles", {
  id: uuid("id").primaryKey(), // = auth.users.id
  displayName: text("display_name"),
  dietaryPrefs: jsonb("dietary_prefs")
    .$type<Record<string, unknown>>()
    .notNull()
    .default({}),
  cuisines: text("cuisines").array(),
  timezone: text("timezone").notNull().default("Asia/Kolkata"),
  targets: jsonb("targets")
    .$type<Record<string, unknown>>()
    .notNull()
    .default({}),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

// ── food_library ───────────────────────────────────────────────────────────
// Mirrors FoodItem (lib/types.ts) + lib/notion.ts getFoodLibrary/createFoodItem.
export const foodLibrary = pgTable(
  "food_library",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    userId: uuid("user_id").notNull(),
    name: text("name").notNull(),
    category: text("category"), // Breakfast | Lunch | Dinner | Snack | Beverage
    cuisine: text("cuisine"), // South Indian | Andhra | North Indian | Continental | Other
    servingSize: numeric("serving_size"), // "Serving Size (g/ml)"
    customPortion: text("custom_portion"),
    nutrients: jsonb("nutrients").$type<NutrientValues>(),
    frequency: text("frequency"), // Daily Staple | Regular | Occasional
    source: text("source"), // Home-cooked | Restaurant | Packaged
    brand: text("brand"),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("food_library_user_id_idx").on(t.userId)]
);

// ── daily_nutrition_log ────────────────────────────────────────────────────
// Mirrors DailyNutritionLog (one row per logged meal/snack for a date).
export const dailyNutritionLog = pgTable(
  "daily_nutrition_log",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    userId: uuid("user_id").notNull(),
    date: date("date").notNull(),
    mealType: text("meal_type"), // Breakfast | Mid Morning Snack | Lunch | ...
    inputMethod: text("input_method"), // Voice | Image | Quick Log | Manual
    name: text("name"),
    nutrients: jsonb("nutrients").$type<NutrientValues>(),
    hungerLevel: integer("hunger_level"), // 1..5
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("daily_nutrition_log_user_id_idx").on(t.userId),
    index("daily_nutrition_log_user_date_idx").on(t.userId, t.date),
  ]
);

// ── meal_log_items ─────────────────────────────────────────────────────────
// Mirrors MealLogItem. parent_log_id -> daily_nutrition_log (cascade delete);
// food_item_id -> food_library (set null so deleting a library food keeps the
// historical log line but unlinks it).
export const mealLogItems = pgTable(
  "meal_log_items",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    userId: uuid("user_id").notNull(),
    parentLogId: uuid("parent_log_id")
      .notNull()
      .references(() => dailyNutritionLog.id, { onDelete: "cascade" }),
    foodItemId: uuid("food_item_id").references(() => foodLibrary.id, {
      onDelete: "set null",
    }),
    quantity: numeric("quantity"),
    portionDescription: text("portion_description"),
    nutrients: jsonb("nutrients").$type<NutrientValues>(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("meal_log_items_user_id_idx").on(t.userId),
    index("meal_log_items_parent_log_id_idx").on(t.parentLogId),
  ]
);

// ── health_profile ─────────────────────────────────────────────────────────
// Mirrors HealthProfile (lib/types.ts) + lib/notion.ts getHealthProfile.
// Stable, numeric fields are explicit columns; `data` jsonb holds any future /
// variable fields (the seam can stash extra targets there without a migration).
// One row per user (user_id UNIQUE).
export const healthProfile = pgTable(
  "health_profile",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    userId: uuid("user_id").notNull().unique(),
    weight: numeric("weight"), // kg
    height: numeric("height"), // cm
    age: integer("age"),
    bodyFatPercent: numeric("body_fat_percent"),
    muscleMass: numeric("muscle_mass"), // kg
    bmr: numeric("bmr"),
    tdee: numeric("tdee"),
    calorieTarget: numeric("calorie_target"),
    proteinTarget: numeric("protein_target"), // g
    satFatLimit: numeric("sat_fat_limit"), // g
    stepGoal: integer("step_goal"),
    expectedMeals: integer("expected_meals"),
    targetWeight: numeric("target_weight"), // kg
    targetBodyFatPercent: numeric("target_body_fat_percent"),
    // Profile / identity (Plan 6). All nullable; text[] for multi-select arrays.
    name: text("name"),
    dietPattern: text("diet_pattern"),
    cuisines: text("cuisines").array(),
    avoidFoods: text("avoid_foods").array(),
    units: text("units"), // "metric" | "imperial"
    data: jsonb("data")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("health_profile_user_id_idx").on(t.userId)]
);

// ── cycle_tracker ──────────────────────────────────────────────────────────
// Mirrors CycleEntry (lib/cycle.ts). One row per cycle. `date` is the indexable
// date column; it tracks the period start (the field the app sorts/filters on).
export const cycleTracker = pgTable(
  "cycle_tracker",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    userId: uuid("user_id").notNull(),
    date: date("date").notNull(), // = periodStart (sort/filter key)
    cycleNumber: integer("cycle_number"),
    periodStart: date("period_start"),
    periodEnd: date("period_end"),
    periodLength: integer("period_length"), // days
    cycleLength: integer("cycle_length"), // days
    currentPhase: text("current_phase"), // Menstrual | Follicular | Ovulation | Luteal
    symptoms: text("symptoms").array(),
    // Date-stamped symptom history: symptom -> deduped YYYY-MM-DD dates
    // (Track 1b). Merge-written by app/api/cycle's log_daily action alongside
    // `symptoms` above, which stays the flat per-cycle list it always was.
    symptomLog: jsonb("symptom_log"),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("cycle_tracker_user_id_idx").on(t.userId),
    index("cycle_tracker_user_date_idx").on(t.userId, t.date),
  ]
);

// ── wellness_log ───────────────────────────────────────────────────────────
// Mirrors WellnessEntry (lib/wellness.ts).
export const wellnessLog = pgTable(
  "wellness_log",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    userId: uuid("user_id").notNull(),
    date: date("date").notNull(),
    time: text("time"), // free-text time-of-day string
    moodScore: text("mood_score"), // "1".."5"
    moodTags: text("mood_tags").array(),
    journalEntry: text("journal_entry"),
    journalPrompt: text("journal_prompt"),
    meditationDone: boolean("meditation_done").notNull().default(false),
    meditationDuration: numeric("meditation_duration"), // minutes
    meditationType: text("meditation_type"), // Guided | Unguided | Breathing
    cyclePhase: text("cycle_phase"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("wellness_log_user_id_idx").on(t.userId),
    index("wellness_log_user_date_idx").on(t.userId, t.date),
  ]
);

// ── skincare_log ───────────────────────────────────────────────────────────
// Mirrors SkincareEntry (lib/skincare.ts).
export const skincareLog = pgTable(
  "skincare_log",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    userId: uuid("user_id").notNull(),
    date: date("date").notNull(),
    amDone: boolean("am_done").notNull().default(false),
    amProducts: text("am_products").array(),
    pmDone: boolean("pm_done").notNull().default(false),
    pmProducts: text("pm_products").array(),
    skinNotes: text("skin_notes"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("skincare_log_user_id_idx").on(t.userId),
    index("skincare_log_user_date_idx").on(t.userId, t.date),
  ]
);

// ── fitness_log ────────────────────────────────────────────────────────────
// Mirrors FitnessEntry (lib/fitness.ts). The Notion layer only persisted the
// first workout into dedicated columns; here the full `workouts` array is kept
// as jsonb (Workout[]) so multi-workout days round-trip losslessly.
export const fitnessLog = pgTable(
  "fitness_log",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    userId: uuid("user_id").notNull(),
    date: date("date").notNull(),
    steps: integer("steps"),
    activeCalories: numeric("active_calories"),
    restingCalories: numeric("resting_calories"),
    workouts: jsonb("workouts").$type<Workout[]>(),
    moveRingPercent: numeric("move_ring_percent"),
    exerciseRingPercent: numeric("exercise_ring_percent"),
    standRingPercent: numeric("stand_ring_percent"),
    vo2Max: numeric("vo2_max"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("fitness_log_user_id_idx").on(t.userId),
    uniqueIndex("fitness_log_user_date_uniq").on(t.userId, t.date),
  ]
);

// ── subscriptions ──────────────────────────────────────────────────────────
// Billing state per user (Razorpay). One row per user (user_id UNIQUE).
export const subscriptions = pgTable(
  "subscriptions",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    userId: uuid("user_id").notNull().unique(),
    plan: text("plan").notNull().default("free"),
    status: text("status").notNull().default("active"),
    razorpaySubscriptionId: text("razorpay_subscription_id"),
    razorpayCustomerId: text("razorpay_customer_id"),
    currentPeriodEnd: timestamp("current_period_end", { withTimezone: true }),
    quotas: jsonb("quotas").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("subscriptions_user_id_idx").on(t.userId)]
);

// ── push_subscriptions ─────────────────────────────────────────────────────
// Mirrors PushSubscriptionRecord (lib/types.ts). Upsert-by-endpoint per user;
// sentDate/sentKinds are the nudge cron's one-day dedupe state.
export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    userId: uuid("user_id").notNull(),
    endpoint: text("endpoint").notNull(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    sentDate: text("sent_date"),
    sentKinds: text("sent_kinds")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("push_subscriptions_user_id_idx").on(t.userId),
    uniqueIndex("push_subscriptions_user_endpoint_key").on(t.userId, t.endpoint),
  ]
);

// ── weight_entries ──────────────────────────────────────────────────────────
// Mirrors WeightEntry (lib/types.ts). One entry per user per date; a same-day
// re-log overwrites (upsert on `user_id, date`).
export const weightEntries = pgTable(
  "weight_entries",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    userId: uuid("user_id").notNull(),
    date: date("date").notNull(),
    weightKg: numeric("weight_kg").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("weight_entries_user_id_idx").on(t.userId),
    uniqueIndex("weight_entries_user_date_key").on(t.userId, t.date),
  ]
);

// ── saved_meals ──────────────────────────────────────────────────────────────
// Mirrors SavedMeal (lib/types.ts). Every combo save is a new row — no
// natural upsert key (unlike weight_entries' one-per-date). `items` is jsonb
// passthrough of the frozen AnalyzedFood[] snapshot; the Notion adapter
// stores the equivalent JSON chunked across rich_text segments to work
// around Notion's 2000-char-per-segment cap (see lib/saved-meals.ts).
export const savedMeals = pgTable(
  "saved_meals",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    userId: uuid("user_id").notNull(),
    name: text("name").notNull(),
    items: jsonb("items").$type<AnalyzedFood[]>().notNull().default([]),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("saved_meals_user_id_idx").on(t.userId)]
);

// ── skin_photos ────────────────────────────────────────────────────────────
// Mirrors SkinPhoto (lib/types.ts) — the app's first blob-backed table.
// `storagePath` (not a URL) is the durable pointer, `${userId}/${id}.jpg`
// inside the `skin-photos` Storage bucket (migration 0008 creates both the
// table and the bucket + its per-user-folder RLS policies, which Drizzle's
// type layer can't express — see that migration for the policy SQL).
// Signed, ~1h-expiring URLs are minted per-read via `createSignedUrl`
// (lib/storage/supabase-adapter.ts) and never persisted here.
export const skinPhotos = pgTable(
  "skin_photos",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    userId: uuid("user_id").notNull(),
    date: date("date").notNull(),
    storagePath: text("storage_path").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("skin_photos_user_id_idx").on(t.userId),
    index("skin_photos_user_date_idx").on(t.userId, t.date),
  ]
);

// ── usage_counters ─────────────────────────────────────────────────────────
// Metered usage per user per billing period (YYYY-MM). UNIQUE(user_id, period).
export const usageCounters = pgTable(
  "usage_counters",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    userId: uuid("user_id").notNull(),
    period: text("period").notNull(), // YYYY-MM
    voiceMinutes: numeric("voice_minutes").notNull().default("0"),
    aiCalls: integer("ai_calls").notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("usage_counters_user_id_idx").on(t.userId),
    uniqueIndex("usage_counters_user_period_uniq").on(t.userId, t.period),
  ]
);
