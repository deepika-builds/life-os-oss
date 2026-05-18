import { Client } from "@notionhq/client";
import { cacheGet, cacheSet, cacheInvalidate } from "./cache";
import { localDateString } from "./date";

const notion = new Client({ auth: process.env.NOTION_TOKEN });
const DB_ID = process.env.NOTION_FITNESS_LOG_DB!;

// ── Types ────────────────────────────────────────────────
export type WorkoutType = "Walk" | "Run" | "Gym" | "Yoga" | "Other";

export interface Workout {
  type: WorkoutType;
  duration: number; // minutes
  calories: number;
  avgHeartRate?: number;
  maxHeartRate?: number;
}

export interface FitnessEntry {
  id: string;
  date: string;
  steps: number;
  activeCalories: number;
  restingCalories: number;
  workouts: Workout[];
  moveRingPercent: number;
  exerciseRingPercent: number;
  standRingPercent: number;
  vo2Max: number;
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

function getDate(props: Props, name: string): string | null {
  const p = props[name];
  if (p?.type === "date" && p.date) return p.date.start;
  return null;
}

function parseWorkouts(raw: string): Workout[] {
  if (!raw) return [];
  try {
    return JSON.parse(raw) as Workout[];
  } catch {
    return [];
  }
}

function getSelect(props: Props, name: string): string {
  const p = props[name];
  if (p?.type === "select" && p.select) return p.select.name;
  return "";
}

function parseEntry(page: { id: string; properties: Props }): FitnessEntry {
  const p = page.properties;
  const workoutType = getSelect(p, "Workout Type");
  const workoutDuration = getNumber(p, "Workout Duration (min)");
  const workouts: Workout[] = [];
  if (workoutType) {
    workouts.push({
      type: workoutType as WorkoutType,
      duration: workoutDuration,
      calories: getNumber(p, "Total Calories Burned"),
      avgHeartRate: getNumber(p, "Avg Heart Rate") || undefined,
      maxHeartRate: getNumber(p, "Max Heart Rate") || undefined,
    });
  }

  return {
    id: page.id,
    date: getDate(p, "Date") ?? "",
    steps: getNumber(p, "Steps"),
    activeCalories: getNumber(p, "Active Calories"),
    restingCalories: getNumber(p, "Resting Calories"),
    workouts,
    moveRingPercent: getNumber(p, "Move Ring %"),
    exerciseRingPercent: getNumber(p, "Exercise Ring %"),
    standRingPercent: getNumber(p, "Stand Ring %"),
    vo2Max: getNumber(p, "VO2 Max"),
  };
}

// ── CRUD ─────────────────────────────────────────────────
export async function getTodayFitness(date: string): Promise<FitnessEntry | null> {
  const cacheKey = `fitness:${date}`;
  const cached = cacheGet<FitnessEntry | null>(cacheKey);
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
  cacheSet(cacheKey, entry, 60_000); // 60s TTL
  return entry;
}

export async function getWeekFitness(startDate: string): Promise<FitnessEntry[]> {
  const cacheKey = `fitness-week:${startDate}`;
  const cached = cacheGet<FitnessEntry[]>(cacheKey);
  if (cached) return cached;

  // Calculate end date (7 days from start)
  const start = new Date(startDate);
  const end = new Date(start);
  end.setDate(end.getDate() + 6);
  const endDate = localDateString(end);

  const response = await notion.databases.query({
    database_id: DB_ID,
    filter: {
      and: [
        { property: "Date", date: { on_or_after: startDate } },
        { property: "Date", date: { on_or_before: endDate } },
      ],
    },
    sorts: [{ property: "Date", direction: "ascending" }],
  });

  const entries: FitnessEntry[] = [];
  for (const page of response.results) {
    if (!("properties" in page)) continue;
    entries.push(parseEntry(page as { id: string; properties: Props }));
  }

  cacheSet(cacheKey, entries, 60_000);
  return entries;
}

export async function createOrUpdateFitness(data: Omit<FitnessEntry, "id">): Promise<string> {
  // Check if entry exists for this date
  const existing = await getTodayFitness(data.date);

  // First workout goes into the dedicated fields; rest stored as notes
  const firstWorkout = data.workouts?.[0];

  const properties: Record<string, unknown> = {
    Name: { title: [{ text: { content: `Fitness ${data.date}` } }] },
    Date: { date: { start: data.date } },
    Steps: { number: data.steps },
    "Active Calories": { number: data.activeCalories },
    "Resting Calories": { number: data.restingCalories },
    "Total Calories Burned": { number: data.activeCalories + data.restingCalories },
    "Move Ring %": { number: data.moveRingPercent },
    "Exercise Ring %": { number: data.exerciseRingPercent },
    "Stand Ring %": { number: data.standRingPercent },
    "VO2 Max": { number: data.vo2Max },
  };

  if (firstWorkout) {
    properties["Workout Type"] = { select: { name: firstWorkout.type } };
    properties["Workout Duration (min)"] = { number: firstWorkout.duration };
    if (firstWorkout.avgHeartRate) properties["Avg Heart Rate"] = { number: firstWorkout.avgHeartRate };
    if (firstWorkout.maxHeartRate) properties["Max Heart Rate"] = { number: firstWorkout.maxHeartRate };
  }

  let id: string;

  if (existing) {
    await notion.pages.update({
      page_id: existing.id,
      properties: properties as Record<string, never>,
    });
    id = existing.id;
  } else {
    const page = await notion.pages.create({
      parent: { database_id: DB_ID },
      properties: properties as Record<string, never>,
    });
    id = page.id;
  }

  cacheInvalidate("fitness");
  return id;
}
