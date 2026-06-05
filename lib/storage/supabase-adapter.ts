// ── Supabase StorageAdapter ────────────────────────────────────────────────
//
// Implements the {@link StorageAdapter} contract (see `lib/storage/index.ts`)
// against the multi-tenant Postgres schema in `lib/db/schema.ts`, accessed
// through PostgREST via `@supabase/supabase-js`.
//
// RLS / multi-tenancy:
//   The adapter is constructed from a *per-request* Supabase client that
//   already carries the authenticated user's access token (built upstream from
//   the request session, e.g. via `@supabase/ssr`'s `createServerClient`). All
//   queries therefore run as the `authenticated` role, so the RLS policies on
//   every table (`auth.uid() = user_id`, owner-only) scope reads/writes to the
//   signed-in user automatically.
//
//   Because RLS handles the tenant filter, we do NOT (and must NOT) pass a
//   service-role key here — that bypasses RLS and would leak across tenants.
//   The one place we need the user id explicitly is on INSERT, where `user_id`
//   is a NOT NULL column: the RLS INSERT policy checks `auth.uid() = user_id`,
//   so we read the uid from the client's session and stamp it on every row.
//
// Field mapping mirrors the Drizzle schema (snake_case DB columns) back to the
// camelCase domain types from the `lib/` feature modules.

import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  FoodItem,
  DailyNutritionLog,
  MealLogItem,
  HealthProfile,
  NutrientValues,
} from "../types";
import type { CycleEntry, CyclePhase } from "../cycle";
import type { WellnessEntry, MoodScore, MoodTag, MeditationType } from "../wellness";
import type { SkincareEntry, AMProduct, PMProduct } from "../skincare";
import type { FitnessEntry, Workout } from "../fitness";
import { NUTRIENT_KEYS, emptyNutrients } from "../constants";
import type { StorageAdapter } from "./index";

// The adapter only needs the query surface of the client; keep the Database
// generic loose so the generic PostgREST row shapes don't fight our explicit
// domain mapping below.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Client = SupabaseClient<any, any, any>;

// ── Row shapes (snake_case, as returned by PostgREST) ──────────────────────
// Numerics come back as `string` (Postgres `numeric`) or `number` depending on
// the column type; we normalise with `num()` below.

interface FoodLibraryRow {
  id: string;
  name: string;
  category: string | null;
  cuisine: string | null;
  serving_size: number | string | null;
  custom_portion: string | null;
  nutrients: NutrientValues | null;
  frequency: string | null;
  source: string | null;
  brand: string | null;
  notes: string | null;
}

interface DailyNutritionRow {
  id: string;
  date: string;
  meal_type: string | null;
  input_method: string | null;
  name: string | null;
  nutrients: NutrientValues | null;
  hunger_level: number | null;
  notes: string | null;
}

interface HealthProfileRow {
  id: string;
  weight: number | string | null;
  height: number | string | null;
  age: number | null;
  body_fat_percent: number | string | null;
  muscle_mass: number | string | null;
  bmr: number | string | null;
  tdee: number | string | null;
  calorie_target: number | string | null;
  protein_target: number | string | null;
  sat_fat_limit: number | string | null;
  step_goal: number | null;
  target_weight: number | string | null;
  target_body_fat_percent: number | string | null;
}

interface CycleRow {
  id: string;
  cycle_number: number | null;
  period_start: string | null;
  period_end: string | null;
  period_length: number | null;
  cycle_length: number | null;
  current_phase: string | null;
  symptoms: string[] | null;
  notes: string | null;
}

interface WellnessRow {
  id: string;
  date: string;
  time: string | null;
  mood_score: string | null;
  mood_tags: string[] | null;
  journal_entry: string | null;
  journal_prompt: string | null;
  meditation_done: boolean | null;
  meditation_duration: number | string | null;
  meditation_type: string | null;
  cycle_phase: string | null;
}

interface SkincareRow {
  id: string;
  date: string;
  am_done: boolean | null;
  am_products: string[] | null;
  pm_done: boolean | null;
  pm_products: string[] | null;
  skin_notes: string | null;
}

