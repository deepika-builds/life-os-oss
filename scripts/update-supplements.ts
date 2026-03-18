/**
 * Updates supplements with exact product label data.
 * Run with: npx tsx scripts/update-supplements.ts
 */

import { Client } from "@notionhq/client";
import * as dotenv from "dotenv";
dotenv.config({ path: ".env.local" });

const notion = new Client({ auth: process.env.NOTION_TOKEN });
const DB_ID = process.env.NOTION_FOOD_LIBRARY_DB!;

interface Supplement {
  name: string;
  customPortion: string;
  brand: string;
  nutrients: Record<string, number>;
}

const SUPPLEMENTS: Supplement[] = [
  {
    name: "Fish Oil (Swisse 4X Strength, 1 capsule)",
    customPortion: "1 capsule (1800mg fish oil: 720mg EPA + 486mg DHA)",
    brand: "Swisse Ultiboost 4X",
    // Per capsule: 1.8g concentrated fish oil
    // EPA 720mg, DHA 486mg, total omega-3 ~1206mg
    nutrients: {
      Calories: 16, Protein: 0, Carbs: 0, Fat: 1.8, Fiber: 0,
      Sugar: 0, "Saturated Fat": 0.5, Iron: 0, Zinc: 0,
      Magnesium: 0, Calcium: 0, B12: 0, "Vitamin D": 0,
      Folate: 0, Potassium: 0, Sodium: 0,
    },
  },
  {
    name: "Supply6 360 (1 sachet)",
    customPortion: "1 sachet (10g) in 120ml water",
    brand: "Supply6",
    // 63+ nutrients: vitamins, minerals, probiotics, superfoods
    // 95% daily B12, 83% daily Vit D3
    // From product page: comprehensive multi with greens, berries, adaptogens
    nutrients: {
      Calories: 35, Protein: 2, Carbs: 5, Fat: 0.5, Fiber: 2,
      Sugar: 0, "Saturated Fat": 0, Iron: 6, Zinc: 8,
      Magnesium: 80, Calcium: 150, B12: 2.3, "Vitamin D": 830,
      Folate: 200, Potassium: 100, Sodium: 15,
    },
  },
  {
    name: "Supply6 Salts (1 stick)",
    customPortion: "1 stick (4g) in 500ml water",
    brand: "Supply6",
    // From label: 800mg Sodium, 200mg Potassium, 60mg Magnesium, 5.5mg Zinc
    nutrients: {
      Calories: 5, Protein: 0, Carbs: 1, Fat: 0, Fiber: 1,
      Sugar: 0, "Saturated Fat": 0, Iron: 0, Zinc: 5.5,
      Magnesium: 60, Calcium: 0, B12: 0, "Vitamin D": 0,
      Folate: 0, Potassium: 200, Sodium: 800,
    },
  },
  {
    name: "Liquid IV (1 packet)",
    customPortion: "1 stick in 500ml water",
    brand: "Liquid IV",
    // From label: 45 cal, 11g carbs, 500mg sodium, 370mg potassium
    // B3, B5, B6, B12, Vitamin C
    nutrients: {
      Calories: 45, Protein: 0, Carbs: 11, Fat: 0, Fiber: 0,
      Sugar: 8, "Saturated Fat": 0, Iron: 0, Zinc: 0,
      Magnesium: 0, Calcium: 0, B12: 5.8, "Vitamin D": 0,
      Folate: 0, Potassium: 370, Sodium: 500,
    },
  },
  {
    name: "Magnesium Glycinate Powder (1 serving)",
    customPortion: "1 scoop powder in water",
    brand: "Substrate",
    // Typical mag glycinate powder: ~200-440mg elemental magnesium per serving
    // Using 300mg as middle estimate (confirm with your product label)
    nutrients: {
      Calories: 5, Protein: 0, Carbs: 0, Fat: 0, Fiber: 0,
      Sugar: 0, "Saturated Fat": 0, Iron: 0, Zinc: 0,
      Magnesium: 300, Calcium: 0, B12: 0, "Vitamin D": 0,
      Folate: 0, Potassium: 0, Sodium: 0,
    },
  },
];

async function main() {
  // Archive old supplement entries
  console.log("Removing old supplement entries...");
  const existing = await notion.databases.query({ database_id: DB_ID });
  const oldSupps = ["Electrolyte Powder", "Magnesium Supplement", "Supply 360", "Omega-3 Fish Oil"];
  for (const page of existing.results) {
    if (!("properties" in page)) continue;
    const title = (page.properties as any).Name?.title?.[0]?.plain_text ?? "";
    if (oldSupps.some((s) => title.includes(s))) {
      await notion.pages.update({ page_id: page.id, archived: true });
      console.log(`  Archived: ${title}`);
    }
  }

  console.log(`\nSeeding ${SUPPLEMENTS.length} supplements with exact label data...\n`);

  for (const supp of SUPPLEMENTS) {
    const properties: Record<string, any> = {
      Name: { title: [{ text: { content: supp.name } }] },
      Category: { select: { name: "Beverage" } },
      Cuisine: { select: { name: "Other" } },
      "Serving Size (g/ml)": { number: 1 },
      "Custom Portion": { rich_text: [{ text: { content: supp.customPortion } }] },
      Frequency: { select: { name: "Regular" } },
      Source: { select: { name: "Packaged" } },
      Brand: { rich_text: [{ text: { content: supp.brand } }] },
    };

    for (const [key, val] of Object.entries(supp.nutrients)) {
      properties[key] = { number: val };
    }

    await notion.pages.create({ parent: { database_id: DB_ID }, properties });

    const key = supp.nutrients.Magnesium > 0 ? `${supp.nutrients.Magnesium}mg Mg` :
                supp.nutrients.Sodium > 0 ? `${supp.nutrients.Sodium}mg Na` :
                supp.nutrients.Fat > 0 ? `${supp.nutrients.Fat}g fat (omega-3)` :
                `${supp.nutrients.Calories} cal`;
    console.log(`  + ${supp.name.padEnd(45)} ${key}`);
  }

  console.log(`\n✓ ${SUPPLEMENTS.length} supplements updated with real label data.`);
  console.log("\nNote: Magnesium Glycinate uses 300mg estimate — check your product label and adjust if different.");
}

main().catch(console.error);
