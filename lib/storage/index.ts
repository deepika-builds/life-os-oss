// ── Storage adapter seam ──────────────────────────────────────────────────
//
// Life-OS reads and writes all user data through a single `StorageAdapter`
// interface. This decouples the app's domain logic from any particular
// backend so the same codebase can run in either deployment mode:
//
//   • Self-host (single-tenant) — Notion today; a local SQLite adapter later.
//   • Hosted (multi-tenant)      — Supabase later.
//
// The current implementation lives in the feature modules under `lib/`
// (`notion.ts`, `cycle.ts`, `wellness.ts`, `skincare.ts`, `fitness.ts`), which
// talk directly to Notion. This interface mirrors their public operations so a
// Supabase or SQLite adapter can be dropped in without touching callers.
//
// Adapter implementations live in sibling files (`notion-adapter.ts`,
// `supabase-adapter.ts`; a `sqlite-adapter.ts` may follow) and are selected at
// runtime by {@link getStorage} based on which environment variables are set.

import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  FoodItem,
  DailyNutritionLog,
  MealLogItem,
  HealthProfile,
  NutrientValues,
} from "../types";
import type { CycleEntry } from "../cycle";
import type { WellnessEntry } from "../wellness";
import type { SkincareEntry } from "../skincare";
import type { FitnessEntry } from "../fitness";
import { createNotionAdapter } from "./notion-adapter";
import { createSupabaseAdapter } from "./supabase-adapter";

/**
 * Which concrete backend implements {@link StorageAdapter}. The active backend
 * is chosen at runtime from environment configuration (e.g. Supabase when
 * `NEXT_PUBLIC_SUPABASE_URL` is set, otherwise Notion when `NOTION_TOKEN` is
 * set). `"sqlite"` is reserved for a future local self-host adapter.
 */
export type StorageBackend = "notion" | "supabase" | "sqlite";

/**
 * The full set of data operations Life-OS performs against a backend. Each
 * method mirrors an existing public function in the `lib/` feature modules.
 *
 * Conventions carried over from the current Notion implementation:
 *   • Reads return parsed domain types; "single record for a date" reads
 *     return `null` when nothing is logged for that date.
 *   • Create operations take the domain type minus its `id` (and any derived
 *     fields) and return the new record's id.
 *   • Update operations take an id plus a partial patch and return `void`.
 *   • Dates are ISO `YYYY-MM-DD` strings (see `lib/date.ts`).
 */
export interface StorageAdapter {
  // ── Food Library ───────────────────────────────────────────
  getFoodLibrary(): Promise<FoodItem[]>;
  createFoodItem(item: Omit<FoodItem, "id">): Promise<string>;

  // ── Nutrition: daily logs ──────────────────────────────────
  createDailyLog(
    log: Omit<DailyNutritionLog, "id" | "items">
  ): Promise<string>;
  createMealLogItem(
    item: Omit<MealLogItem, "id" | "foodItem">
  ): Promise<string>;
  getTodayNutrition(date: string): Promise<DailyNutritionLog[]>;
  getNutritionRange(
    startDate: string,
    endDate: string
  ): Promise<DailyNutritionLog[]>;
  /**
   * Soft-delete a logged meal/snack (a `daily_nutrition_log` row). On Notion
   * this archives the page; on Supabase it deletes the row (and cascades to its
   * `meal_log_items`). The UI's `meal.id` is the daily-log id returned by
   * {@link createDailyLog}.
   */
  deleteDailyLog(id: string): Promise<void>;
  /**
   * Overwrite just the nutrient values of an existing logged meal (used when a
   * portion multiplier is changed). Leaves all other fields untouched.
   */
  updateDailyLogNutrients(
    id: string,
    nutrients: NutrientValues
  ): Promise<void>;

  // ── Health Profile ─────────────────────────────────────────
  getHealthProfile(): Promise<HealthProfile | null>;
  /**
   * Patch numeric fields of the (single) health profile by id. Only the
   * provided keys are written; omitted keys are left unchanged.
   */
  updateHealthProfile(
    id: string,
    updates: Partial<Omit<HealthProfile, "id">>
  ): Promise<void>;

  // ── Cycle ──────────────────────────────────────────────────
  getCycleEntries(limit?: number): Promise<CycleEntry[]>;
  createCycleEntry(entry: Omit<CycleEntry, "id">): Promise<string>;
  updateCycleEntry(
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
  ): Promise<void>;

  // ── Wellness ───────────────────────────────────────────────
  getWellnessEntry(date: string): Promise<WellnessEntry | null>;
  getRecentWellnessEntries(limit?: number): Promise<WellnessEntry[]>;
  createWellnessEntry(entry: Omit<WellnessEntry, "id">): Promise<string>;
  updateWellnessEntry(
    id: string,
    updates: Partial<Omit<WellnessEntry, "id" | "date">>
  ): Promise<void>;

  // ── Skincare ───────────────────────────────────────────────
  getSkincareEntry(date: string): Promise<SkincareEntry | null>;
  getRecentSkincareEntries(limit?: number): Promise<SkincareEntry[]>;
  createSkincareEntry(entry: Omit<SkincareEntry, "id">): Promise<string>;
  updateSkincareEntry(
    id: string,
    updates: Partial<Omit<SkincareEntry, "id" | "date">>
  ): Promise<void>;

  // ── Fitness ────────────────────────────────────────────────
  getTodayFitness(date: string): Promise<FitnessEntry | null>;
  getWeekFitness(startDate: string): Promise<FitnessEntry[]>;
  createOrUpdateFitness(data: Omit<FitnessEntry, "id">): Promise<string>;
}

// ── Adapter factories ──────────────────────────────────────────────────────
export { createNotionAdapter } from "./notion-adapter";
export { createSupabaseAdapter } from "./supabase-adapter";

/**
 * Which backend {@link getStorage} will select for the current deployment,
 * derived purely from environment configuration. Supabase wins when its URL is
 * configured (hosted / multi-tenant); otherwise we fall back to Notion
 * (self-host / single-tenant).
 */
export function activeBackend(): StorageBackend {
  return process.env.NEXT_PUBLIC_SUPABASE_URL ? "supabase" : "notion";
}

/**
 * Resolve the active {@link StorageAdapter} for a request.
 *
 * Backend selection is environment-driven:
 *   • `NEXT_PUBLIC_SUPABASE_URL` set → Supabase (hosted, multi-tenant). The
 *     caller MUST pass a per-request Supabase client carrying the authenticated
 *     user's access token so RLS (`auth.uid() = user_id`) scopes data to that
 *     user. Build it upstream (e.g. `@supabase/ssr`'s `createServerClient`);
 *     never pass a service-role client (it bypasses RLS).
 *   • otherwise → Notion (self-host, single-tenant). No client needed; the
 *     adapter delegates to the `lib/` Notion functions, which read
 *     `NOTION_TOKEN` from the environment.
 *
 * @param client The per-request Supabase client. Required when the Supabase
 *   backend is active; ignored for Notion.
 */
export function getStorage(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  client?: SupabaseClient<any, any, any>
): StorageAdapter {
  if (activeBackend() === "supabase") {
    if (!client) {
      throw new Error(
        "getStorage: Supabase backend is active (NEXT_PUBLIC_SUPABASE_URL set) " +
          "but no per-request Supabase client was provided. Pass a client built " +
          "from the authenticated user's session so RLS can scope the data."
      );
    }
    return createSupabaseAdapter(client);
  }
  return createNotionAdapter();
}
