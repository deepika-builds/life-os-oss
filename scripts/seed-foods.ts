// scripts/seed-foods.ts
// Run with: npx tsx scripts/seed-foods.ts
// Seeds Deepika's regular meals into the Food Library

import { Client } from "@notionhq/client";
import * as dotenv from "dotenv";
dotenv.config({ path: ".env.local" });

const notion = new Client({ auth: process.env.NOTION_TOKEN });
const DB_ID = process.env.NOTION_FOOD_LIBRARY_DB!;

interface SeedFood {
  name: string;
  category: string;
  cuisine: string;
  servingSize: number;
  customPortion: string;
  frequency: string;
  source: string;
  nutrients: Record<string, number>;
}

// Deepika's regular meals — quantities are estimates, review and adjust as needed
const SEED_FOODS: SeedFood[] = [
  {
    name: "Overnight Oats (Deepika's recipe)",
    category: "Breakfast",
    cuisine: "Other",
    servingSize: 250,
    customPortion: "1 bowl",
    frequency: "Daily Staple",
    source: "Home-cooked",
    nutrients: {
      Calories: 380, Protein: 14, Carbs: 52, Fat: 14, Fiber: 8,
      Sugar: 10, "Saturated Fat": 2, Iron: 3.5, Zinc: 2.5,
      Magnesium: 80, Calcium: 200, B12: 0.5, "Vitamin D": 0,
      Folate: 30, Potassium: 350, Sodium: 100,
    },
  },
  {
    name: "Whey Protein Shake",
    category: "Beverage",
    cuisine: "Other",
    servingSize: 300,
    customPortion: "1 scoop with water",
    frequency: "Daily Staple",
    source: "Packaged",
    nutrients: {
      Calories: 120, Protein: 24, Carbs: 3, Fat: 1.5, Fiber: 0,
      Sugar: 2, "Saturated Fat": 0.5, Iron: 0, Zinc: 0,
      Magnesium: 0, Calcium: 100, B12: 0, "Vitamin D": 0,
      Folate: 0, Potassium: 0, Sodium: 150,
    },
  },
  {
    name: "Dal Rice (Andhra style)",
    category: "Lunch",
    cuisine: "Andhra",
    servingSize: 400,
    customPortion: "1 plate (rice + dal)",
    frequency: "Daily Staple",
    source: "Home-cooked",
    nutrients: {
      Calories: 450, Protein: 16, Carbs: 72, Fat: 10, Fiber: 6,
      Sugar: 3, "Saturated Fat": 2, Iron: 3, Zinc: 2,
      Magnesium: 50, Calcium: 40, B12: 0, "Vitamin D": 0,
      Folate: 100, Potassium: 400, Sodium: 600,
    },
  },
  {
    name: "Chapati (2 pieces)",
    category: "Dinner",
    cuisine: "South Indian",
    servingSize: 120,
    customPortion: "2 chapatis",
    frequency: "Regular",
    source: "Home-cooked",
    nutrients: {
      Calories: 240, Protein: 8, Carbs: 40, Fat: 6, Fiber: 4,
      Sugar: 1, "Saturated Fat": 1, Iron: 2.5, Zinc: 1,
      Magnesium: 30, Calcium: 20, B12: 0, "Vitamin D": 0,
      Folate: 20, Potassium: 100, Sodium: 300,
    },
  },
  {
    name: "Sourdough Toast (2 slices)",
    category: "Breakfast",
    cuisine: "Continental",
    servingSize: 80,
    customPortion: "2 slices",
    frequency: "Regular",
    source: "Packaged",
    nutrients: {
      Calories: 200, Protein: 8, Carbs: 36, Fat: 2, Fiber: 2,
      Sugar: 2, "Saturated Fat": 0.5, Iron: 2, Zinc: 0.8,
      Magnesium: 15, Calcium: 20, B12: 0, "Vitamin D": 0,
      Folate: 30, Potassium: 60, Sodium: 340,
    },
  },
  {
    name: "Egg Curry (2 eggs)",
    category: "Dinner",
    cuisine: "Andhra",
    servingSize: 250,
    customPortion: "2 eggs in gravy",
    frequency: "Regular",
    source: "Home-cooked",
    nutrients: {
      Calories: 280, Protein: 18, Carbs: 8, Fat: 20, Fiber: 2,
      Sugar: 3, "Saturated Fat": 5, Iron: 2.5, Zinc: 1.5,
      Magnesium: 20, Calcium: 60, B12: 1.5, "Vitamin D": 80,
      Folate: 50, Potassium: 250, Sodium: 500,
    },
  },
  {
    name: "Sambar Rice",
    category: "Lunch",
    cuisine: "South Indian",
    servingSize: 400,
    customPortion: "1 plate (rice + sambar)",
    frequency: "Regular",
    source: "Home-cooked",
    nutrients: {
      Calories: 420, Protein: 14, Carbs: 68, Fat: 10, Fiber: 8,
      Sugar: 4, "Saturated Fat": 2, Iron: 3, Zinc: 1.5,
      Magnesium: 45, Calcium: 50, B12: 0, "Vitamin D": 0,
      Folate: 80, Potassium: 450, Sodium: 650,
    },
  },
  {
    name: "Curd Rice",
    category: "Lunch",
    cuisine: "South Indian",
    servingSize: 300,
    customPortion: "1 bowl",
    frequency: "Regular",
    source: "Home-cooked",
    nutrients: {
      Calories: 300, Protein: 10, Carbs: 48, Fat: 8, Fiber: 1,
      Sugar: 4, "Saturated Fat": 4, Iron: 0.5, Zinc: 1,
      Magnesium: 25, Calcium: 180, B12: 0.4, "Vitamin D": 0,
      Folate: 15, Potassium: 200, Sodium: 400,
    },
  },
];

async function seed() {
  console.log(`Seeding ${SEED_FOODS.length} foods into Food Library...`);

  for (const food of SEED_FOODS) {
    // Build properties using the EXACT Notion property names from lib/notion.ts
    const properties: Record<string, unknown> = {
      Name: { title: [{ text: { content: food.name } }] },
      Category: { select: { name: food.category } },
      Cuisine: { select: { name: food.cuisine } },
      "Serving Size (g/ml)": { number: food.servingSize },
      "Custom Portion": { rich_text: [{ text: { content: food.customPortion } }] },
      Frequency: { select: { name: food.frequency } },
      Source: { select: { name: food.source } },
    };

    // Add all nutrient properties (keys are already Notion property names)
    for (const [key, val] of Object.entries(food.nutrients)) {
      properties[key] = { number: val };
    }

    await notion.pages.create({
      parent: { database_id: DB_ID },
      properties: properties as Record<string, never>,
    });

    console.log(`  + ${food.name}`);
  }

  console.log("Done! Seeded all foods.");
}

seed().catch(console.error);