interface FitnessRow {
  id: string;
  date: string;
  steps: number | null;
  active_calories: number | string | null;
  resting_calories: number | string | null;
  workouts: Workout[] | null;
  move_ring_percent: number | string | null;
  exercise_ring_percent: number | string | null;
  stand_ring_percent: number | string | null;
  vo2_max: number | string | null;
}

// ── Normalisers ────────────────────────────────────────────────────────────

// Postgres `numeric` columns arrive as strings via PostgREST; coerce to the
// `number` the domain types expect (mirrors the Notion layer's `getNumber`,
// which defaults missing values to 0).
function num(v: number | string | null | undefined): number {
  if (v === null || v === undefined) return 0;
  const n = typeof v === "string" ? Number(v) : v;
  return Number.isFinite(n) ? n : 0;
}

function str(v: string | null | undefined): string {
  return v ?? "";
}

// Re-key/normalise a stored nutrients blob to the full 16-nutrient shape so
// callers never see a missing key (matches `nutrientsFromProps`).
function normalizeNutrients(raw: NutrientValues | null | undefined): NutrientValues {
  const out = emptyNutrients() as unknown as Record<string, number>;
  if (raw) {
    const src = raw as unknown as Record<string, unknown>;
    for (const key of NUTRIENT_KEYS) {
      out[key] = num(src[key] as number | string | null | undefined);
    }
  }
  return out as unknown as NutrientValues;
}

// ── Row → domain mappers ───────────────────────────────────────────────────

function mapFoodItem(r: FoodLibraryRow): FoodItem {
  return {
    id: r.id,
    name: str(r.name),
    category: str(r.category) as FoodItem["category"],
    cuisine: str(r.cuisine) as FoodItem["cuisine"],
    servingSize: num(r.serving_size),
    customPortion: str(r.custom_portion),
    nutrients: normalizeNutrients(r.nutrients),
    frequency: str(r.frequency) as FoodItem["frequency"],
    source: str(r.source) as FoodItem["source"],
    brand: r.brand ?? undefined,
    notes: r.notes ?? undefined,
  };
}

function mapDailyLog(r: DailyNutritionRow): DailyNutritionLog {
  return {
    id: r.id,
    date: r.date,
    name: r.name ?? undefined,
    mealType: str(r.meal_type) as DailyNutritionLog["mealType"],
    inputMethod: str(r.input_method) as DailyNutritionLog["inputMethod"],
    nutrients: normalizeNutrients(r.nutrients),
    hungerLevel: (r.hunger_level ?? undefined) as DailyNutritionLog["hungerLevel"],
    notes: r.notes ?? undefined,
  };
}

function mapHealthProfile(r: HealthProfileRow): HealthProfile {
  return {
    id: r.id,
    weight: num(r.weight),
    height: num(r.height),
    age: num(r.age),
    bodyFatPercent: num(r.body_fat_percent),
    muscleMass: num(r.muscle_mass),
    bmr: num(r.bmr),
    tdee: num(r.tdee),
    calorieTarget: num(r.calorie_target),
    proteinTarget: num(r.protein_target),
    satFatLimit: num(r.sat_fat_limit),
    stepGoal: num(r.step_goal),
    targetWeight: num(r.target_weight),
    targetBodyFatPercent: num(r.target_body_fat_percent),
  };
}

function mapCycleEntry(r: CycleRow): CycleEntry {
  return {
    id: r.id,
    cycleNumber: num(r.cycle_number),
    periodStart: str(r.period_start),
    periodEnd: r.period_end,
    periodLength: num(r.period_length),
    cycleLength: num(r.cycle_length),
    currentPhase: str(r.current_phase) as CyclePhase | "",
    symptoms: r.symptoms ?? [],
    notes: str(r.notes),
  };
}

