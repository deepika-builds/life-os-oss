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

/**
 * Returns a copy of `entry` with the workout at `index` removed. Pure and
 * backend-neutral — operates only on the `FitnessEntry` domain type, so it
 * works the same whether the caller re-saves through the Notion or Supabase
 * adapter. Steps/calories/rings and the order of the remaining workouts are
 * untouched. Callers persist the result via the existing full-entry upsert;
 * there's no per-workout delete since workouts live on the day's single row.
 */
export function removeWorkout(entry: FitnessEntry, index: number): FitnessEntry {
  return {
    ...entry,
    workouts: entry.workouts.filter((_, i) => i !== index),
  };
}

// ── CRUD ─────────────────────────────────────────────────
export async function getTodayFitness(date: string): Promise<FitnessEntry | null> {
  const cacheKey = `fitness:${date}`;
  const cached = await cacheGet<FitnessEntry | null>(cacheKey);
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
  await cacheSet(cacheKey, entry, 60_000); // 60s TTL
  return entry;
}

export async function getWeekFitness(startDate: string): Promise<FitnessEntry[]> {
  const cacheKey = `fitness-week:${startDate}`;
  const cached = await cacheGet<FitnessEntry[]>(cacheKey);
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

  await cacheSet(cacheKey, entries, 60_000);
  return entries;
}

/**
 * Builds the Notion properties payload for a fitness upsert. Pure — exported
 * for unit testing.
 *
 * `mode` matters for the workout fields: Notion `pages.update` leaves absent
 * properties untouched, so on the "update" path the dedicated workout fields
 * ("Workout Type", "Workout Duration (min)", heart rates) must be explicitly
 * cleared (`{ select: null }` / `{ number: null }`) when the value is gone —
 * otherwise removing the day's last workout leaves stale fields behind and
 * `parseEntry` resurrects the workout on the next read. On "create" there is
 * nothing stale to clear, so the fields are simply omitted.
 */
export function buildFitnessProperties(
  data: Omit<FitnessEntry, "id">,
  mode: "create" | "update"
): Record<string, unknown> {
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
    else if (mode === "update") properties["Avg Heart Rate"] = { number: null };
    if (firstWorkout.maxHeartRate) properties["Max Heart Rate"] = { number: firstWorkout.maxHeartRate };
    else if (mode === "update") properties["Max Heart Rate"] = { number: null };
  } else if (mode === "update") {
    properties["Workout Type"] = { select: null };
    properties["Workout Duration (min)"] = { number: null };
    properties["Avg Heart Rate"] = { number: null };
    properties["Max Heart Rate"] = { number: null };
  }

  return properties;
}

export async function createOrUpdateFitness(data: Omit<FitnessEntry, "id">): Promise<string> {
  // Check if entry exists for this date
  const existing = await getTodayFitness(data.date);

  const properties = buildFitnessProperties(data, existing ? "update" : "create");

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

  await cacheInvalidate("fitness");
  return id;
}
