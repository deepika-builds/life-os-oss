/**
 * Creates all 13 Life OS Notion databases under the specified parent page.
 * Run with: npx tsx scripts/setup-notion-databases.ts
 *
 * Reads NOTION_TOKEN from .env.local
 * Writes database IDs back to .env.local
 */

import { Client } from "@notionhq/client";
import * as dotenv from "dotenv";
import * as fs from "fs";
import * as path from "path";

dotenv.config({ path: ".env.local" });

const notion = new Client({ auth: process.env.NOTION_TOKEN });
// The Notion page all databases are created under. Create an empty page in
// your workspace, share it with your integration, and put its 32-char id in
// NOTION_PARENT_PAGE_ID (see .env.example).
const PARENT_PAGE_ID = process.env.NOTION_PARENT_PAGE_ID ?? "";
if (!PARENT_PAGE_ID) {
  console.error("NOTION_PARENT_PAGE_ID is not set — add it to .env.local (the Notion page your databases will live under).");
  process.exit(1);
}

// ── Property builder helpers ─────────────────────────────

type PropDef = Record<string, any>;

function title(): any { return { title: {} }; }
function richText(): any { return { rich_text: {} }; }
function num(): any { return { number: {} }; }
function checkbox(): any { return { checkbox: {} }; }
function dateProp(): any { return { date: {} }; }
function urlProp(): any { return { url: {} }; }
function select(...options: string[]): any {
  return { select: { options: options.map((name) => ({ name })) } };
}
function multiSelect(...options: string[]): any {
  return { multi_select: { options: options.map((name) => ({ name })) } };
}
// Files & media property (Track 1b, Task 1) — used by Skin Photos' "Photo"
// column. No config object needed (unlike select/multiSelect's options).
function files(): any { return { files: {} }; }

// All 16 nutrient properties (used across Food Library, Meal Log Items, Daily Nutrition Log)
function nutrientProps(): PropDef {
  return {
    "Calories": num(), "Protein": num(), "Carbs": num(), "Fat": num(),
    "Fiber": num(), "Sugar": num(), "Saturated Fat": num(),
    "Iron": num(), "Zinc": num(), "Magnesium": num(), "Calcium": num(),
    "B12": num(), "Vitamin D": num(), "Folate": num(),
    "Potassium": num(), "Sodium": num(),
  };
}

// ── Database definitions ─────────────────────────────────

interface DBDef {
  name: string;
  envKey?: string; // if set, write the DB ID to .env.local under this key
  properties: PropDef;
  icon?: string;
}

