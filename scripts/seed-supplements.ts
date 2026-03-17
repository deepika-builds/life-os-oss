/**
 * Seeds Deepika's supplements into the Food Library.
 * Run with: npx tsx scripts/seed-supplements.ts
 */

import { Client } from "@notionhq/client";
import * as dotenv from "dotenv";
dotenv.config({ path: ".env.local" });

const notion = new Client({ auth: process.env.NOTION_TOKEN });
const DB_ID = process.env.NOTION_FOOD_LIBRARY_DB!;

interface Supplement {
  name: string;
  customPortion: string;
  brand?: string;
  nutrients: Record<string, number>;
}

// Supplements — calories are minimal, but micronutrients are the point
const SUPPLEMENTS: Supplement[] = [
  {
    name: "Electrolyte Powder (1 serving)",
    customPortion: "1 sachet/scoop in water",
    nutrients: {
      Calories: 10, Protein: 0, Carbs: 2, Fat: 0, Fiber: 0,
      Sugar: 0, "Saturated Fat": 0, Iron: 0, Zinc: 1,
      Magnesium: 60, Calcium: 0, B12: 0, "Vitamin D": 0,
      Folate: 0, Potassium: 200, Sodium: 500,
    },
  },
  {
    name: "Magnesium Supplement",
    customPortion: "1 tablet/capsule",
    nutrients: {
      Calories: 0, Protein: 0, Carbs: 0, Fat: 0, Fiber: 0,
      Sugar: 0, "Saturated Fat": 0, Iron: 0, Zinc: 0,
      Magnesium: 200, Calcium: 0, B12: 0, "Vitamin D": 0,
      Folate: 0, Potassium: 0, Sodium: 0,
    },
  },
  {
    name: "Supply 360 (daily pack)",
    customPortion: "1 daily serving",
    brand: "Supply 360",
    // Typical comprehensive multivitamin-mineral pack values
    nutrients: {
      Calories: 5, Protein: 0, Carbs: 1, Fat: 0, Fiber: 0,
      Sugar: 0, "Saturated Fat": 0, Iron: 8, Zinc: 10,
      Magnesium: 100, Calcium: 200, B12: 2.4, "Vitamin D": 1000,
      Folate: 400, Potassium: 80, Sodium: 0,
    },
  },
  {
    name: "Omega-3 Fish Oil (1 capsule)",
    customPortion: "1 softgel (1000mg fish oil)",
    // Typical 1000mg fish oil: 300mg EPA+DHA combined
    nutrients: {
      Calories: 10, Protein: 0, Carbs: 0, Fat: 1, Fiber: 0,
      Sugar: 0, "Saturated Fat": 0.3, Iron: 0, Zinc: 0,
      Magnesium: 0, Calcium: 0, B12: 0, "Vitamin D": 0,
      Folate: 0, Potassium: 0, Sodium: 0,
    },
  },
];

async function main() {
  console.log(`Seeding ${SUPPLEMENTS.length} supplements...\n`);

  for (const supp of SUPPLEMENTS) {
    const properties: Record<string, any> = {
      Name: { title: [{ text: { content: supp.name } }] },
      Category: { select: { name: "Beverage" } }, // closest category
      Cuisine: { select: { name: "Other" } },
      "Serving Size (g/ml)": { number: 1 },
      "Custom Portion": { rich_text: [{ text: { content: supp.customPortion } }] },
      Frequency: { select: { name: "Regular" } },
      Source: { select: { name: "Packaged" } },
    };

    if (supp.brand) {
      properties.Brand = { rich_text: [{ text: { content: supp.brand } }] };
    }

    for (const [key, val] of Object.entries(supp.nutrients)) {
      properties[key] = { number: val };
    }

    await notion.pages.create({ parent: { database_id: DB_ID }, properties });
    console.log(`  + ${supp.name}`);
  }

  console.log(`\n✓ ${SUPPLEMENTS.length} supplements seeded.`);
  console.log("Log them by selecting 'Supplement' as meal type in the app.");
}

main().catch(console.error);
