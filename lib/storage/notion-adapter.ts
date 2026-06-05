// ── Notion StorageAdapter ──────────────────────────────────────────────────
//
// A thin adapter that satisfies the {@link StorageAdapter} contract (see
// `lib/storage/index.ts`) by delegating to the EXISTING Notion data-layer
// functions in `lib/notion.ts`, `lib/cycle.ts`, `lib/wellness.ts`,
// `lib/skincare.ts`, and `lib/fitness.ts`.
//
// This keeps self-host-on-Notion working through the same seam the hosted
// (Supabase) deployment uses. No data logic is reimplemented here — every
// method forwards to the original function. Notion is single-tenant (one
// workspace per deployment, scoped by `NOTION_TOKEN`), so there is no
// per-request user context to thread through.

import {
  getFoodLibrary,
  createFoodItem,
  createDailyLog,
  createMealLogItem,
  getTodayNutrition,
  getNutritionRange,
  getHealthProfile,
} from "../notion";
import {
  getCycleEntries,
  createCycleEntry,
  updateCycleEntry,
} from "../cycle";
import {
  getWellnessEntry,
  getRecentWellnessEntries,
  createWellnessEntry,
  updateWellnessEntry,
} from "../wellness";
import {
  getSkincareEntry,
  getRecentSkincareEntries,
  createSkincareEntry,
  updateSkincareEntry,
} from "../skincare";
import {
  getTodayFitness,
  getWeekFitness,
  createOrUpdateFitness,
} from "../fitness";
import type { StorageAdapter } from "./index";

/**
 * Build the Notion-backed {@link StorageAdapter}. Stateless — every method
 * delegates to the corresponding `lib/` function, which talks to Notion via the
 * module-level client configured from `NOTION_TOKEN` / `NOTION_*_DB` env vars.
 */
export function createNotionAdapter(): StorageAdapter {
  return {
    // ── Food Library ───────────────────────────────────────
    getFoodLibrary,
    createFoodItem,

    // ── Nutrition: daily logs ──────────────────────────────
    createDailyLog,
    createMealLogItem,
    getTodayNutrition,
    getNutritionRange,

    // ── Health Profile ─────────────────────────────────────
    getHealthProfile,

    // ── Cycle ──────────────────────────────────────────────
    getCycleEntries,
    createCycleEntry,
    updateCycleEntry,

    // ── Wellness ───────────────────────────────────────────
    getWellnessEntry,
    getRecentWellnessEntries,
    createWellnessEntry,
    updateWellnessEntry,

    // ── Skincare ───────────────────────────────────────────
    getSkincareEntry,
    getRecentSkincareEntries,
    createSkincareEntry,
    updateSkincareEntry,

    // ── Fitness ────────────────────────────────────────────
    getTodayFitness,
    getWeekFitness,
    createOrUpdateFitness,
  };
}
