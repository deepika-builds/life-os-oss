// One-off data fix: move all entries logged for today (TZ: Asia/Kolkata)
// to yesterday's date with mealType="Dinner".
// Usage:
//   npx tsx scripts/move-today-to-yesterday-dinner.ts            # dry run
//   npx tsx scripts/move-today-to-yesterday-dinner.ts --confirm  # actually move
import { config } from "dotenv";
import path from "path";

// Load env BEFORE importing modules that read process.env at module load
config({ path: path.join(__dirname, "..", ".env.local") });

function ymdInTZ(date: Date, tz: string): string {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return fmt.format(date);
}

async function main() {
  const confirm = process.argv.includes("--confirm");
  const TZ = "Asia/Kolkata";

  const now = new Date();
  const today = ymdInTZ(now, TZ);
  const yesterday = ymdInTZ(new Date(now.getTime() - 24 * 60 * 60 * 1000), TZ);

  console.log(`Today (${TZ}): ${today}`);
  console.log(`Yesterday (${TZ}): ${yesterday}`);
  console.log();

  // Dynamic imports so env is set before lib/notion.ts initialises Notion client
  const { getTodayNutrition } = await import("../lib/notion");
  const { Client } = await import("@notionhq/client");
  const notion = new Client({ auth: process.env.NOTION_TOKEN });

  const todays = await getTodayNutrition(today);
  if (todays.length === 0) {
    console.log("Nothing logged today. Nothing to move.");
    return;
  }

  console.log(`Found ${todays.length} log entr${todays.length === 1 ? "y" : "ies"} dated ${today}:`);
  for (const log of todays) {
    console.log(
      `  - [${log.mealType}] ${log.name || "(unnamed)"} — ${Math.round(log.nutrients.calories)} cal, ${Math.round(log.nutrients.protein)}g P (id: ${log.id})`
    );
  }
  console.log();

  if (!confirm) {
    console.log(
      `DRY RUN — would set Date="${yesterday}" and "Meal Type"="Dinner" on each. Re-run with --confirm to apply.`
    );
    return;
  }

  console.log(`Moving ${todays.length} entries → ${yesterday} / Dinner ...`);
  for (const log of todays) {
    try {
      await notion.pages.update({
        page_id: log.id,
        properties: {
          Date: { date: { start: yesterday } },
          "Meal Type": { select: { name: "Dinner" } },
        },
      });
      console.log(`  ✓ ${log.name || "(unnamed)"}`);
    } catch (err) {
      console.error(`  ✗ ${log.name || "(unnamed)"} — ${(err as Error).message}`);
    }
  }
  console.log("Done.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
