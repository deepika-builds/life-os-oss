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
// NOTE: This file is the SEAM ONLY. It defines the contract; it does not
// implement any adapter. Adapter implementations (Notion, Supabase, SQLite)
// will live in sibling files (e.g. `lib/storage/notion.ts`) and be selected at
// runtime via `StorageBackend` based on which environment variables are set.

import type {
  FoodItem,
  DailyNutritionLog,
  MealLogItem,
  HealthProfile,
} from "../types";
import type { CycleEntry } from "../cycle";
import type { WellnessEntry } from "../wellness";
import type { SkincareEntry } from "../skincare";
import type { FitnessEntry } from "../fitness";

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

  // ── Health Profile ─────────────────────────────────────────
  getHealthProfile(): Promise<HealthProfile | null>;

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
