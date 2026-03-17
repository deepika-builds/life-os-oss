/**
 * Seeds Deepika's exact staple meals with precise nutritional data.
 * Run with: npx tsx scripts/seed-deepika-staples.ts
 */

import { Client } from "@notionhq/client";
import * as dotenv from "dotenv";
dotenv.config({ path: ".env.local" });

const notion = new Client({ auth: process.env.NOTION_TOKEN });
const DB_ID = process.env.NOTION_FOOD_LIBRARY_DB!;

interface Food {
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

const FOODS: Food[] = [
  // ── PRE-WORKOUT BREAKFAST ───────────────────────────────
  {
    name: "Sourdough Toast (1 slice, 25g)",
    category: "Breakfast",
    cuisine: "Continental",
    servingSize: 25,
    customPortion: "1 slice (25g)",
    frequency: "Daily Staple",
    source: "Packaged",
    // 25g sourdough bread: ~67 kcal, 2.5g protein, 12.5g carbs, 0.5g fat
    nutrients: {
      Calories: 67, Protein: 2.5, Carbs: 12.5, Fat: 0.5, Fiber: 0.6,
      Sugar: 0.7, "Saturated Fat": 0.1, Iron: 0.6, Zinc: 0.3,
      Magnesium: 6, Calcium: 8, B12: 0, "Vitamin D": 0,
      Folate: 12, Potassium: 22, Sodium: 135,
    },
  },
  {
    name: "Boiled Egg (1 whole)",
    category: "Breakfast",
    cuisine: "Other",
    servingSize: 60,
    customPortion: "1 large egg, boiled",
    frequency: "Daily Staple",
    source: "Home-cooked",
    // 1 large egg (~60g): USDA values
    nutrients: {
      Calories: 78, Protein: 6.3, Carbs: 0.6, Fat: 5.3, Fiber: 0,
      Sugar: 0.3, "Saturated Fat": 1.6, Iron: 0.9, Zinc: 0.6,
      Magnesium: 6, Calcium: 28, B12: 0.56, "Vitamin D": 41,
      Folate: 22, Potassium: 63, Sodium: 62,
    },
  },
  {
    name: "Chipotle Tabasco (1 tsp)",
    category: "Breakfast",
    cuisine: "Other",
    servingSize: 5,
    customPortion: "1 teaspoon",
    frequency: "Daily Staple",
    source: "Packaged",
    brand: "Tabasco Chipotle",
    nutrients: {
      Calories: 3, Protein: 0, Carbs: 0.5, Fat: 0, Fiber: 0,
      Sugar: 0.3, "Saturated Fat": 0, Iron: 0, Zinc: 0,
      Magnesium: 0, Calcium: 0, B12: 0, "Vitamin D": 0,
      Folate: 0, Potassium: 5, Sodium: 90,
    },
  },
  {
    name: "Protein Coffee (Potential, with 100ml almond milk)",
    category: "Beverage",
    cuisine: "Other",
    servingSize: 250,
    customPortion: "1 sachet + 100ml almond milk",
    frequency: "Daily Staple",
    source: "Packaged",
    brand: "Potential Protein Coffee",
    // Protein coffee: 53 cal, 10g protein, 70mg caffeine (from product)
    // + 100ml unsweetened almond milk: ~15 cal, 0.5g protein, 1.2g fat
    nutrients: {
      Calories: 68, Protein: 10.5, Carbs: 3, Fat: 2, Fiber: 0.5,
      Sugar: 1, "Saturated Fat": 0.2, Iron: 0.3, Zinc: 0.2,
      Magnesium: 10, Calcium: 85, B12: 0.2, "Vitamin D": 0,
      Folate: 2, Potassium: 60, Sodium: 95,
    },
  },
  {
    name: "Elaichi Banana (small)",
    category: "Snack",
    cuisine: "Other",
    servingSize: 70,
    customPortion: "1 small elaichi banana (~70g)",
    frequency: "Daily Staple",
    source: "Home-cooked",
    // Small elaichi/baby banana: ~65 cal, sweeter, smaller than regular
    nutrients: {
      Calories: 65, Protein: 0.8, Carbs: 17, Fat: 0.2, Fiber: 1.8,
      Sugar: 12, "Saturated Fat": 0.1, Iron: 0.2, Zinc: 0.1,
      Magnesium: 18, Calcium: 4, B12: 0, "Vitamin D": 0,
      Folate: 14, Potassium: 260, Sodium: 1,
    },
  },
  {
    // Combined pre-workout meal for quick logging
    name: "Pre-Workout Breakfast (full combo)",
    category: "Breakfast",
    cuisine: "Other",
    servingSize: 410,
    customPortion: "1 sourdough toast + 1 egg + chipotle + protein coffee + elaichi banana",
    frequency: "Daily Staple",
    source: "Home-cooked",
    // Sum of: sourdough 25g + 1 egg + chipotle tsp + protein coffee w/ almond milk + elaichi banana
    nutrients: {
      Calories: 281, Protein: 20.1, Carbs: 33.6, Fat: 8, Fiber: 2.9,
      Sugar: 14.3, "Saturated Fat": 2, Iron: 2, Zinc: 1.2,
      Magnesium: 40, Calcium: 125, B12: 0.76, "Vitamin D": 41,
      Folate: 50, Potassium: 410, Sodium: 383,
    },
  },

  // ── POST-WORKOUT: OVERNIGHT OATS ───────────────────────
  {
    name: "Overnight Oats (Deepika's recipe)",
    category: "Breakfast",
    cuisine: "Other",
    servingSize: 320,
    customPortion: "25g oats + 10g chia + 4 almonds + raisins + 1 walnut + 175ml buffalo milk + date syrup",
    frequency: "Daily Staple",
    source: "Home-cooked",
    // 25g rolled oats: 96 cal, 3.4g P, 16.5g C, 1.7g F, 2.6g fiber
    // 10g chia: 49 cal, 1.7g P, 4.2g C, 3.1g F, 3.4g fiber
    // 4 almonds (5g): 29 cal, 1g P, 1g C, 2.5g F
    // 5g raisins: 15 cal, 0.2g P, 4g C, 0g F
    // 1 walnut kernel (4g): 26 cal, 0.6g P, 0.5g C, 2.6g F
    // 175ml toned buffalo milk: 105 cal, 6g P, 8.5g C, 5g F, 210mg Ca
    // 1 tsp date syrup (7g): 20 cal, 0g P, 5g C
    // TOTAL: 340 cal, 12.9g P, 39.7g C, 14.9g F, 6g fiber
    nutrients: {
      Calories: 340, Protein: 12.9, Carbs: 39.7, Fat: 14.9, Fiber: 6,
      Sugar: 15, "Saturated Fat": 3.5, Iron: 2.8, Zinc: 1.8,
      Magnesium: 78, Calcium: 260, B12: 0.4, "Vitamin D": 0,
      Folate: 25, Potassium: 380, Sodium: 80,
    },
  },

  // ── LUNCH/DINNER STAPLES ────────────────────────────────
  {
    name: "Chapati (1, whole wheat atta, 40g)",
    category: "Dinner",
    cuisine: "South Indian",
    servingSize: 55,
    customPortion: "1 chapati (40g atta, cooked ~55g)",
    frequency: "Daily Staple",
    source: "Home-cooked",
    // 40g whole wheat atta chapati (no oil/ghee): IFCT values
    nutrients: {
      Calories: 120, Protein: 3.5, Carbs: 22, Fat: 2, Fiber: 2.8,
      Sugar: 0.5, "Saturated Fat": 0.3, Iron: 1.5, Zinc: 0.8,
      Magnesium: 20, Calcium: 12, B12: 0, "Vitamin D": 0,
      Folate: 8, Potassium: 65, Sodium: 150,
    },
  },
  {
    name: "Dal Rice (Andhra, 1 plate)",
    category: "Lunch",
    cuisine: "Andhra",
    servingSize: 400,
    customPortion: "150g cooked rice + 150ml toor dal + tempering + ghee",
    frequency: "Daily Staple",
    source: "Home-cooked",
    nutrients: {
      Calories: 480, Protein: 15, Carbs: 74, Fat: 13, Fiber: 5,
      Sugar: 3, "Saturated Fat": 4.5, Iron: 3.2, Zinc: 2,
      Magnesium: 55, Calcium: 40, B12: 0, "Vitamin D": 0,
      Folate: 95, Potassium: 380, Sodium: 550,
    },
  },
  {
    name: "Sambar Rice (1 plate)",
    category: "Lunch",
    cuisine: "South Indian",
    servingSize: 400,
    customPortion: "150g rice + 200ml sambar (dal + vegetables + tamarind)",
    frequency: "Regular",
    source: "Home-cooked",
    nutrients: {
      Calories: 440, Protein: 14, Carbs: 70, Fat: 11, Fiber: 7,
      Sugar: 4, "Saturated Fat": 2.5, Iron: 3.5, Zinc: 1.8,
      Magnesium: 50, Calcium: 55, B12: 0, "Vitamin D": 0,
      Folate: 85, Potassium: 460, Sodium: 620,
    },
  },
  {
    name: "Curd Rice (1 bowl)",
    category: "Lunch",
    cuisine: "South Indian",
    servingSize: 300,
    customPortion: "150g rice + 100g curd + tempering",
    frequency: "Regular",
    source: "Home-cooked",
    nutrients: {
      Calories: 320, Protein: 10, Carbs: 52, Fat: 8, Fiber: 1,
      Sugar: 5, "Saturated Fat": 4, Iron: 0.8, Zinc: 1,
      Magnesium: 25, Calcium: 160, B12: 0.4, "Vitamin D": 0,
      Folate: 18, Potassium: 210, Sodium: 380,
    },
  },
  {
    name: "Egg Curry (2 eggs, Andhra style)",
    category: "Dinner",
    cuisine: "Andhra",
    servingSize: 250,
    customPortion: "2 eggs in onion-tomato masala gravy",
    frequency: "Regular",
    source: "Home-cooked",
    nutrients: {
      Calories: 295, Protein: 18, Carbs: 10, Fat: 21, Fiber: 2,
      Sugar: 4, "Saturated Fat": 5.5, Iron: 3, Zinc: 1.8,
      Magnesium: 25, Calcium: 75, B12: 1.2, "Vitamin D": 82,
      Folate: 55, Potassium: 300, Sodium: 520,
    },
  },
  {
    name: "Whey Protein (1 scoop, 30g)",
    category: "Beverage",
    cuisine: "Other",
    servingSize: 300,
    customPortion: "1 scoop (30g) in water",
    frequency: "Daily Staple",
    source: "Packaged",
    nutrients: {
      Calories: 120, Protein: 24, Carbs: 3, Fat: 1.5, Fiber: 0,
      Sugar: 1.5, "Saturated Fat": 0.8, Iron: 0.5, Zinc: 1,
      Magnesium: 20, Calcium: 120, B12: 0.6, "Vitamin D": 0,
      Folate: 0, Potassium: 150, Sodium: 130,
    },
  },
  {
    name: "Chai (1 cup, with milk & sugar)",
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
];

async function main() {
  // Clear existing foods
  console.log("Clearing existing Food Library...");
  let cursor: string | undefined;
  let cleared = 0;
  do {
    const res: any = await notion.databases.query({
      database_id: DB_ID,
      start_cursor: cursor,
      page_size: 100,
    });
    for (const page of res.results) {
      await notion.pages.update({ page_id: page.id, archived: true });
      cleared++;
    }
    cursor = res.has_more ? res.next_cursor : undefined;
  } while (cursor);
  console.log(`  Archived ${cleared} entries\n`);

  console.log(`Seeding ${FOODS.length} of Deepika's staples...\n`);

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
      properties.Brand = { rich_text: [{ text: { content: food.brand } }] };
    }
    for (const [key, val] of Object.entries(food.nutrients)) {
      properties[key] = { number: val };
    }

    await notion.pages.create({ parent: { database_id: DB_ID }, properties });

    const c = food.nutrients.Calories;
    const p = food.nutrients.Protein;
    const fi = food.nutrients.Fiber;
    console.log(`  + ${food.name.padEnd(50)} ${String(c).padStart(4)} kcal | ${String(p).padStart(5)}g P | ${String(fi).padStart(4)}g F`);
  }

  console.log(`\n✓ ${FOODS.length} foods seeded.`);
  console.log("\nYour pre-workout combo (281 kcal, 20.1g protein):");
  console.log("  Sourdough 25g + egg + chipotle + protein coffee + elaichi banana");
  console.log("\nYour post-workout oats (340 kcal, 12.9g protein):");
  console.log("  25g oats + 10g chia + 4 almonds + raisins + walnut + 175ml buffalo milk + date syrup");
}

main().catch(console.error);
