import { Client } from "@notionhq/client";
import { cacheGet, cacheSet, cacheInvalidate } from "./cache";

const notion = new Client({ auth: process.env.NOTION_TOKEN });
const DB_ID = process.env.NOTION_SKINCARE_LOG_DB!;

// ── Types ────────────────────────────────────────────────
export type AMProduct = "Salicylic Acid Wash" | "Toner" | "Hyaluronic Acid" | "Moisturizer" | "Sunscreen";
export type PMProduct = "Cleanser" | "Toner" | "Serum" | "Treatment" | "Moisturizer";

export interface SkincareEntry {
  id: string;
  date: string;
  amDone: boolean;
  amProducts: AMProduct[];
  pmDone: boolean;
  pmProducts: PMProduct[];
  skinNotes: string;
}

export const AM_ROUTINE: { product: AMProduct; label: string }[] = [
  { product: "Salicylic Acid Wash", label: "Salicylic Acid Face Wash" },
  { product: "Toner", label: "Toner" },
  { product: "Hyaluronic Acid", label: "Hyaluronic Acid" },
  { product: "Moisturizer", label: "Moisturizer" },
  { product: "Sunscreen", label: "Sunscreen" },
];

export const PM_ROUTINE: { product: PMProduct; label: string }[] = [
  { product: "Cleanser", label: "Cleanser" },
  { product: "Toner", label: "Toner" },
  { product: "Serum", label: "Serum" },
  { product: "Treatment", label: "Treatment" },
  { product: "Moisturizer", label: "Moisturizer" },
];

// ── Helpers ──────────────────────────────────────────────
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Props = Record<string, any>;

function getText(props: Props, name: string): string {
  const p = props[name];
  if (p?.type === "title") return p.title.map((t: { plain_text: string }) => t.plain_text).join("");
  if (p?.type === "rich_text") return p.rich_text.map((t: { plain_text: string }) => t.plain_text).join("");
  return "";
}

function getDate(props: Props, name: string): string | null {
  const p = props[name];
  if (p?.type === "date" && p.date) return p.date.start;
  return null;
}

function getCheckbox(props: Props, name: string): boolean {
  const p = props[name];
  if (p?.type === "checkbox") return p.checkbox;
  return false;
}

function getMultiSelect(props: Props, name: string): string[] {
  const p = props[name];
  if (p?.type === "multi_select") return p.multi_select.map((s: { name: string }) => s.name);
  return [];
}

function parseEntry(page: { id: string; properties: Props }): SkincareEntry {
  const p = page.properties;
  return {
    id: page.id,
    date: getDate(p, "Date") ?? "",
    amDone: getCheckbox(p, "AM Done"),
    amProducts: getMultiSelect(p, "AM Products") as AMProduct[],
    pmDone: getCheckbox(p, "PM Done"),
    pmProducts: getMultiSelect(p, "PM Products") as PMProduct[],
    skinNotes: getText(p, "Skin Notes"),
  };
}

// ── CRUD ─────────────────────────────────────────────────
export async function getSkincareEntry(date: string): Promise<SkincareEntry | null> {
  const cacheKey = `skincare:${date}`;
  const cached = await cacheGet<SkincareEntry | null>(cacheKey);
  if (cached !== null) return cached;

  const response = await notion.databases.query({
    database_id: DB_ID,
    filter: { property: "Date", date: { equals: date } },
    page_size: 1,
  });

  if (response.results.length === 0) return null;
  const page = response.results[0];
  if (!("properties" in page)) return null;

  const entry = parseEntry(page as { id: string; properties: Props });
  await cacheSet(cacheKey, entry, 30_000);
  return entry;
}

export async function getRecentSkincareEntries(limit = 31): Promise<SkincareEntry[]> {
  const cacheKey = `skincare-recent:${limit}`;
  const cached = await cacheGet<SkincareEntry[]>(cacheKey);
  if (cached) return cached;

  const response = await notion.databases.query({
    database_id: DB_ID,
    sorts: [{ property: "Date", direction: "descending" }],
    page_size: limit,
  });

  const entries: SkincareEntry[] = [];
  for (const page of response.results) {
    if (!("properties" in page)) continue;
    entries.push(parseEntry(page as { id: string; properties: Props }));
  }

  await cacheSet(cacheKey, entries, 60_000);
  return entries;
}

