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

import { Client } from "@notionhq/client";
import {
  getFoodLibrary,
  createFoodItem,
  createDailyLog,
  getTodayNutrition,
  getNutritionRange,
  getHealthProfile,
  getPushSubscriptions,
  savePushSubscription,
  deletePushSubscription,
  markNudgesSent,
} from "../notion";
import { cacheInvalidate } from "../cache";
import { NUTRIENT_KEYS } from "../constants";
import type { NutrientValues, HealthProfile } from "../types";
import {
  getCycleEntries,
  createCycleEntry,
  updateCycleEntry,
  deleteCycleEntry,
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
import {
  getWeightEntries,
  upsertWeightEntry,
  isWeightLogConfigured as isWeightLogConfiguredSync,
} from "../weight";
import {
  getSavedMeals,
  createSavedMeal,
  deleteSavedMeal,
  isSavedMealsConfigured as isSavedMealsConfiguredSync,
} from "../saved-meals";
import {
  uploadSkinPhoto,
  getSkinPhotos,
  deleteSkinPhoto,
  isSkinPhotosConfigured as isSkinPhotosConfiguredSync,
} from "../skin-photos";
import type { StorageAdapter } from "./index";

// ── Property-name mapping for the inline writes below ───────────────────────
// The three write methods that close GAPs #1–#3 (updateHealthProfile,
// deleteDailyLog, updateDailyLogNutrients) have no dedicated `lib/notion.ts`
// function to delegate to, so they talk to Notion here directly. They mirror —
// byte-for-byte — what the route handlers used to do inline, including the
// exact Notion property names (kept in lock-step with lib/notion.ts) and the
// cache-key invalidation, so self-host behaviour is unchanged.

// camelCase nutrient key → exact Notion number-property name (same map as lib/notion.ts).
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

// HealthProfile field → exact Notion number-property name (same map the
// app/api/health-profile PATCH route used).
const HEALTH_PROFILE_PROP_NAMES: Record<string, string> = {
  weight: "Weight (kg)",
  height: "Height (cm)",
  age: "Age",
  bodyFatPercent: "Body Fat %",
  muscleMass: "Muscle Mass (kg)",
  bmr: "BMR",
  tdee: "TDEE",
  calorieTarget: "Calorie Target",
  proteinTarget: "Protein Target (g)",
  satFatLimit: "Sat Fat Limit (g)",
  stepGoal: "Step Goal",
  targetWeight: "Target Weight (kg)",
  targetBodyFatPercent: "Target Body Fat %",
  expectedMeals: "Expected Meals",
};

// Profile / identity fields written as Notion rich-text (Plan 6). Kept separate
// from the numeric map above because the write path differs (rich_text vs
// number). Reads happen in lib/notion.ts getHealthProfile via getText/getList.
// NOTE: `name` is NOT here — "Name" is the Health Profile DB's *title* property
// (Life-OS convention: every DB's title column is "Name"), and Notion rejects a
// rich_text write to a title property. It's written via the title path below.
const HEALTH_PROFILE_TEXT_PROP_NAMES: Record<string, string> = {
  dietPattern: "Diet Pattern",
  units: "Units",
};

// String-array profile fields. No multi-select helper exists, so these are
// stored comma-joined in a single rich-text property (read back via getList).
const HEALTH_PROFILE_LIST_PROP_NAMES: Record<string, string> = {
  cuisines: "Cuisines",
  avoidFoods: "Avoid Foods",
};

// Module-level Notion client for the inline writes (same construction as
// lib/notion.ts and the former route handlers). Reads NOTION_TOKEN from env.
const notion = new Client({ auth: process.env.NOTION_TOKEN });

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
    getTodayNutrition,
    getNutritionRange,

    // Soft-delete a logged meal by archiving its Notion page. Mirrors the
    // former app/api/nutrition/log/[id] DELETE handler exactly.
    async deleteDailyLog(id: string): Promise<void> {
      await notion.pages.update({ page_id: id, archived: true });
      await cacheInvalidate("nutrition:");
    },

    // Overwrite only the nutrient number-properties of a logged meal. Mirrors
    // the former app/api/nutrition/log/[id] PATCH handler exactly.
    async updateDailyLogNutrients(
      id: string,
      nutrients: NutrientValues
    ): Promise<void> {
      const properties: Record<string, { number: number }> = {};
      for (const key of NUTRIENT_KEYS) {
        const value = (nutrients as unknown as Record<string, number | undefined>)[key];
        // Mirror the create path (nutrientProperties in lib/notion.ts): skip
        // undefined keys rather than coalescing them to 0. Notion rejects
        // `{ number: undefined }` with a validation_error, and a quantity-edit
        // PATCH must not re-write zeros for micros the create path stripped.
        if (value === undefined) continue;
        properties[NUTRIENT_PROP_NAMES[key]] = { number: value };
      }
      await notion.pages.update({
        page_id: id,
        properties: properties as Record<string, never>,
      });
      await cacheInvalidate("nutrition:");
    },

    // ── Health Profile ─────────────────────────────────────
    getHealthProfile,

    // Patch the provided numeric fields of the health-profile page. Mirrors the
    // former app/api/health-profile PATCH handler exactly.
    async updateHealthProfile(
      id: string,
      updates: Partial<Omit<HealthProfile, "id">>
    ): Promise<void> {
      const u = updates as Record<string, unknown>;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const properties: Record<string, any> = {};
      // Display name → the DB's "Name" title property (not rich_text).
      if (u.name !== undefined) {
        properties["Name"] = { title: [{ text: { content: String(u.name ?? "") } }] };
      }
      // Numeric fields → Notion number properties.
      for (const [jsKey, notionKey] of Object.entries(
        HEALTH_PROFILE_PROP_NAMES
      )) {
        if (u[jsKey] !== undefined) {
          properties[notionKey] = { number: u[jsKey] as number };
        }
      }
      // Free-string profile fields → rich-text.
      for (const [jsKey, notionKey] of Object.entries(
        HEALTH_PROFILE_TEXT_PROP_NAMES
      )) {
        if (u[jsKey] !== undefined) {
          properties[notionKey] = {
            rich_text: [{ text: { content: String(u[jsKey] ?? "") } }],
          };
        }
      }
      // String-array fields → comma-joined rich-text (no multi-select helper).
      for (const [jsKey, notionKey] of Object.entries(
        HEALTH_PROFILE_LIST_PROP_NAMES
      )) {
        if (u[jsKey] !== undefined) {
          const arr = (u[jsKey] as string[]) ?? [];
          properties[notionKey] = {
            rich_text: [{ text: { content: arr.join(", ") } }],
          };
        }
      }
      await notion.pages.update({
        page_id: id,
        properties: properties as Record<string, never>,
      });
      await cacheInvalidate("health-profile");
    },

    // ── Cycle ──────────────────────────────────────────────
    getCycleEntries,
    createCycleEntry,
    updateCycleEntry,
    deleteCycleEntry,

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

    // ── Push Subscriptions ───────────────────────────────────
    getPushSubscriptions,
    savePushSubscription,
    deletePushSubscription,
    markNudgesSent,

    // ── Weight log ───────────────────────────────────────────
    getWeightEntries,
    upsertWeightEntry,
    async isWeightLogConfigured(): Promise<boolean> {
      return isWeightLogConfiguredSync();
    },

    // ── Saved Meals (combos) ──────────────────────────────────
    getSavedMeals,
    createSavedMeal,
    deleteSavedMeal,
    async isSavedMealsConfigured(): Promise<boolean> {
      return isSavedMealsConfiguredSync();
    },

    // ── Skin photos ──────────────────────────────────────────
    uploadSkinPhoto,
    getSkinPhotos,
    deleteSkinPhoto,
    async isSkinPhotosConfigured(): Promise<boolean> {
      return isSkinPhotosConfiguredSync();
    },
  };
}
