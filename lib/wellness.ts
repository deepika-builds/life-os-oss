import { Client } from "@notionhq/client";
import { cacheGet, cacheSet, cacheInvalidate } from "./cache";

const notion = new Client({ auth: process.env.NOTION_TOKEN });
const DB_ID = process.env.NOTION_WELLNESS_LOG_DB!;

// ── Types ────────────────────────────────────────────────
export type MoodScore = "1" | "2" | "3" | "4" | "5";
export type MoodTag = "Anxious" | "Energetic" | "Calm" | "Foggy" | "Irritable" | "Happy" | "Tired" | "Focused";
export type MeditationType = "Guided" | "Unguided" | "Breathing";

export interface WellnessEntry {
  id: string;
  date: string;
  time: string;
  moodScore: MoodScore | "";
  moodTags: MoodTag[];
  journalEntry: string;
  journalPrompt: string;
  meditationDone: boolean;
  meditationDuration: number;
  meditationType: MeditationType | "";
  cyclePhase: string;
}

// ── Helpers ──────────────────────────────────────────────
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Props = Record<string, any>;

function getNumber(props: Props, name: string): number {
  const p = props[name];
  if (p?.type === "number" && p.number !== null) return p.number;
  return 0;
}

function getText(props: Props, name: string): string {
  const p = props[name];
  if (p?.type === "title") return p.title.map((t: { plain_text: string }) => t.plain_text).join("");
  if (p?.type === "rich_text") return p.rich_text.map((t: { plain_text: string }) => t.plain_text).join("");
  return "";
}

function getSelect(props: Props, name: string): string {
  const p = props[name];
  if (p?.type === "select" && p.select) return p.select.name;
  return "";
}

function getDate(props: Props, name: string): string | null {
  const p = props[name];
  if (p?.type === "date" && p.date) return p.date.start;
  return null;
}

function getMultiSelect(props: Props, name: string): string[] {
  const p = props[name];
  if (p?.type === "multi_select") return p.multi_select.map((s: { name: string }) => s.name);
  return [];
}

function getCheckbox(props: Props, name: string): boolean {
  const p = props[name];
  if (p?.type === "checkbox") return p.checkbox;
  return false;
}

function parseEntry(page: { id: string; properties: Props }): WellnessEntry {
  const p = page.properties;
  return {
    id: page.id,
    date: getDate(p, "Date") ?? "",
    time: getText(p, "Time"),
    moodScore: getSelect(p, "Mood Score") as MoodScore | "",
    moodTags: getMultiSelect(p, "Mood Tags") as MoodTag[],
    journalEntry: getText(p, "Journal Entry"),
    journalPrompt: getText(p, "Journal Prompt"),
    meditationDone: getCheckbox(p, "Meditation Done"),
    meditationDuration: getNumber(p, "Meditation Duration (min)"),
    meditationType: getSelect(p, "Meditation Type") as MeditationType | "",
    cyclePhase: getSelect(p, "Cycle Phase"),
  };
}

