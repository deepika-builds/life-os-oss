/**
 * Seeds historical cycle data into the Cycle Tracker database.
 * Run with: npx tsx scripts/seed-cycle-data.ts
 */

import { Client } from "@notionhq/client";
import * as dotenv from "dotenv";

dotenv.config({ path: ".env.local" });

const notion = new Client({ auth: process.env.NOTION_TOKEN });
const DB_ID = process.env.NOTION_CYCLE_TRACKER_DB!;

interface CycleSeed {
  cycleNumber: number;
  periodStart: string;
  periodEnd: string;
  periodLength: number;
  cycleLength: number;
}

// Historical data — most recent first
const cycles: CycleSeed[] = [
  // Current cycle (ongoing)
  {
    cycleNumber: 36,
    periodStart: "2026-02-28",
    periodEnd: "2026-03-03", // assumed 4 day period
    periodLength: 4,
    cycleLength: 0, // ongoing
  },
  {
    cycleNumber: 35,
    periodStart: "2026-01-15",
    periodEnd: "2026-01-20",
    periodLength: 6,
    cycleLength: 44,
  },
  {
    cycleNumber: 34,
    periodStart: "2025-12-14",
    periodEnd: "2025-12-17",
    periodLength: 4,
    cycleLength: 32,
  },
  {
    cycleNumber: 33,
    periodStart: "2025-11-14",
    periodEnd: "2025-11-17",
    periodLength: 4,
    cycleLength: 30,
  },
  {
    cycleNumber: 32,
    periodStart: "2025-10-15",
    periodEnd: "2025-10-18",
    periodLength: 4,
    cycleLength: 30,
  },
  {
    cycleNumber: 31,
    periodStart: "2025-09-09",
    periodEnd: "2025-09-12",
    periodLength: 4,
    cycleLength: 36,
  },
  {
    cycleNumber: 30,
    periodStart: "2025-08-10",
    periodEnd: "2025-08-13",
    periodLength: 4,
    cycleLength: 30,
  },
];

async function main() {
  console.log("Seeding cycle data...\n");

  for (const cycle of cycles) {
    process.stdout.write(`  Cycle #${cycle.cycleNumber} (${cycle.periodStart})...`);

    const properties: Record<string, any> = {
      Name: { title: [{ text: { content: `Cycle ${cycle.cycleNumber}` } }] },
      "Cycle Number": { number: cycle.cycleNumber },
      "Period Start": { date: { start: cycle.periodStart } },
      "Period End": { date: { start: cycle.periodEnd } },
      "Period Length (days)": { number: cycle.periodLength },
      "Cycle Length (days)": { number: cycle.cycleLength },
    };

    // Set phase for current cycle
    if (cycle.cycleLength === 0) {
      properties["Current Phase"] = { select: { name: "Luteal" } };
    }

    try {
      await notion.pages.create({
        parent: { database_id: DB_ID },
        properties,
      });
      console.log(" done");
    } catch (err: any) {
      console.log(` FAILED: ${err.message}`);
    }
  }

  console.log("\nDone! Seeded 7 cycle records.");
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
