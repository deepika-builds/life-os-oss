/**
 * Seeds Food Library with accurate nutritional data for Deepika's staples.
 * Sources: IFCT 2017 (Indian Food Composition Tables), NIN Hyderabad, USDA
 * Run with: npx tsx scripts/seed-foods-accurate.ts
 */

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
  brand?: string;
  nutrients: Record<string, number>;
}

// ── Accurate nutritional data ─────────────────────────────
// All values are per the described portion (not per 100g)

const FOODS: SeedFood[] = [
  // ── BREAKFAST ───────────────────────────────────────────
  {
    name: "Overnight Oats",
    category: "Breakfast",
    cuisine: "Other",
    servingSize: 300,
    customPortion: "1 bowl (50g oats, 10g chia, 10g mixed nuts, 150ml milk)",
    frequency: "Daily Staple",
    source: "Home-cooked",
    // 50g rolled oats + 10g chia seeds + 10g almonds/walnuts + 150ml toned milk
    nutrients: {
      Calories: 410, Protein: 16, Carbs: 48, Fat: 16, Fiber: 9,
      Sugar: 10, "Saturated Fat": 3.5, Iron: 4.2, Zinc: 2.8,
      Magnesium: 95, Calcium: 250, B12: 0.5, "Vitamin D": 0,
      Folate: 35, Potassium: 420, Sodium: 85,
    },
  },
  {
    name: "Sourdough Toast (2 slices) with Butter",
    category: "Breakfast",
    cuisine: "Continental",
    servingSize: 90,
    customPortion: "2 slices (~70g bread) + 10g butter",
    frequency: "Regular",
    source: "Packaged",
    // 2 slices sourdough (~35g each) + 10g butter
    nutrients: {
      Calories: 250, Protein: 7, Carbs: 36, Fat: 9, Fiber: 1.5,
      Sugar: 2, "Saturated Fat": 4.5, Iron: 1.8, Zinc: 0.7,
      Magnesium: 15, Calcium: 25, B12: 0, "Vitamin D": 0,
      Folate: 28, Potassium: 65, Sodium: 380,
    },
  },
  {
    name: "Idli (3 pieces) with Chutney",
    category: "Breakfast",
    cuisine: "South Indian",
    servingSize: 210,
    customPortion: "3 idlis (~60g each) + coconut chutney",
    frequency: "Regular",
    source: "Home-cooked",
    // 3 medium idlis (rice-urad batter, steamed) + 30g coconut chutney
    nutrients: {
      Calories: 290, Protein: 8, Carbs: 50, Fat: 6, Fiber: 2,
      Sugar: 1.5, "Saturated Fat": 3, Iron: 1.5, Zinc: 1.2,
      Magnesium: 25, Calcium: 30, B12: 0, "Vitamin D": 0,
      Folate: 15, Potassium: 120, Sodium: 450,
    },
  },
  {
    name: "Dosa (2) with Chutney & Sambar",
    category: "Breakfast",
    cuisine: "South Indian",
    servingSize: 280,
    customPortion: "2 plain dosas + coconut chutney + small bowl sambar",
    frequency: "Regular",
    source: "Home-cooked",
    // 2 dosas (rice-urad, pan-fried with ~5ml oil each) + chutney + 100ml sambar
    nutrients: {
      Calories: 380, Protein: 11, Carbs: 55, Fat: 13, Fiber: 4,
      Sugar: 3, "Saturated Fat": 3.5, Iron: 2.5, Zinc: 1.5,
      Magnesium: 40, Calcium: 45, B12: 0, "Vitamin D": 0,
      Folate: 25, Potassium: 280, Sodium: 520,
    },
  },
  {
    name: "Upma",
    category: "Breakfast",
    cuisine: "South Indian",
    servingSize: 250,
    customPortion: "1 bowl (semolina with vegetables)",
    frequency: "Regular",
    source: "Home-cooked",
    // 60g rava + 10ml oil + mixed vegetables + tempering
    nutrients: {
      Calories: 310, Protein: 8, Carbs: 44, Fat: 12, Fiber: 3,
      Sugar: 2, "Saturated Fat": 2, Iron: 2, Zinc: 1,
      Magnesium: 30, Calcium: 25, B12: 0, "Vitamin D": 0,
      Folate: 20, Potassium: 150, Sodium: 480,
    },
  },
  {
    name: "Boiled Eggs (2)",
    category: "Breakfast",
    cuisine: "Other",
    servingSize: 120,
    customPortion: "2 whole boiled eggs",
    frequency: "Regular",
    source: "Home-cooked",
    nutrients: {
      Calories: 156, Protein: 13, Carbs: 1, Fat: 11, Fiber: 0,
      Sugar: 0.5, "Saturated Fat": 3.3, Iron: 1.8, Zinc: 1.3,
      Magnesium: 12, Calcium: 56, B12: 1.1, "Vitamin D": 82,
      Folate: 44, Potassium: 126, Sodium: 124,
    },
  },

  // ── LUNCH / DINNER ──────────────────────────────────────
  {
    name: "Dal Rice (Andhra style)",
    category: "Lunch",
    cuisine: "Andhra",
    servingSize: 400,
    customPortion: "1 plate (150g cooked rice + 150ml dal + ghee)",
    frequency: "Daily Staple",
    source: "Home-cooked",
    // 150g cooked white rice + 150ml toor dal (with tempering, oil) + 5g ghee
    nutrients: {
      Calories: 480, Protein: 15, Carbs: 74, Fat: 13, Fiber: 5,
      Sugar: 3, "Saturated Fat": 4.5, Iron: 3.2, Zinc: 2,
      Magnesium: 55, Calcium: 40, B12: 0, "Vitamin D": 0,
      Folate: 95, Potassium: 380, Sodium: 550,
    },
  },
  {
    name: "Sambar Rice",
    category: "Lunch",
    cuisine: "South Indian",
    servingSize: 400,
    customPortion: "1 plate (150g rice + 200ml sambar)",
    frequency: "Regular",
    source: "Home-cooked",
    // 150g cooked rice + 200ml sambar (toor dal, mixed vegetables, tamarind)
    nutrients: {
      Calories: 440, Protein: 14, Carbs: 70, Fat: 11, Fiber: 7,
      Sugar: 4, "Saturated Fat": 2.5, Iron: 3.5, Zinc: 1.8,
      Magnesium: 50, Calcium: 55, B12: 0, "Vitamin D": 0,
      Folate: 85, Potassium: 460, Sodium: 620,
    },
  },
  {
    name: "Curd Rice",
    category: "Lunch",
    cuisine: "South Indian",
    servingSize: 300,
    customPortion: "1 bowl (150g rice + 100g curd + tempering)",
    frequency: "Regular",
    source: "Home-cooked",
    // 150g cooked rice + 100g curd + mustard tempering + pomegranate
    nutrients: {
      Calories: 320, Protein: 10, Carbs: 52, Fat: 8, Fiber: 1,
      Sugar: 5, "Saturated Fat": 4, Iron: 0.8, Zinc: 1,
      Magnesium: 25, Calcium: 160, B12: 0.4, "Vitamin D": 0,
      Folate: 18, Potassium: 210, Sodium: 380,
    },
  },
  {
    name: "Rasam Rice",
    category: "Lunch",
    cuisine: "South Indian",
    servingSize: 350,
    customPortion: "1 plate (150g rice + 200ml rasam)",
    frequency: "Regular",
    source: "Home-cooked",
    // 150g rice + 200ml rasam (tomato, tamarind, pepper, garlic)
    nutrients: {
      Calories: 310, Protein: 8, Carbs: 60, Fat: 5, Fiber: 3,
      Sugar: 4, "Saturated Fat": 1, Iron: 2, Zinc: 1,
      Magnesium: 30, Calcium: 25, B12: 0, "Vitamin D": 0,
      Folate: 30, Potassium: 300, Sodium: 500,
    },
  },
  {
    name: "Chapati (2) with Curry",
    category: "Dinner",
    cuisine: "South Indian",
    servingSize: 250,
    customPortion: "2 chapatis (~60g each cooked) + 150ml mixed veg curry",
    frequency: "Daily Staple",
    source: "Home-cooked",
    // 2 whole wheat chapatis (30g flour each) + 150ml veg curry with oil
    nutrients: {
      Calories: 390, Protein: 12, Carbs: 52, Fat: 14, Fiber: 6,
      Sugar: 4, "Saturated Fat": 3, Iron: 3.5, Zinc: 1.8,
      Magnesium: 45, Calcium: 50, B12: 0, "Vitamin D": 0,
      Folate: 30, Potassium: 320, Sodium: 480,
    },
  },
  {
    name: "Egg Curry (2 eggs, Andhra style)",
    category: "Dinner",
    cuisine: "Andhra",
    servingSize: 250,
    customPortion: "2 eggs in spicy onion-tomato gravy",
    frequency: "Regular",
    source: "Home-cooked",
    // 2 boiled eggs + Andhra-style masala gravy (onion, tomato, oil, spices)
    nutrients: {
      Calories: 295, Protein: 18, Carbs: 10, Fat: 21, Fiber: 2,
      Sugar: 4, "Saturated Fat": 5.5, Iron: 3, Zinc: 1.8,
      Magnesium: 25, Calcium: 75, B12: 1.2, "Vitamin D": 82,
      Folate: 55, Potassium: 300, Sodium: 520,
    },
  },
  {
    name: "Paneer Curry (100g paneer)",
    category: "Dinner",
    cuisine: "North Indian",
    servingSize: 250,
    customPortion: "1 serving (100g paneer in gravy)",
    frequency: "Regular",
    source: "Home-cooked",
    // 100g paneer + onion-tomato gravy + oil
    nutrients: {
      Calories: 350, Protein: 20, Carbs: 10, Fat: 26, Fiber: 1.5,
      Sugar: 4, "Saturated Fat": 14, Iron: 1.5, Zinc: 1.5,
      Magnesium: 20, Calcium: 420, B12: 0.8, "Vitamin D": 0,
      Folate: 30, Potassium: 180, Sodium: 450,
    },
  },

  // ── SNACKS & BEVERAGES ──────────────────────────────────
  {
    name: "Whey Protein Shake (1 scoop)",
    category: "Beverage",
    cuisine: "Other",
    servingSize: 300,
    customPortion: "1 scoop (30g) with 250ml water",
    frequency: "Daily Staple",
    source: "Packaged",
    // Generic whey concentrate, 1 scoop ~30g
    nutrients: {
      Calories: 120, Protein: 24, Carbs: 3, Fat: 1.5, Fiber: 0,
      Sugar: 1.5, "Saturated Fat": 0.8, Iron: 0.5, Zinc: 1,
      Magnesium: 20, Calcium: 120, B12: 0.6, "Vitamin D": 0,
      Folate: 0, Potassium: 150, Sodium: 130,
    },
  },
  {
    name: "Chai (with milk & sugar)",
    category: "Beverage",
    cuisine: "Other",
    servingSize: 150,
    customPortion: "1 cup (100ml milk, 50ml water, 1 tsp sugar)",
    frequency: "Daily Staple",
    source: "Home-cooked",
    nutrients: {
      Calories: 90, Protein: 3.5, Carbs: 12, Fat: 3.5, Fiber: 0,
      Sugar: 10, "Saturated Fat": 2, Iron: 0.2, Zinc: 0.4,
      Magnesium: 12, Calcium: 120, B12: 0.3, "Vitamin D": 0,
      Folate: 5, Potassium: 150, Sodium: 50,
    },
  },
  {
    name: "Black Coffee",
    category: "Beverage",
    cuisine: "Other",
    servingSize: 200,
    customPortion: "1 cup, no milk no sugar",
    frequency: "Regular",
    source: "Home-cooked",
    nutrients: {
      Calories: 5, Protein: 0.3, Carbs: 0, Fat: 0, Fiber: 0,
      Sugar: 0, "Saturated Fat": 0, Iron: 0.1, Zinc: 0.05,
      Magnesium: 7, Calcium: 5, B12: 0, "Vitamin D": 0,
      Folate: 5, Potassium: 116, Sodium: 5,
    },
  },
  {
    name: "Banana",
    category: "Snack",
    cuisine: "Other",
    servingSize: 120,
    customPortion: "1 medium banana",
    frequency: "Regular",
    source: "Home-cooked",
    nutrients: {
      Calories: 105, Protein: 1.3, Carbs: 27, Fat: 0.4, Fiber: 3.1,
      Sugar: 14, "Saturated Fat": 0.1, Iron: 0.3, Zinc: 0.2,
      Magnesium: 32, Calcium: 6, B12: 0, "Vitamin D": 0,
      Folate: 24, Potassium: 422, Sodium: 1,
    },
  },
  {
    name: "Mixed Nuts (30g)",
    category: "Snack",
    cuisine: "Other",
    servingSize: 30,
    customPortion: "1 small handful (~30g almonds, cashews, walnuts)",
    frequency: "Regular",
    source: "Packaged",
    // Approx 10g almonds + 10g cashews + 10g walnuts
    nutrients: {
      Calories: 180, Protein: 5, Carbs: 8, Fat: 15, Fiber: 2,
      Sugar: 1.5, "Saturated Fat": 2, Iron: 1, Zinc: 1,
      Magnesium: 45, Calcium: 30, B12: 0, "Vitamin D": 0,
      Folate: 10, Potassium: 150, Sodium: 3,
    },
  },
  {
    name: "Apple",
    category: "Snack",
    cuisine: "Other",
    servingSize: 180,
    customPortion: "1 medium apple",
    frequency: "Regular",
    source: "Home-cooked",
    nutrients: {
      Calories: 95, Protein: 0.5, Carbs: 25, Fat: 0.3, Fiber: 4.4,
      Sugar: 19, "Saturated Fat": 0, Iron: 0.2, Zinc: 0.1,
      Magnesium: 9, Calcium: 11, B12: 0, "Vitamin D": 0,
      Folate: 5, Potassium: 195, Sodium: 2,
    },
  },

  // ── RICE ADDITIONS ──────────────────────────────────────
  {
    name: "Plain White Rice (1 serving)",
    category: "Lunch",
    cuisine: "South Indian",
    servingSize: 150,
    customPortion: "1 serving cooked rice (~60g raw)",
    frequency: "Daily Staple",
    source: "Home-cooked",
    nutrients: {
      Calories: 205, Protein: 4, Carbs: 45, Fat: 0.5, Fiber: 0.5,
      Sugar: 0, "Saturated Fat": 0.1, Iron: 0.5, Zinc: 0.5,
      Magnesium: 12, Calcium: 10, B12: 0, "Vitamin D": 0,
      Folate: 5, Potassium: 55, Sodium: 1,
    },
  },
];