const databases: DBDef[] = [
  // ─── Phase 1 (active) ───────────────────────────────
  {
    name: "Food Library",
    envKey: "NOTION_FOOD_LIBRARY_DB",
    icon: "🍽️",
    properties: {
      "Name": title(),
      "Category": select("Breakfast", "Lunch", "Dinner", "Snack", "Beverage"),
      "Cuisine": select("South Indian", "Andhra", "North Indian", "Continental", "Other"),
      "Serving Size (g/ml)": num(),
      "Custom Portion": richText(),
      ...nutrientProps(),
      "Frequency": select("Daily Staple", "Regular", "Occasional"),
      "Source": select("Home-cooked", "Restaurant", "Packaged"),
      "Brand": richText(),
      "Notes": richText(),
    },
  },
  {
    name: "Daily Nutrition Log",
    envKey: "NOTION_DAILY_NUTRITION_LOG_DB",
    icon: "📋",
    properties: {
      "Name": title(),
      "Date": dateProp(),
      "Meal Type": select("Breakfast", "Lunch", "Dinner", "Snack", "Whey"),
      "Input Method": select("Voice", "Image", "Quick Log", "Manual"),
      ...nutrientProps(),
      "Hunger Level": num(),
      "Notes": richText(),
    },
  },
  {
    name: "Health Profile",
    envKey: "NOTION_HEALTH_PROFILE_DB",
    icon: "💪",
    properties: {
      "Name": title(),
      "Weight (kg)": num(),
      "Height (cm)": num(),
      "Age": num(),
      "Body Fat %": num(),
      "Muscle Mass (kg)": num(),
      "BMR": num(),
      "TDEE": num(),
      "Calorie Target": num(),
      "Protein Target (g)": num(),
      "Sat Fat Limit (g)": num(),
      "Step Goal": num(),
      "Target Weight (kg)": num(),
      "Target Body Fat %": num(),
    },
  },

  // ─── Phase 2 (create now, use later) ─────────────────
  {
    name: "Meal Plans",
    icon: "🗓️",
    properties: {
      "Name": title(),
      "Week": dateProp(),
      "Day": select("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"),
      "Meal Slot": select("Breakfast", "Lunch", "Dinner", "Snack"),
      "For Whom": multiSelect("Deepika", "Husband", "Both"),
      "Deepika Portion": num(),
      "Calories (Deepika)": num(),
      "Prep Notes": richText(),
    },
  },
  {
    name: "Grocery List",
    icon: "🛒",
    properties: {
      "Item": title(),
      "Quantity": num(),
      "Unit": select("kg", "g", "L", "ml", "pieces", "pack"),
      "Category": select("Produce", "Dairy", "Grains", "Protein", "Spices", "Packaged", "Other"),
      "Swiggy Status": select("Not Added", "In Cart", "Ordered", "Delivered"),
      "Recurring": checkbox(),
    },
  },

  // ─── Phase 3 (create now, use later) ─────────────────
  {
    name: "Fitness Log",
    icon: "🏃",
    properties: {
      "Name": title(),
      "Date": dateProp(),
      "Steps": num(),
      "Active Calories": num(),
      "Resting Calories": num(),
      "Total Calories Burned": num(),
      "Workout Type": select("Walk", "Run", "Gym", "Yoga", "Other"),
      "Workout Duration (min)": num(),
      "Avg Heart Rate": num(),
      "Max Heart Rate": num(),
      "Move Ring %": num(),
      "Exercise Ring %": num(),
      "Stand Ring %": num(),
      "VO2 Max": num(),
      "Source": select("Apple Health", "Manual"),
    },
  },
  {
    name: "Wellness Log",
    icon: "🧘",
    properties: {
      "Name": title(),
      "Date": dateProp(),
      "Time": richText(),
      "Mood Score": select("1", "2", "3", "4", "5"),
      "Mood Tags": multiSelect("Anxious", "Energetic", "Calm", "Foggy", "Irritable", "Happy", "Tired", "Focused"),
      "Journal Entry": richText(),
      "Journal Prompt": richText(),
      "Meditation Done": checkbox(),
      "Meditation Duration (min)": num(),
      "Meditation Type": select("Guided", "Unguided", "Breathing"),
      "Cycle Phase": select("Menstrual", "Follicular", "Ovulation", "Luteal"),
    },
  },
  {
    name: "Skincare Log",
    icon: "✨",
    properties: {
      "Name": title(),
      "Date": dateProp(),
      "AM Done": checkbox(),
      "AM Products": multiSelect("Salicylic Acid Wash", "Toner", "Hyaluronic Acid", "Moisturizer", "Sunscreen"),
      "PM Done": checkbox(),
      "PM Products": multiSelect("Cleanser", "Toner", "Serum", "Treatment", "Moisturizer"),
      "Skin Notes": richText(),
      "Photo Reference": urlProp(),
    },
  },
  {
    name: "Product Inventory",
    icon: "🧴",
    properties: {
      "Product Name": title(),
      "Purpose": select("Cleanser", "Toner", "Serum", "Moisturizer", "Sunscreen", "Treatment"),
      "Routine": select("AM", "PM", "Both"),
      "Started Date": dateProp(),
      "Expires": dateProp(),
      "Status": select("Active", "Finished", "Discontinued"),
      "Notes": richText(),
    },
  },

  // ─── Phase 4 (create now, use later) ─────────────────
  {
    name: "Blood Reports",
    icon: "🩸",
    properties: {
      "Name": title(),
      "Date": dateProp(),
      "Total Cholesterol": num(),
      "HDL": num(),
      "LDL": num(),
      "Triglycerides": num(),
      "Iron": num(),
      "B12": num(),
      "Vitamin D": num(),
      "Thyroid TSH": num(),
      "Fasting Blood Sugar": num(),
      "HbA1c": num(),
      "Notes": richText(),
    },
  },
  {
    name: "BCA History",
    icon: "📊",
    properties: {
      "Name": title(),
      "Date": dateProp(),
      "Weight (kg)": num(),
      "Body Fat %": num(),
      "Muscle Mass (kg)": num(),
      "Visceral Fat": num(),
      "BMR": num(),
      "Bone Mass (kg)": num(),
      "Body Water %": num(),
      "Notes": richText(),
    },
  },
  {
    name: "Cycle Tracker",
    icon: "🌙",
    properties: {
      "Name": title(),
      "Cycle Number": num(),
      "Period Start": dateProp(),
      "Period End": dateProp(),
      "Period Length (days)": num(),
      "Cycle Length (days)": num(),
      "Current Phase": select("Menstrual", "Follicular", "Ovulation", "Luteal"),
      "Symptoms": multiSelect("Cramps", "Bloating", "Headache", "Fatigue", "Breast tenderness", "Acne"),
      // Date-stamped symptom history (Track 1b): JSON string, chunked across
      // rich_text segments the same way as Saved Meals' "Items" column (see
      // lib/notion-text.ts splitForRichText). The "Symptoms" multi-select
      // above is untouched — this is a separate, additive column.
      "Symptom Log": richText(),
      "Mood": select("1", "2", "3", "4", "5"),
      "Energy": select("1", "2", "3", "4", "5"),
      "Notes": richText(),
    },
  },

  // ─── Phase D (reminders + push) ───────────────────────
  {
    name: "Push Subscriptions",
    envKey: "NOTION_PUSH_SUBSCRIPTIONS_DB",
    icon: "🔔",
    properties: {
      // Title/natural key — a browser mints one endpoint per subscription.
      "Endpoint": title(),
      "P256dh": richText(),
      "Auth": richText(),
      // Nudge-dedupe state: kinds sent on Sent Date (one-day window). Sent
      // Kinds is a JSON-array string (see lib/notion.ts markNudgesSent).
      "Sent Date": richText(),
      "Sent Kinds": richText(),
    },
  },

  // ─── Track 1b (weight log) ─────────────────────────────
  {
    name: "Weight Log",
    envKey: "NOTION_WEIGHT_LOG_DB",
    icon: "⚖️",
    properties: {
      // Generic title (Life-OS convention) set to the date string; "Date" is
      // the real date-typed property range queries filter on.
      "Name": title(),
      "Date": dateProp(),
      "Weight (kg)": num(),
    },
  },

  // ─── Track 1b (saved meals / combos) ────────────────────
  {
    name: "Saved Meals",
    envKey: "NOTION_SAVED_MEALS_DB",
    icon: "🍱",
    properties: {
      // Title = the combo's display name (no natural upsert key — every save
      // is a new row). Items is a JSON-array string, chunked across multiple
      // rich_text segments when it exceeds Notion's 2000-char-per-segment
      // cap (see lib/saved-meals.ts splitForRichText).
      "Name": title(),
      "Items": richText(),
    },
  },

  // ─── Track 1b (skin progress photos) ────────────────────
  {
    name: "Skin Photos",
    envKey: "NOTION_SKIN_PHOTOS_DB",
    icon: "📸",
    properties: {
      // Generic title (Life-OS convention) set to the date string, same
      // pattern as Weight Log's "Name"; "Date" is the real date-typed
      // property getSkinPhotos sorts on.
      "Name": title(),
      "Date": dateProp(),
      // The blob itself — written via the file_uploads orchestration
      // (lib/skin-photos.ts), not a direct property write like every other
      // column in this script.
      "Photo": files(),
    },
  },
];