// ── CRUD ─────────────────────────────────────────────────
export async function getWellnessEntry(date: string): Promise<WellnessEntry | null> {
  const cacheKey = `wellness:${date}`;
  const cached = await cacheGet<WellnessEntry | null>(cacheKey);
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

/**
 * Newest-first wellness entries. KNOWN GAP: single non-paginated Notion query,
 * so `limit` is effectively capped at Notion's page_size max (~100) — unlike
 * lib/weight.ts's getWeightEntries cursor loop. Callers asking for more (e.g.
 * /api/wellness range mode's RANGE_FETCH_LIMIT) silently get the newest ~100.
 */
export async function getRecentWellnessEntries(limit = 30): Promise<WellnessEntry[]> {
  const cacheKey = `wellness-recent:${limit}`;
  const cached = await cacheGet<WellnessEntry[]>(cacheKey);
  if (cached) return cached;

  const response = await notion.databases.query({
    database_id: DB_ID,
    sorts: [{ property: "Date", direction: "descending" }],
    page_size: limit,
  });

  const entries: WellnessEntry[] = [];
  for (const page of response.results) {
    if (!("properties" in page)) continue;
    entries.push(parseEntry(page as { id: string; properties: Props }));
  }

  await cacheSet(cacheKey, entries, 60_000);
  return entries;
}

export async function createWellnessEntry(entry: Omit<WellnessEntry, "id">): Promise<string> {
  const properties: Record<string, unknown> = {
    Name: { title: [{ text: { content: `Wellness ${entry.date}` } }] },
    Date: { date: { start: entry.date } },
  };

  if (entry.time) {
    properties["Time"] = { rich_text: [{ text: { content: entry.time } }] };
  }
  if (entry.moodScore) {
    properties["Mood Score"] = { select: { name: entry.moodScore } };
  }
  if (entry.moodTags.length > 0) {
    properties["Mood Tags"] = { multi_select: entry.moodTags.map((t) => ({ name: t })) };
  }
  if (entry.journalEntry) {
    properties["Journal Entry"] = { rich_text: [{ text: { content: entry.journalEntry } }] };
  }
  if (entry.journalPrompt) {
    properties["Journal Prompt"] = { rich_text: [{ text: { content: entry.journalPrompt } }] };
  }
  properties["Meditation Done"] = { checkbox: entry.meditationDone };
  if (entry.meditationDuration > 0) {
    properties["Meditation Duration (min)"] = { number: entry.meditationDuration };
  }
  if (entry.meditationType) {
    properties["Meditation Type"] = { select: { name: entry.meditationType } };
  }
  if (entry.cyclePhase) {
    properties["Cycle Phase"] = { select: { name: entry.cyclePhase } };
  }

  const page = await notion.pages.create({
    parent: { database_id: DB_ID },
    properties: properties as Record<string, never>,
  });

  await cacheInvalidate("wellness");
  return page.id;
}

export async function updateWellnessEntry(
  pageId: string,
  updates: Partial<Omit<WellnessEntry, "id" | "date">>
): Promise<void> {
  const properties: Record<string, unknown> = {};

  if (updates.moodScore !== undefined) {
    properties["Mood Score"] = { select: { name: updates.moodScore } };
  }
  if (updates.moodTags !== undefined) {
    properties["Mood Tags"] = { multi_select: updates.moodTags.map((t) => ({ name: t })) };
  }
  if (updates.journalEntry !== undefined) {
    properties["Journal Entry"] = { rich_text: [{ text: { content: updates.journalEntry } }] };
  }
  if (updates.journalPrompt !== undefined) {
    properties["Journal Prompt"] = { rich_text: [{ text: { content: updates.journalPrompt } }] };
  }
  if (updates.meditationDone !== undefined) {
    properties["Meditation Done"] = { checkbox: updates.meditationDone };
  }
  if (updates.meditationDuration !== undefined) {
    properties["Meditation Duration (min)"] = { number: updates.meditationDuration };
  }
  if (updates.meditationType !== undefined) {
    properties["Meditation Type"] = { select: { name: updates.meditationType } };
  }
  if (updates.cyclePhase !== undefined) {
    properties["Cycle Phase"] = { select: { name: updates.cyclePhase } };
  }

  await notion.pages.update({
    page_id: pageId,
    properties: properties as Record<string, never>,
  });

  await cacheInvalidate("wellness");
}

// ── Streak Calculation ───────────────────────────────────
export function calculateStreaks(entries: WellnessEntry[]): {
  journalStreak: number;
  meditationStreak: number;
} {
  // Sort by date descending
  const sorted = [...entries].sort((a, b) => b.date.localeCompare(a.date));

  let journalStreak = 0;
  let meditationStreak = 0;

  // Journal streak: consecutive days with a journal entry
  let journalCounting = true;
  let meditationCounting = true;
  let expectedDate = new Date();
  expectedDate.setHours(0, 0, 0, 0);

  for (const entry of sorted) {
    if (!journalCounting && !meditationCounting) break;

    const entryDate = new Date(entry.date);
    entryDate.setHours(0, 0, 0, 0);
    const diffDays = Math.floor((expectedDate.getTime() - entryDate.getTime()) / (1000 * 60 * 60 * 24));

    // If gap of more than 1 day, streaks break
    if (diffDays > 1) break;
    if (diffDays === 1 || diffDays === 0) {
      if (journalCounting && entry.journalEntry) {
        journalStreak++;
      } else if (journalCounting) {
        journalCounting = false;
      }

      if (meditationCounting && entry.meditationDone) {
        meditationStreak++;
      } else if (meditationCounting) {
        meditationCounting = false;
      }

      if (diffDays === 1) {
        expectedDate = new Date(entryDate);
      }
    }
  }

  return { journalStreak, meditationStreak };
}

// ── Journal Prompts ──────────────────────────────────────
export function getJournalPrompt(): string {
  const hour = new Date().getHours();

  const morning = [
    "What's your intention for today?",
    "What are you grateful for this morning?",
    "How did you sleep? What energy are you bringing today?",
  ];

  const afternoon = [
    "How's your energy right now?",
    "What's one thing going well today?",
    "What's taking up the most mental space right now?",
  ];

  const evening = [
    "What was the highlight of your day?",
    "What would you do differently tomorrow?",
    "What are you proud of from today?",
  ];

  let prompts: string[];
  if (hour < 12) prompts = morning;
  else if (hour < 17) prompts = afternoon;
  else prompts = evening;

  return prompts[Math.floor(Math.random() * prompts.length)];
}