async function main() {
  // First, clear existing foods (from previous seed)
  console.log("Clearing existing Food Library entries...");
  const existing = await notion.databases.query({ database_id: DB_ID });
  for (const page of existing.results) {
    await notion.pages.update({ page_id: page.id, archived: true });
  }
  console.log(`  Archived ${existing.results.length} existing entries\n`);

  console.log(`Seeding ${FOODS.length} foods with accurate nutrition data...\n`);

  for (const food of FOODS) {
    const properties: Record<string, any> = {
      Name: { title: [{ text: { content: food.name } }] },
      Category: { select: { name: food.category } },
      Cuisine: { select: { name: food.cuisine } },
      "Serving Size (g/ml)": { number: food.servingSize },
      "Custom Portion": { rich_text: [{ text: { content: food.customPortion } }] },
      Frequency: { select: { name: food.frequency } },
      Source: { select: { name: food.source } },
    };

    if (food.brand) {
      properties["Brand"] = { rich_text: [{ text: { content: food.brand } }] };
    }

    for (const [key, val] of Object.entries(food.nutrients)) {
      properties[key] = { number: val };
    }

    await notion.pages.create({
      parent: { database_id: DB_ID },
      properties,
    });

    const cals = food.nutrients.Calories;
    const prot = food.nutrients.Protein;
    const fiber = food.nutrients.Fiber;
    console.log(`  + ${food.name.padEnd(40)} ${String(cals).padStart(4)} kcal | ${String(prot).padStart(4)}g P | ${String(fiber).padStart(4)}g F`);
  }

  console.log(`\n✓ Done! ${FOODS.length} foods seeded with accurate data.`);
  console.log("\nDaily Staples (auto-shown in Quick Log):");
  FOODS.filter(f => f.frequency === "Daily Staple").forEach(f => {
    console.log(`  - ${f.name}: ${f.nutrients.Calories} kcal, ${f.nutrients.Protein}g protein`);
  });
}

main().catch(console.error);