function mapWellnessEntry(r: WellnessRow): WellnessEntry {
  return {
    id: r.id,
    date: r.date,
    time: str(r.time),
    moodScore: str(r.mood_score) as MoodScore | "",
    moodTags: (r.mood_tags ?? []) as MoodTag[],
    journalEntry: str(r.journal_entry),
    journalPrompt: str(r.journal_prompt),
    meditationDone: r.meditation_done ?? false,
    meditationDuration: num(r.meditation_duration),
    meditationType: str(r.meditation_type) as MeditationType | "",
    cyclePhase: str(r.cycle_phase),
  };
}

function mapSkincareEntry(r: SkincareRow): SkincareEntry {
  return {
    id: r.id,
    date: r.date,
    amDone: r.am_done ?? false,
    amProducts: (r.am_products ?? []) as AMProduct[],
    pmDone: r.pm_done ?? false,
    pmProducts: (r.pm_products ?? []) as PMProduct[],
    skinNotes: str(r.skin_notes),
  };
}

function mapFitnessEntry(r: FitnessRow): FitnessEntry {
  return {
    id: r.id,
    date: r.date,
    steps: num(r.steps),
    activeCalories: num(r.active_calories),
    restingCalories: num(r.resting_calories),
    workouts: r.workouts ?? [],
    moveRingPercent: num(r.move_ring_percent),
    exerciseRingPercent: num(r.exercise_ring_percent),
    standRingPercent: num(r.stand_ring_percent),
    vo2Max: num(r.vo2_max),
  };
}

/**
 * Build a {@link StorageAdapter} backed by Supabase.
 *
 * @param client A per-request Supabase client carrying the authenticated
 *   user's access token. RLS uses `auth.uid()` from that token to scope every
 *   row to the signed-in user; pass a request-scoped client, never the
 *   service-role key.
 */
