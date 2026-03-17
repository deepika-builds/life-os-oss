import { Client } from "@notionhq/client";
import { cacheGet, cacheSet, cacheInvalidate } from "./cache";

const notion = new Client({ auth: process.env.NOTION_TOKEN });
const DB_ID = process.env.NOTION_CYCLE_TRACKER_DB!;

// ── Types ────────────────────────────────────────────────
export type CyclePhase = "Menstrual" | "Follicular" | "Ovulation" | "Luteal";

export interface CycleEntry {
  id: string;
  cycleNumber: number;
  periodStart: string;
  periodEnd: string | null;
  periodLength: number;
  cycleLength: number;
  currentPhase: CyclePhase | "";
  symptoms: string[];
  notes: string;
}

export interface CycleStatus {
  currentPhase: CyclePhase;
  cycleDay: number;
  cycleLength: number;
  periodLength: number;
  periodStart: string;
  periodEnd: string | null;
  phaseDay: number;
  phaseTotalDays: number;
  phases: { name: CyclePhase; startDay: number; endDay: number }[];
  recentCycles: { start: string; length: number; periodLength: number }[];
  nextPeriodDate: string;
  daysUntilPeriod: number;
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

function parseEntry(page: { id: string; properties: Props }): CycleEntry {
  const p = page.properties;
  return {
    id: page.id,
    cycleNumber: getNumber(p, "Cycle Number"),
    periodStart: getDate(p, "Period Start") ?? "",
    periodEnd: getDate(p, "Period End"),
    periodLength: getNumber(p, "Period Length (days)"),
    cycleLength: getNumber(p, "Cycle Length (days)"),
    currentPhase: getSelect(p, "Current Phase") as CyclePhase | "",
    symptoms: getMultiSelect(p, "Symptoms"),
    notes: getText(p, "Notes"),
  };
}

// ── CRUD ─────────────────────────────────────────────────
export async function getCycleEntries(limit = 10): Promise<CycleEntry[]> {
  const cacheKey = `cycle-entries:${limit}`;
  const cached = cacheGet<CycleEntry[]>(cacheKey);
  if (cached) return cached;

  const response = await notion.databases.query({
    database_id: DB_ID,
    sorts: [{ property: "Period Start", direction: "descending" }],
    page_size: limit,
  });

  const entries: CycleEntry[] = [];
  for (const page of response.results) {
    if (!("properties" in page)) continue;
    entries.push(parseEntry(page as { id: string; properties: Props }));
  }

  cacheSet(cacheKey, entries, 60_000);
  return entries;
}

export async function createCycleEntry(entry: Omit<CycleEntry, "id">): Promise<string> {
  const properties: Record<string, unknown> = {
    Name: { title: [{ text: { content: `Cycle ${entry.cycleNumber}` } }] },
    "Cycle Number": { number: entry.cycleNumber },
    "Period Start": { date: { start: entry.periodStart } },
    "Period Length (days)": { number: entry.periodLength },
    "Cycle Length (days)": { number: entry.cycleLength },
  };

  if (entry.periodEnd) {
    properties["Period End"] = { date: { start: entry.periodEnd } };
  }
  if (entry.currentPhase) {
    properties["Current Phase"] = { select: { name: entry.currentPhase } };
  }
  if (entry.symptoms.length > 0) {
    properties["Symptoms"] = { multi_select: entry.symptoms.map((s) => ({ name: s })) };
  }
  if (entry.notes) {
    properties["Notes"] = { rich_text: [{ text: { content: entry.notes } }] };
  }

  const page = await notion.pages.create({
    parent: { database_id: DB_ID },
    properties: properties as Record<string, never>,
  });

  cacheInvalidate("cycle-");
  return page.id;
}

export async function updateCycleEntry(
  pageId: string,
  updates: Partial<Pick<CycleEntry, "periodEnd" | "periodLength" | "cycleLength" | "currentPhase" | "symptoms" | "notes">>
): Promise<void> {
  const properties: Record<string, unknown> = {};

  if (updates.periodEnd !== undefined) {
    properties["Period End"] = { date: { start: updates.periodEnd } };
  }
  if (updates.periodLength !== undefined) {
    properties["Period Length (days)"] = { number: updates.periodLength };
  }
  if (updates.cycleLength !== undefined) {
    properties["Cycle Length (days)"] = { number: updates.cycleLength };
  }
  if (updates.currentPhase !== undefined) {
    properties["Current Phase"] = { select: { name: updates.currentPhase } };
  }
  if (updates.symptoms !== undefined) {
    properties["Symptoms"] = { multi_select: updates.symptoms.map((s) => ({ name: s })) };
  }
  if (updates.notes !== undefined) {
    properties["Notes"] = { rich_text: [{ text: { content: updates.notes } }] };
  }

  await notion.pages.update({
    page_id: pageId,
    properties: properties as Record<string, never>,
  });

  cacheInvalidate("cycle-");
}

// ── Phase Calculation ────────────────────────────────────
export function calculateCycleStatus(entries: CycleEntry[]): CycleStatus | null {
  if (entries.length === 0) return null;

  const current = entries[0];
  if (!current.periodStart) return null;

  // Calculate weighted average cycle length from recent completed cycles
  const completedCycles = entries.filter((e) => e.cycleLength > 0);
  let avgCycleLength = 34; // default
  if (completedCycles.length > 0) {
    // Weighted average: more recent cycles weighted more
    let weightedSum = 0;
    let weightTotal = 0;
    completedCycles.slice(0, 6).forEach((c, i) => {
      const weight = completedCycles.length - i;
      weightedSum += c.cycleLength * weight;
      weightTotal += weight;
    });
    avgCycleLength = Math.round(weightedSum / weightTotal);
  }

  // Average period length
  const completedPeriods = entries.filter((e) => e.periodLength > 0);
  let avgPeriodLength = 4;
  if (completedPeriods.length > 0) {
    avgPeriodLength = Math.round(
      completedPeriods.slice(0, 6).reduce((sum, c) => sum + c.periodLength, 0) /
        Math.min(completedPeriods.length, 6)
    );
  }

  const periodStart = new Date(current.periodStart);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  periodStart.setHours(0, 0, 0, 0);

  const cycleDay = Math.floor((today.getTime() - periodStart.getTime()) / (1000 * 60 * 60 * 24)) + 1;

  // Use current entry's period length if available, else average
  const periodLength = current.periodLength > 0 ? current.periodLength : avgPeriodLength;
  const cycleLength = avgCycleLength;

  // Phase boundaries
  const follicularStart = periodLength + 1;
  const ovulationStart = Math.round(cycleLength * 0.43);
  const lutealStart = Math.round(cycleLength * 0.50);

  const phases: { name: CyclePhase; startDay: number; endDay: number }[] = [
    { name: "Menstrual", startDay: 1, endDay: periodLength },
    { name: "Follicular", startDay: follicularStart, endDay: ovulationStart - 1 },
    { name: "Ovulation", startDay: ovulationStart, endDay: lutealStart - 1 },
    { name: "Luteal", startDay: lutealStart, endDay: cycleLength },
  ];

  let currentPhase: CyclePhase = "Luteal";
  let phaseDay = 1;
  let phaseTotalDays = 1;

  for (const phase of phases) {
    if (cycleDay >= phase.startDay && cycleDay <= phase.endDay) {
      currentPhase = phase.name;
      phaseDay = cycleDay - phase.startDay + 1;
      phaseTotalDays = phase.endDay - phase.startDay + 1;
      break;
    }
  }

  // If past cycle length, assume new luteal or overdue
  if (cycleDay > cycleLength) {
    currentPhase = "Luteal";
    phaseDay = cycleDay - lutealStart + 1;
    phaseTotalDays = cycleDay - lutealStart + 1;
  }

  const recentCycles = completedCycles.slice(0, 3).map((c) => ({
    start: c.periodStart,
    length: c.cycleLength,
    periodLength: c.periodLength,
  }));

  // Calculate next period prediction
  const nextPeriodMs = periodStart.getTime() + avgCycleLength * 24 * 60 * 60 * 1000;
  const nextPeriodDateObj = new Date(nextPeriodMs);
  const nextPeriodDate = nextPeriodDateObj.toISOString().split("T")[0];
  const daysUntilPeriod = Math.ceil((nextPeriodMs - today.getTime()) / (1000 * 60 * 60 * 24));

  return {
    currentPhase,
    cycleDay,
    cycleLength,
    periodLength,
    periodStart: current.periodStart,
    periodEnd: current.periodEnd,
    phaseDay,
    phaseTotalDays,
    phases,
    recentCycles,
    nextPeriodDate,
    daysUntilPeriod,
  };
}

// ── Phase Tips ───────────────────────────────────────────
export function getPhaseTips(phase: CyclePhase): { nutrition: string; fitness: string; wellness: string } {
  const tips: Record<CyclePhase, { nutrition: string; fitness: string; wellness: string }> = {
    Menstrual: {
      nutrition: "Focus on iron-rich foods (spinach, lentils), warm meals, and anti-inflammatory spices like turmeric.",
      fitness: "Light movement — gentle yoga, walks. Listen to your body and rest if needed.",
      wellness: "Prioritize rest and self-care. Journal, meditate, and reduce commitments.",
    },
    Follicular: {
      nutrition: "Increase protein and complex carbs. Great time for trying new recipes and fresh foods.",
      fitness: "Energy is rising — try new workouts, HIIT, strength training. Push yourself!",
      wellness: "Creativity peaks. Start new projects, brainstorm content ideas, and socialize.",
    },
    Ovulation: {
      nutrition: "Light, fresh meals. Focus on fiber and antioxidant-rich foods.",
      fitness: "Peak performance window — go for PRs, high-intensity workouts, and group classes.",
      wellness: "Most social and confident phase. Great for networking, recording content, and meetings.",
    },
    Luteal: {
      nutrition: "Complex carbs, magnesium-rich foods (dark chocolate, nuts). Stay hydrated.",
      fitness: "Moderate intensity — strength training, pilates, steady cardio. Avoid overexertion.",
      wellness: "Focus on routine tasks, organization, and winding down. Extra sleep helps.",
    },
  };
  return tips[phase];
}