export async function createSkincareEntry(entry: Omit<SkincareEntry, "id">): Promise<string> {
  const properties: Record<string, unknown> = {
    Name: { title: [{ text: { content: `Skincare ${entry.date}` } }] },
    Date: { date: { start: entry.date } },
    "AM Done": { checkbox: entry.amDone },
    "PM Done": { checkbox: entry.pmDone },
  };

  if (entry.amProducts.length > 0) {
    properties["AM Products"] = { multi_select: entry.amProducts.map((p) => ({ name: p })) };
  }
  if (entry.pmProducts.length > 0) {
    properties["PM Products"] = { multi_select: entry.pmProducts.map((p) => ({ name: p })) };
  }
  if (entry.skinNotes) {
    properties["Skin Notes"] = { rich_text: [{ text: { content: entry.skinNotes } }] };
  }

  const page = await notion.pages.create({
    parent: { database_id: DB_ID },
    properties: properties as Record<string, never>,
  });

  await cacheInvalidate("skincare");
  return page.id;
}

export async function updateSkincareEntry(
  pageId: string,
  updates: Partial<Omit<SkincareEntry, "id" | "date">>
): Promise<void> {
  const properties: Record<string, unknown> = {};

  if (updates.amDone !== undefined) {
    properties["AM Done"] = { checkbox: updates.amDone };
  }
  if (updates.amProducts !== undefined) {
    properties["AM Products"] = { multi_select: updates.amProducts.map((p) => ({ name: p })) };
  }
  if (updates.pmDone !== undefined) {
    properties["PM Done"] = { checkbox: updates.pmDone };
  }
  if (updates.pmProducts !== undefined) {
    properties["PM Products"] = { multi_select: updates.pmProducts.map((p) => ({ name: p })) };
  }
  if (updates.skinNotes !== undefined) {
    properties["Skin Notes"] = { rich_text: [{ text: { content: updates.skinNotes } }] };
  }

  await notion.pages.update({
    page_id: pageId,
    properties: properties as Record<string, never>,
  });

  await cacheInvalidate("skincare");
}

// ── Streak Calculation ───────────────────────────────────
export function calculateStreaks(entries: SkincareEntry[]): {
  amStreak: number;
  pmStreak: number;
} {
  const sorted = [...entries].sort((a, b) => b.date.localeCompare(a.date));

  let amStreak = 0;
  let pmStreak = 0;
  let amCounting = true;
  let pmCounting = true;
  let expectedDate = new Date();
  expectedDate.setHours(0, 0, 0, 0);

  for (const entry of sorted) {
    if (!amCounting && !pmCounting) break;

    const entryDate = new Date(entry.date);
    entryDate.setHours(0, 0, 0, 0);
    const diffDays = Math.floor((expectedDate.getTime() - entryDate.getTime()) / (1000 * 60 * 60 * 24));

    if (diffDays > 1) break;
    if (diffDays === 1 || diffDays === 0) {
      if (amCounting && entry.amDone) {
        amStreak++;
      } else if (amCounting) {
        amCounting = false;
      }

      if (pmCounting && entry.pmDone) {
        pmStreak++;
      } else if (pmCounting) {
        pmCounting = false;
      }

      if (diffDays === 1) {
        expectedDate = new Date(entryDate);
      }
    }
  }

  return { amStreak, pmStreak };
}

// ── Calendar Data ────────────────────────────────────────
export interface CalendarDay {
  date: string;
  status: "both" | "partial" | "none";
}

export function buildCalendarData(entries: SkincareEntry[]): CalendarDay[] {
  return entries.map((e) => ({
    date: e.date,
    status: e.amDone && e.pmDone ? "both" : e.amDone || e.pmDone ? "partial" : "none",
  }));
}
