// ── Saved Meals (combos) ──────────────────────────────────────────────────
// Optional feature, same shape as Weight Log / Push Subscriptions
// (lib/weight.ts, lib/notion.ts): a self-hoster who hasn't added a "Saved
// Meals" Notion DB + set NOTION_SAVED_MEALS_DB simply doesn't get combos —
// reads return `[]` and writes throw a clear, catchable "not configured"
// error rather than crashing (see notConfiguredError below; the route maps
// this to `{ configured: false }`). "Name" is a generic title property set
// to the combo's display name (there's no natural upsert key like Weight's
// date or Push's endpoint — every save creates a new row).
//
// `items` (a SavedMeal's frozen AnalyzedFood[] snapshot) is stored as a JSON
// string in a rich_text column, the same technique as Push Subscriptions'
// "Sent Kinds" (lib/notion.ts:406-419 tolerant parse, :521 stringify). Sent
// Kinds never hits Notion's 2000-char-per-rich_text-segment cap because its
// payload (a handful of short kind strings) stays tiny — it does not handle
// the cap and shouldn't be copied as-is for this column. A 20-item combo's
// JSON can run to several KB, well past 2000 chars, so writes here chunk the
// JSON across multiple rich_text segments (`splitForRichText`) and reads
// concatenate every segment's `plain_text` before parsing (`getText` below
// already does this — it joins the whole `rich_text` array, however many
// segments it has).
import { Client } from "@notionhq/client";
import type { AnalyzedFood, SavedMeal } from "./types";
import { cacheGet, cacheSet, cacheInvalidate } from "./cache";
import { splitForRichText } from "./notion-text";

const notion = new Client({ auth: process.env.NOTION_TOKEN });

// Intentionally NOT `!`-asserted: saved meals are optional. Every function
// below reads this directly and degrades gracefully when it's unset.
const DB_ID = process.env.NOTION_SAVED_MEALS_DB;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Props = Record<string, any>;

// Re-exported for backwards compatibility — this module was `splitForRichText`'s
// original home; the implementation now lives in ./notion-text (see that
// module's header comment for why), shared with lib/cycle.ts's Symptom Log
// column.
export { splitForRichText };

/**
 * Whether the self-host Notion backend has a Saved Meals DB configured. Pure
 * env check (no network call) — used by the route's GET to report the
 * `configured` flag without needing to distinguish "no combos" from
 * "not set up" from an empty read.
 */
export function isSavedMealsConfigured(): boolean {
  return !!DB_ID;
}

function notConfiguredError(): Error {
  return new Error(
    "Saved meals are not configured: set NOTION_SAVED_MEALS_DB " +
      "(and create the matching Notion database) to enable combos."
  );
}

function getText(props: Props, name: string): string {
  const p = props[name];
  if (p?.type === "title") return p.title.map((t: { plain_text: string }) => t.plain_text).join("");
  if (p?.type === "rich_text") return p.rich_text.map((t: { plain_text: string }) => t.plain_text).join("");
  return "";
}

/**
 * Builds the Notion properties payload for a saved-meal create. Pure —
 * exported for unit testing. `Items` is chunked across as many rich_text
 * segments as the JSON needs (see `splitForRichText`).
 */
export function buildSavedMealProperties(
  meal: Pick<SavedMeal, "name" | "items">
): Record<string, unknown> {
  return {
    Name: { title: [{ text: { content: meal.name } }] },
    Items: {
      rich_text: splitForRichText(JSON.stringify(meal.items)).map((chunk) => ({
        text: { content: chunk },
      })),
    },
  };
}

/**
 * Parses a Notion page from the Saved Meals DB into the domain type. Pure —
 * exported for unit testing. `items` is stored as a JSON array across
 * possibly-chunked rich_text segments; malformed/absent JSON parses to `[]`
 * rather than throwing, so one corrupt row can't take down the whole read
 * (mirrors parsePushSubscriptionRecord's Sent Kinds tolerance).
 */
export function parseSavedMeal(page: { id: string; properties: Props }): SavedMeal {
  const p = page.properties;
  let items: AnalyzedFood[] = [];
  const rawItems = getText(p, "Items");
  if (rawItems) {
    try {
      const parsed = JSON.parse(rawItems);
      if (Array.isArray(parsed)) items = parsed;
    } catch {
      items = [];
    }
  }

  return {
    id: page.id,
    name: getText(p, "Name"),
    items,
  };
}

/** All saved combos, newest first (Notion page creation order). */
export async function getSavedMeals(): Promise<SavedMeal[]> {
  if (!DB_ID) return [];

  const cacheKey = "saved-meals";
  const cached = await cacheGet<SavedMeal[]>(cacheKey);
  if (cached) return cached;

  const meals: SavedMeal[] = [];
  let cursor: string | undefined = undefined;
  let hasMore = true;

  while (hasMore) {
    const response = await notion.databases.query({
      database_id: DB_ID,
      sorts: [{ timestamp: "created_time", direction: "descending" }],
      start_cursor: cursor,
      page_size: 100,
    });

    for (const page of response.results) {
      if (!("properties" in page)) continue;
      meals.push(parseSavedMeal(page as { id: string; properties: Props }));
    }

    hasMore = response.has_more;
    cursor = response.next_cursor ?? undefined;
  }

  await cacheSet(cacheKey, meals, 60_000); // 60s TTL
  return meals;
}

/** Creates a new saved combo. Returns the new page's id. */
export async function createSavedMeal(
  name: string,
  items: AnalyzedFood[]
): Promise<string> {
  if (!DB_ID) throw notConfiguredError();

  const properties = buildSavedMealProperties({ name, items });
  const page = await notion.pages.create({
    parent: { database_id: DB_ID },
    properties: properties as Record<string, never>,
  });

  await cacheInvalidate("saved-meals");
  return page.id;
}

/** Archives (soft-deletes) a saved combo by id. */
export async function deleteSavedMeal(id: string): Promise<void> {
  if (!DB_ID) throw notConfiguredError();

  await notion.pages.update({ page_id: id, archived: true });
  await cacheInvalidate("saved-meals");
}
