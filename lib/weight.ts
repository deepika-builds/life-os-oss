// ── Weight log ─────────────────────────────────────────────
// Optional feature, same shape as Push Subscriptions (lib/notion.ts): a
// self-hoster who hasn't added a "Weight Log" Notion DB + set
// NOTION_WEIGHT_LOG_DB simply doesn't get weight history — reads return `[]`
// and the write throws a clear, catchable "not configured" error rather than
// crashing (see notConfiguredError below; the route maps this to
// `{ configured: false }`). "Name" is a generic title property set to the
// date string — unlike Push Subscriptions (which reuses its natural key,
// "Endpoint", as the title because it queries by title-equals), Weight Log
// needs a real Notion `date` property ("Date") for on_or_after/on_or_before
// range queries, so it follows the Daily Nutrition Log / Fitness Log pattern
// instead: a dedicated "Name" title alongside a separate "Date" date column.
import { Client } from "@notionhq/client";
import type { WeightEntry } from "./types";
import { cacheGet, cacheSet, cacheInvalidate } from "./cache";

const notion = new Client({ auth: process.env.NOTION_TOKEN });

// Intentionally NOT `!`-asserted: the weight log is optional. Every function
// below reads this directly and degrades gracefully when it's unset.
const DB_ID = process.env.NOTION_WEIGHT_LOG_DB;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Props = Record<string, any>;

/**
 * Whether the self-host Notion backend has a Weight Log DB configured. Pure
 * env check (no network call) — used by the route's GET to report the
 * `configured` flag without needing to distinguish "no entries" from
 * "not set up" from an empty read.
 */
export function isWeightLogConfigured(): boolean {
  return !!DB_ID;
}

function notConfiguredError(): Error {
  return new Error(
    "Weight log is not configured: set NOTION_WEIGHT_LOG_DB " +
      "(and create the matching Notion database) to enable weight history."
  );
}

function getNumber(props: Props, name: string): number {
  const p = props[name];
  if (p?.type === "number" && p.number !== null) return p.number;
  return 0;
}

function getDate(props: Props, name: string): string | null {
  const p = props[name];
  if (p?.type === "date" && p.date) return p.date.start;
  return null;
}

function parseEntry(page: { id: string; properties: Props }): WeightEntry {
  const p = page.properties;
  return {
    id: page.id,
    date: getDate(p, "Date") ?? "",
    weightKg: getNumber(p, "Weight (kg)"),
  };
}

/**
 * Builds the Notion properties payload for a weight-entry upsert. Pure —
 * exported for unit testing.
 */
export function buildWeightEntryProperties(
  entry: Pick<WeightEntry, "date" | "weightKg">
): Record<string, unknown> {
  return {
    Name: { title: [{ text: { content: entry.date } }] },
    Date: { date: { start: entry.date } },
    "Weight (kg)": { number: entry.weightKg },
  };
}

/** Finds the existing page for `date`, if any (Date property equality). */
async function findWeightEntryPage(
  dbId: string,
  date: string
): Promise<{ id: string } | null> {
  const response = await notion.databases.query({
    database_id: dbId,
    filter: { property: "Date", date: { equals: date } },
    page_size: 1,
  });
  const page = response.results[0];
  return page ? { id: page.id } : null;
}

export async function getWeightEntries(
  startDate: string,
  endDate: string
): Promise<WeightEntry[]> {
  if (!DB_ID) return [];

  const cacheKey = `weight-range:${startDate}:${endDate}`;
  const cached = await cacheGet<WeightEntry[]>(cacheKey);
  if (cached) return cached;

  const entries: WeightEntry[] = [];
  let cursor: string | undefined = undefined;
  let hasMore = true;

  while (hasMore) {
    const response = await notion.databases.query({
      database_id: DB_ID,
      filter: {
        and: [
          { property: "Date", date: { on_or_after: startDate } },
          { property: "Date", date: { on_or_before: endDate } },
        ],
      },
      sorts: [{ property: "Date", direction: "ascending" }],
      start_cursor: cursor,
      page_size: 100,
    });

    for (const page of response.results) {
      if (!("properties" in page)) continue;
      entries.push(parseEntry(page as { id: string; properties: Props }));
    }

    hasMore = response.has_more;
    cursor = response.next_cursor ?? undefined;
  }

  await cacheSet(cacheKey, entries, 60_000); // 60s TTL
  return entries;
}

export async function upsertWeightEntry(
  date: string,
  weightKg: number
): Promise<void> {
  if (!DB_ID) throw notConfiguredError();

  const properties = buildWeightEntryProperties({ date, weightKg });
  const existing = await findWeightEntryPage(DB_ID, date);

  if (existing) {
    await notion.pages.update({
      page_id: existing.id,
      properties: properties as Record<string, never>,
    });
  } else {
    await notion.pages.create({
      parent: { database_id: DB_ID },
      properties: properties as Record<string, never>,
    });
  }

  await cacheInvalidate("weight-");
}