export function createSupabaseAdapter(client: Client): StorageAdapter {
  // Resolve the authenticated user's id. INSERTs need it explicitly because
  // `user_id` is NOT NULL and the RLS INSERT check is `auth.uid() = user_id`.
  // `getUser()` validates the token against the auth server (safer than
  // trusting a decoded session).
  async function uid(): Promise<string> {
    const { data, error } = await client.auth.getUser();
    if (error || !data.user) {
      throw new Error("Supabase adapter: no authenticated user on request client");
    }
    return data.user.id;
  }

  // Throw on PostgREST errors so callers see a real failure instead of silently
  // writing/reading nothing (RLS denials also surface here).
  function unwrap<T>(res: { data: T | null; error: { message: string } | null }): T {
    if (res.error) throw new Error(res.error.message);
    return res.data as T;
  }

  return {
    // ── Food Library ───────────────────────────────────────
    async getFoodLibrary(): Promise<FoodItem[]> {
      const res = await client
        .from("food_library")
        .select("*")
        .order("created_at", { ascending: true });
      const rows = unwrap<FoodLibraryRow[]>(res) ?? [];
      return rows.map(mapFoodItem);
    },

    async createFoodItem(item: Omit<FoodItem, "id">): Promise<string> {
      const user_id = await uid();
      const res = await client
        .from("food_library")
        .insert({
          user_id,
          name: item.name,
          category: item.category,
          cuisine: item.cuisine,
          serving_size: item.servingSize,
          custom_portion: item.customPortion,
          nutrients: item.nutrients,
          frequency: item.frequency,
          source: item.source,
          brand: item.brand ?? null,
          notes: item.notes ?? null,
        })
        .select("id")
        .single();
      return unwrap<{ id: string }>(res).id;
    },

    // ── Nutrition: daily logs ──────────────────────────────
    async createDailyLog(
      log: Omit<DailyNutritionLog, "id" | "items">
    ): Promise<string> {
      const user_id = await uid();
      const res = await client
        .from("daily_nutrition_log")
        .insert({
          user_id,
          date: log.date,
          meal_type: log.mealType,
          input_method: log.inputMethod,
          name: log.name ?? null,
          nutrients: log.nutrients,
          hunger_level: log.hungerLevel ?? null,
          notes: log.notes ?? null,
        })
        .select("id")
        .single();
      return unwrap<{ id: string }>(res).id;
    },

    async createMealLogItem(
      item: Omit<MealLogItem, "id" | "foodItem">
    ): Promise<string> {
      const user_id = await uid();
      const res = await client
        .from("meal_log_items")
        .insert({
          user_id,
          parent_log_id: item.parentLogId,
          food_item_id: item.foodItemId || null,
          quantity: item.quantity,
          portion_description: item.portionDescription,
          nutrients: item.nutrients,
        })
        .select("id")
        .single();
      return unwrap<{ id: string }>(res).id;
    },

    async getTodayNutrition(date: string): Promise<DailyNutritionLog[]> {
      const res = await client
        .from("daily_nutrition_log")
        .select("*")
        .eq("date", date)
        .order("created_at", { ascending: true });
      const rows = unwrap<DailyNutritionRow[]>(res) ?? [];
      return rows.map(mapDailyLog);
    },

    async getNutritionRange(
      startDate: string,
      endDate: string
    ): Promise<DailyNutritionLog[]> {
      const res = await client
        .from("daily_nutrition_log")
        .select("*")
        .gte("date", startDate)
        .lte("date", endDate)
        .order("date", { ascending: false });
      const rows = unwrap<DailyNutritionRow[]>(res) ?? [];
      return rows.map(mapDailyLog);
    },

    // Soft-delete maps to a hard DELETE here: the `meal_log_items.parent_log_id`
    // FK is `ON DELETE CASCADE` (see lib/db/schema.ts), so removing the parent
    // row also removes its line items. RLS still scopes the delete to the owner.
    async deleteDailyLog(id: string): Promise<void> {
      const res = await client
        .from("daily_nutrition_log")
        .delete()
        .eq("id", id);
      if (res.error) throw new Error(res.error.message);
    },

    // Overwrite the whole nutrients jsonb blob for one logged meal. The Notion
    // path rewrites every nutrient prop; here the column is a single jsonb, so
    // we replace it wholesale to match that "set all 16 keys" semantics.
    async updateDailyLogNutrients(
      id: string,
      nutrients: NutrientValues
    ): Promise<void> {
      const res = await client
        .from("daily_nutrition_log")
        .update({ nutrients })
        .eq("id", id);
      if (res.error) throw new Error(res.error.message);
    },

    // ── Health Profile ─────────────────────────────────────
    async getHealthProfile(): Promise<HealthProfile | null> {
      const res = await client
        .from("health_profile")
        .select("*")
        .limit(1)
        .maybeSingle();
      const row = unwrap<HealthProfileRow | null>(res);
      return row ? mapHealthProfile(row) : null;
    },

    // Patch only the supplied numeric fields of the health-profile row, mapping
    // each camelCase domain key to its snake_case column. Omitted keys are left
    // unchanged (mirrors the Notion PATCH, which only writes provided fields).
    async updateHealthProfile(
      id: string,
      updates: Partial<Omit<HealthProfile, "id">>
    ): Promise<void> {
      const colByKey: Record<keyof Omit<HealthProfile, "id">, string> = {
        weight: "weight",
        height: "height",
        age: "age",
        bodyFatPercent: "body_fat_percent",
        muscleMass: "muscle_mass",
        bmr: "bmr",
        tdee: "tdee",
        calorieTarget: "calorie_target",
        proteinTarget: "protein_target",
        satFatLimit: "sat_fat_limit",
        stepGoal: "step_goal",
        targetWeight: "target_weight",
        targetBodyFatPercent: "target_body_fat_percent",
      };
      const patch: Record<string, unknown> = {};
      for (const key of Object.keys(colByKey) as (keyof typeof colByKey)[]) {
        const v = updates[key];
        if (v !== undefined) patch[colByKey[key]] = v;
      }
      const res = await client
        .from("health_profile")
        .update(patch)
        .eq("id", id);
      if (res.error) throw new Error(res.error.message);
    },

    // ── Cycle ──────────────────────────────────────────────
    async getCycleEntries(limit = 10): Promise<CycleEntry[]> {
      const res = await client
        .from("cycle_tracker")
        .select("*")
        .order("date", { ascending: false })
        .limit(limit);
      const rows = unwrap<CycleRow[]>(res) ?? [];
      return rows.map(mapCycleEntry);
    },

    async createCycleEntry(entry: Omit<CycleEntry, "id">): Promise<string> {
      const user_id = await uid();
      const res = await client
        .from("cycle_tracker")
        .insert({
          user_id,
          // `date` is the indexable sort/filter key = period start.
          date: entry.periodStart,
          cycle_number: entry.cycleNumber,
          period_start: entry.periodStart,
          period_end: entry.periodEnd ?? null,
          period_length: entry.periodLength,
          cycle_length: entry.cycleLength,
          current_phase: entry.currentPhase || null,
          symptoms: entry.symptoms,
          notes: entry.notes || null,
        })
        .select("id")
        .single();
      return unwrap<{ id: string }>(res).id;
    },

    async updateCycleEntry(
      id: string,
      updates: Partial<
        Pick<
          CycleEntry,
          | "periodEnd"
          | "periodLength"
          | "cycleLength"
          | "currentPhase"
          | "symptoms"
          | "notes"
        >
      >
    ): Promise<void> {
      const patch: Record<string, unknown> = {};
      if (updates.periodEnd !== undefined) patch.period_end = updates.periodEnd;
      if (updates.periodLength !== undefined)
        patch.period_length = updates.periodLength;
      if (updates.cycleLength !== undefined)
        patch.cycle_length = updates.cycleLength;
      if (updates.currentPhase !== undefined)
        patch.current_phase = updates.currentPhase;
      if (updates.symptoms !== undefined) patch.symptoms = updates.symptoms;
      if (updates.notes !== undefined) patch.notes = updates.notes;

      const res = await client.from("cycle_tracker").update(patch).eq("id", id);
      if (res.error) throw new Error(res.error.message);
    },

    // ── Wellness ───────────────────────────────────────────
    async getWellnessEntry(date: string): Promise<WellnessEntry | null> {
      const res = await client
        .from("wellness_log")
        .select("*")
        .eq("date", date)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      const row = unwrap<WellnessRow | null>(res);
      return row ? mapWellnessEntry(row) : null;
    },

    async getRecentWellnessEntries(limit = 30): Promise<WellnessEntry[]> {
      const res = await client
        .from("wellness_log")
        .select("*")
        .order("date", { ascending: false })
        .limit(limit);
      const rows = unwrap<WellnessRow[]>(res) ?? [];
      return rows.map(mapWellnessEntry);
    },

    async createWellnessEntry(entry: Omit<WellnessEntry, "id">): Promise<string> {
      const user_id = await uid();
      const res = await client
        .from("wellness_log")
        .insert({
          user_id,
          date: entry.date,
          time: entry.time || null,
          mood_score: entry.moodScore || null,
          mood_tags: entry.moodTags,
          journal_entry: entry.journalEntry || null,
          journal_prompt: entry.journalPrompt || null,
          meditation_done: entry.meditationDone,
          meditation_duration: entry.meditationDuration,
          meditation_type: entry.meditationType || null,
          cycle_phase: entry.cyclePhase || null,
        })
        .select("id")
        .single();
      return unwrap<{ id: string }>(res).id;
    },

    async updateWellnessEntry(
      id: string,
      updates: Partial<Omit<WellnessEntry, "id" | "date">>
    ): Promise<void> {
      const patch: Record<string, unknown> = {};
      if (updates.time !== undefined) patch.time = updates.time;
      if (updates.moodScore !== undefined) patch.mood_score = updates.moodScore;
      if (updates.moodTags !== undefined) patch.mood_tags = updates.moodTags;
      if (updates.journalEntry !== undefined)
        patch.journal_entry = updates.journalEntry;
      if (updates.journalPrompt !== undefined)
        patch.journal_prompt = updates.journalPrompt;
      if (updates.meditationDone !== undefined)
        patch.meditation_done = updates.meditationDone;
      if (updates.meditationDuration !== undefined)
        patch.meditation_duration = updates.meditationDuration;
      if (updates.meditationType !== undefined)
        patch.meditation_type = updates.meditationType;
      if (updates.cyclePhase !== undefined) patch.cycle_phase = updates.cyclePhase;

      const res = await client.from("wellness_log").update(patch).eq("id", id);
      if (res.error) throw new Error(res.error.message);
    },

    // ── Skincare ───────────────────────────────────────────
    async getSkincareEntry(date: string): Promise<SkincareEntry | null> {
      const res = await client
        .from("skincare_log")
        .select("*")
        .eq("date", date)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      const row = unwrap<SkincareRow | null>(res);
      return row ? mapSkincareEntry(row) : null;
    },

    async getRecentSkincareEntries(limit = 31): Promise<SkincareEntry[]> {
      const res = await client
        .from("skincare_log")
        .select("*")
        .order("date", { ascending: false })
        .limit(limit);
      const rows = unwrap<SkincareRow[]>(res) ?? [];
      return rows.map(mapSkincareEntry);
    },

    async createSkincareEntry(entry: Omit<SkincareEntry, "id">): Promise<string> {
      const user_id = await uid();
      const res = await client
        .from("skincare_log")
        .insert({
          user_id,
          date: entry.date,
          am_done: entry.amDone,
          am_products: entry.amProducts,
          pm_done: entry.pmDone,
          pm_products: entry.pmProducts,
          skin_notes: entry.skinNotes || null,
        })
        .select("id")
        .single();
      return unwrap<{ id: string }>(res).id;
    },

    async updateSkincareEntry(
      id: string,
      updates: Partial<Omit<SkincareEntry, "id" | "date">>
    ): Promise<void> {
      const patch: Record<string, unknown> = {};
      if (updates.amDone !== undefined) patch.am_done = updates.amDone;
      if (updates.amProducts !== undefined) patch.am_products = updates.amProducts;
      if (updates.pmDone !== undefined) patch.pm_done = updates.pmDone;
      if (updates.pmProducts !== undefined) patch.pm_products = updates.pmProducts;
      if (updates.skinNotes !== undefined) patch.skin_notes = updates.skinNotes;

      const res = await client.from("skincare_log").update(patch).eq("id", id);
      if (res.error) throw new Error(res.error.message);
    },

    // ── Fitness ────────────────────────────────────────────
    async getTodayFitness(date: string): Promise<FitnessEntry | null> {
      const res = await client
        .from("fitness_log")
        .select("*")
        .eq("date", date)
        .limit(1)
        .maybeSingle();
      const row = unwrap<FitnessRow | null>(res);
      return row ? mapFitnessEntry(row) : null;
    },

    async getWeekFitness(startDate: string): Promise<FitnessEntry[]> {
      // 7-day window inclusive of startDate (mirrors lib/fitness.ts).
      const start = new Date(startDate);
      const end = new Date(start);
      end.setDate(end.getDate() + 6);
      const endDate = end.toISOString().slice(0, 10);

      const res = await client
        .from("fitness_log")
        .select("*")
        .gte("date", startDate)
        .lte("date", endDate)
        .order("date", { ascending: true });
      const rows = unwrap<FitnessRow[]>(res) ?? [];
      return rows.map(mapFitnessEntry);
    },

    async createOrUpdateFitness(
      data: Omit<FitnessEntry, "id">
    ): Promise<string> {
      const user_id = await uid();
      // UNIQUE(user_id, date) backs an upsert-by-date (mirrors the existing
      // createOrUpdateFitness check-then-write, but atomic). The full
      // `workouts` array is persisted as jsonb — no first-workout truncation.
      const res = await client
        .from("fitness_log")
        .upsert(
          {
            user_id,
            date: data.date,
            steps: data.steps,
            active_calories: data.activeCalories,
            resting_calories: data.restingCalories,
            workouts: data.workouts,
            move_ring_percent: data.moveRingPercent,
            exercise_ring_percent: data.exerciseRingPercent,
            stand_ring_percent: data.standRingPercent,
            vo2_max: data.vo2Max,
          },
          { onConflict: "user_id,date" }
        )
        .select("id")
        .single();
      return unwrap<{ id: string }>(res).id;
    },
  };
}
