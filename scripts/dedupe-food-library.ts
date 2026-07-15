/**
 * One-shot dedupe of the Notion food_library database for EXISTING duplicate
 * rows (see lib/library-match.ts for the write-time guard that stops
 * app/api/nutrition/log/route.ts from creating NEW duplicates going forward —
 * this script only cleans up rows that predate that guard).
 *
 * Groups library items by normalizeFoodName (exact-normalized match only —
 * no fuzzy matching here, unlike the write-time guard: this path ARCHIVES
 * data, and a false merge would silently drop a real food item). Within each
 * group, keeps the oldest entry (earliest created_time) and archives the
 * rest.
 *
 * DRY-RUN by default: prints the groups and what WOULD be archived, but
 * makes no writes. Pass --apply to actually archive.
 *
 * Archived pages are NOT deleted — Notion "archive"
 * (`pages.update({ archived: true })`) moves them to the database's trash,
 * recoverable from Notion's UI for a while after.
 *
 * Run:
 *   npx tsx scripts/dedupe-food-library.ts            # dry run (default)
 *   npx tsx scripts/dedupe-food-library.ts --apply    # actually archive
 */
import { Client } from "@notionhq/client";
import type {
  PageObjectResponse,
  QueryDatabaseResponse,
} from "@notionhq/client/build/src/api-endpoints";
import { readFileSync } from "node:fs";
import { groupDuplicates, type LibraryDuplicateItem } from "../lib/library-match";

// dotenv/config loads .env, not .env.local — load .env.local explicitly.
// Same manual-parse pattern as scripts/verify-keys.mjs (read that script for
// the original), so this stays a plain, dependency-light Node/tsx script.
try {
  const lines = readFileSync(new URL("../.env.local", import.meta.url), "utf8").split("\n");
  for (const line of lines) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
} catch {
  // .env.local is optional (e.g. real env vars already exported) — ignore.
}

// Checked EXACTLY like this (not e.g. a flag-parsing lib) — dedupe is
// destructive, so the apply gate stays a single obvious line.
const APPLY = process.argv.includes("--apply");

const NOTION_TOKEN = process.env.NOTION_TOKEN;
const DB_ID = process.env.NOTION_FOOD_LIBRARY_DB;

function getTitle(page: PageObjectResponse, propName: string): string {
  const prop = page.properties[propName];
  if (prop?.type === "title") return prop.title.map((t) => t.plain_text).join("");
  return "";
}

async function fetchAllLibraryItems(notion: Client, databaseId: string): Promise<LibraryDuplicateItem[]> {
  const items: LibraryDuplicateItem[] = [];
  let cursor: string | undefined;
  let hasMore = true;

  while (hasMore) {
    const response: QueryDatabaseResponse = await notion.databases.query({
      database_id: databaseId,
      start_cursor: cursor,
      page_size: 100,
    });

    for (const page of response.results) {
      if (!("properties" in page)) continue;
      const p = page as PageObjectResponse;
      items.push({
        id: p.id,
        name: getTitle(p, "Name"),
        createdTime: p.created_time,
      });
    }

    hasMore = response.has_more;
    cursor = response.next_cursor ?? undefined;
  }

  return items;
}

function printGroups(groups: ReturnType<typeof groupDuplicates>): number {
  console.log(`Found ${groups.length} duplicate group(s):\n`);
  let totalArchived = 0;
  for (const group of groups) {
    console.log(`  "${group.keep.name}"`);
    console.log(`    keep    ${group.keep.id}  (created ${group.keep.createdTime})`);
    for (const dup of group.archive) {
      console.log(`    archive ${dup.id}  "${dup.name}"  (created ${dup.createdTime})`);
      totalArchived++;
    }
    console.log("");
  }
  return totalArchived;
}

async function main() {
  if (!NOTION_TOKEN || !DB_ID) {
    console.error(
      "Missing NOTION_TOKEN or NOTION_FOOD_LIBRARY_DB (checked .env.local and the environment) — aborting."
    );
    process.exit(1);
  }

  const notion = new Client({ auth: NOTION_TOKEN });

  console.log(`Fetching food library from Notion database ${DB_ID}...`);
  const items = await fetchAllLibraryItems(notion, DB_ID);
  console.log(`Fetched ${items.length} item(s).\n`);

  const groups = groupDuplicates(items);

  if (groups.length === 0) {
    console.log("No exact-normalized duplicates found. Nothing to do.");
    return;
  }

  const totalArchived = printGroups(groups);

  if (!APPLY) {
    console.log(`DRY RUN — no changes made. ${totalArchived} page(s) would be archived.`);
    console.log("Archived pages are recoverable from Notion's trash.");
    console.log("Re-run with --apply to execute.");
    return;
  }

  console.log(`Applying: archiving ${totalArchived} page(s)...`);
  for (const group of groups) {
    for (const dup of group.archive) {
      await notion.pages.update({ page_id: dup.id, archived: true });
      console.log(`  archived ${dup.id} ("${dup.name}")`);
    }
  }
  console.log(`\nDone. ${totalArchived} page(s) archived (recoverable from Notion's trash).`);
}

main().catch((err) => {
  console.error("dedupe-food-library failed:", err);
  process.exit(1);
});