// ── Meal Log Items needs relations, so it's created after Food Library + Daily Nutrition Log
// We'll add it after those are created.

// ── Main ─────────────────────────────────────────────────

async function createDatabase(def: DBDef): Promise<string> {
  const response = await notion.databases.create({
    parent: { type: "page_id", page_id: PARENT_PAGE_ID },
    title: [{ type: "text", text: { content: def.name } }],
    icon: def.icon ? { type: "emoji", emoji: def.icon as any } : undefined,
    properties: def.properties as any,
  });
  return response.id;
}

async function main() {
  console.log("Creating Life OS Notion databases...\n");

  const dbIds: Record<string, string> = {};

  // Create all standard databases
  for (const def of databases) {
    process.stdout.write(`  Creating "${def.name}"...`);
    try {
      const id = await createDatabase(def);
      console.log(` ✓ ${id}`);
      if (def.envKey) {
        dbIds[def.envKey] = id;
      }
      // Store IDs by name for relation setup
      dbIds[def.name] = id;
    } catch (err: any) {
      console.log(` ✗ ${err.message}`);
      process.exit(1);
    }
  }

  // Create Meal Log Items with relations to Food Library and Daily Nutrition Log
  process.stdout.write(`  Creating "Meal Log Items"...`);
  try {
    const mealLogItemsId = await createDatabase({
      name: "Meal Log Items",
      icon: "🍴",
      properties: {
        "Name": title(),
        "Daily Log": {
          relation: {
            database_id: dbIds["Daily Nutrition Log"],
            single_property: {},
          },
        },
        "Food Item": {
          relation: {
            database_id: dbIds["Food Library"],
            single_property: {},
          },
        },
        "Quantity": num(),
        "Portion Description": richText(),
        ...nutrientProps(),
      },
    });
    console.log(` ✓ ${mealLogItemsId}`);
    dbIds["NOTION_MEAL_LOG_ITEMS_DB"] = mealLogItemsId;
  } catch (err: any) {
    console.log(` ✗ ${err.message}`);
    process.exit(1);
  }

  // Add relations to Meal Plans (→ Food Library) and Grocery List (→ Meal Plans)
  // These are Phase 2 so we skip relation setup for now

  console.log("\n✓ All 16 databases created!\n");

  // Update .env.local with database IDs
  const envPath = path.resolve(".env.local");
  let envContent = fs.readFileSync(envPath, "utf-8");

  const envUpdates: Record<string, string> = {
    NOTION_FOOD_LIBRARY_DB: dbIds["NOTION_FOOD_LIBRARY_DB"],
    NOTION_MEAL_LOG_ITEMS_DB: dbIds["NOTION_MEAL_LOG_ITEMS_DB"],
    NOTION_DAILY_NUTRITION_LOG_DB: dbIds["NOTION_DAILY_NUTRITION_LOG_DB"],
    NOTION_HEALTH_PROFILE_DB: dbIds["NOTION_HEALTH_PROFILE_DB"],
    NOTION_PUSH_SUBSCRIPTIONS_DB: dbIds["NOTION_PUSH_SUBSCRIPTIONS_DB"],
    NOTION_WEIGHT_LOG_DB: dbIds["NOTION_WEIGHT_LOG_DB"],
  };

  for (const [key, value] of Object.entries(envUpdates)) {
    const regex = new RegExp(`^${key}=.*$`, "m");
    if (regex.test(envContent)) {
      envContent = envContent.replace(regex, `${key}=${value}`);
    } else {
      envContent += `\n${key}=${value}`;
    }
  }

  fs.writeFileSync(envPath, envContent);
  console.log("✓ Updated .env.local with database IDs:\n");
  for (const [key, value] of Object.entries(envUpdates)) {
    console.log(`  ${key}=${value}`);
  }

  // Also create a default Health Profile record
  console.log("\n  Creating default Health Profile record...");
  try {
    await notion.pages.create({
      parent: { database_id: dbIds["NOTION_HEALTH_PROFILE_DB"] },
      properties: {
        "Name": { title: [{ text: { content: "Deepika" } }] },
        "Step Goal": { number: 10000 },
        "Calorie Target": { number: 1800 },
        "Protein Target (g)": { number: 90 },
        "Sat Fat Limit (g)": { number: 13 },
      } as any,
    });
    console.log("  ✓ Default profile created (update with your actual values in the app)\n");
  } catch (err: any) {
    console.log(`  ✗ ${err.message}\n`);
  }

  console.log("Done! Next steps:");
  console.log("  1. Run: npx tsx scripts/seed-foods.ts (to seed your regular meals)");
  console.log("  2. Run: npm run dev (to start the app)");
  console.log("  3. Open: http://localhost:3000 (PIN: 1234)");
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
