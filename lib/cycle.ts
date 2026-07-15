import { Client, APIErrorCode, APIResponseError } from "@notionhq/client";
import { cacheGet, cacheSet, cacheInvalidate } from "./cache";
import { localDateString } from "./date";
import { splitForRichText } from "./notion-text";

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
  /**
   * Date-stamped symptom history: symptom → deduped `YYYY-MM-DD` dates it was
   * logged on. Optional — legacy entries (and self-host DBs predating this
   * column) lack it entirely; absence is NOT the same as `{}` in storage, but
   * callers should treat both the same way (no dated history yet). Rides a
   * separate "Symptom Log" Notion rich_text column / `symptom_log` jsonb
   * column; the `symptoms` multi-select/text[] above stays a flat per-cycle
   * list, untouched by this field.
   */
  symptomLog?: Record<string, string[]>;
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

/**
 * Parses the "Symptom Log" rich_text column into `symptomLog`. Mirrors
 * parseSavedMeal's tolerance (lib/saved-meals.ts): empty column, malformed
 * JSON, or a value whose shape isn't `Record<string, string[]>` all parse to
 * `undefined` (absent) rather than throwing — one corrupt/legacy row can't
 * take down the whole read. The shape check is whole-object: any offending
 * key rejects the entire parsed value rather than silently dropping just
 * that key, so a partially-corrupt blob doesn't masquerade as a smaller
 * valid one.
 */
function getSymptomLog(props: Props, name: string): Record<string, string[]> | undefined {
  const raw = getText(props, name);
  if (!raw) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return undefined;
  for (const value of Object.values(parsed as Record<string, unknown>)) {
    if (!Array.isArray(value) || !value.every((d) => typeof d === "string")) return undefined;
  }
  return parsed as Record<string, string[]>;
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
    symptomLog: getSymptomLog(p, "Symptom Log"),
    notes: getText(p, "Notes"),
  };
}

// ── CRUD ─────────────────────────────────────────────────
export async function getCycleEntries(limit = 10): Promise<CycleEntry[]> {
  const cacheKey = `cycle-entries:${limit}`;
  const cached = await cacheGet<CycleEntry[]>(cacheKey);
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

  await cacheSet(cacheKey, entries, 60_000);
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

  await cacheInvalidate("cycle-");
  return page.id;
}

const SYMPTOM_LOG_PROPERTY = "Symptom Log";

/** Builds the "Symptom Log" rich_text property payload: JSON, chunked (see splitForRichText). */
function symptomLogProperty(log: Record<string, string[]>): { rich_text: { text: { content: string } }[] } {
  return {
    rich_text: splitForRichText(JSON.stringify(log)).map((chunk) => ({ text: { content: chunk } })),
  };
}

/**
 * True iff `error` is the Notion validation_error a self-host DB throws when
 * `pages.update` is asked to write a property name absent from that
 * database's schema — the case a DB created before this feature shipped hits
 * for `propertyName`. Notion's message for this specific failure has the
 * shape `"<Name> is not a property that exists."`; matched narrowly (error
 * code + message mentions both the property name and that exact phrase) so a
 * genuine validation bug in the payload (e.g. a malformed date) still
 * surfaces as a real error instead of being swallowed.
 */
function isUnknownPropertyError(error: unknown, propertyName: string): boolean {
  if (!APIResponseError.isAPIResponseError(error)) return false;
  if (error.code !== APIErrorCode.ValidationError) return false;
  // Brittleness accepted: the English-substring match breaks if Notion ever
  // rewords this message — but it fails LOUD (the degrade retry stops firing
  // and the original error propagates), and the ValidationError enum gate
  // above is the stable, contract-level part of the check.
  return (
    error.message.includes(propertyName) &&
    error.message.includes("is not a property that exists")
  );
}

export async function updateCycleEntry(
  pageId: string,
  updates: Partial<
    Pick<
      CycleEntry,
      "periodStart" | "periodEnd" | "periodLength" | "cycleLength" | "currentPhase" | "symptoms" | "symptomLog" | "notes"
    >
  >
): Promise<void> {
  const properties: Record<string, unknown> = {};

  if (updates.periodStart !== undefined) {
    properties["Period Start"] = { date: { start: updates.periodStart } };
  }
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
  if (updates.symptomLog !== undefined) {
    properties[SYMPTOM_LOG_PROPERTY] = symptomLogProperty(updates.symptomLog);
  }
  if (updates.notes !== undefined) {
    properties["Notes"] = { rich_text: [{ text: { content: updates.notes } }] };
  }

  try {
    await notion.pages.update({
      page_id: pageId,
      properties: properties as Record<string, never>,
    });
  } catch (error) {
    // Unknown-column degrade: a self-host Notion DB that predates this
    // feature (see scripts/setup-notion-databases.ts) has no "Symptom Log"
    // column, and Notion rejects the whole update when any one property is
    // unrecognized. The symptomLog portion must never take the primary write
    // (Symptoms, dates, phase, ...) down with it, so on that specific
    // failure, retry once with just that property dropped.
    if (updates.symptomLog !== undefined && isUnknownPropertyError(error, SYMPTOM_LOG_PROPERTY)) {
      const rest = { ...properties };
      delete rest[SYMPTOM_LOG_PROPERTY];
      await notion.pages.update({
        page_id: pageId,
        properties: rest as Record<string, never>,
      });
    } else {
      throw error;
    }
  }

  await cacheInvalidate("cycle-");
}

/** Archives (soft-deletes) a cycle entry by id. */
export async function deleteCycleEntry(pageId: string): Promise<void> {
  await notion.pages.update({ page_id: pageId, archived: true });
  await cacheInvalidate("cycle-");
}

/**
 * The user's typical bleed length, from her own logged history: the median of
 * periodLength values in [1, 14] — excludes 0 (unset/open entries) and >14
 * (corrupted-era absurdities). Even count → the LOWER median: with the tiny
 * samples involved a conservative (shorter) estimate is the safer auto-close.
 * No valid values at all → 5, a typical bleed. The result is clamped to
 * [2, 10] so even a fringe-but-valid history can't yield a degenerate
 * estimate. Pure — used by the period_started auto-close guard.
 */
export function typicalPeriodLength(entries: CycleEntry[]): number {
  const valid = entries
    .map((e) => e.periodLength)
    .filter((n) => n >= 1 && n <= 14)
    .sort((a, b) => a - b);
  if (valid.length === 0) return 5;
  const median = valid[Math.floor((valid.length - 1) / 2)]; // even count → lower middle
  return Math.min(10, Math.max(2, median));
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

  // Calculate next period prediction. Use localDateString (not toISOString)
  // so the date is formatted in the user's timezone — toISOString() reads back
  // the UTC date and silently rolls back a day for positive UTC offsets.
  const nextPeriodMs = periodStart.getTime() + avgCycleLength * 24 * 60 * 60 * 1000;
  const nextPeriodDate = localDateString(new Date(nextPeriodMs));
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

// ── Phase Guidance (day-specific) ───────────────────────
export interface PhaseGuidance {
  headline: string;
  mood: string;
  nutrition: string;
  workout: string;
  wellness: string;
}

export function getPhaseGuidance(phase: CyclePhase, phaseDay: number, phaseTotalDays: number): PhaseGuidance {
  const progress = phaseTotalDays > 1 ? (phaseDay - 1) / (phaseTotalDays - 1) : 0;
  const isEarly = progress <= 0.33;
  const isMid = progress > 0.33 && progress <= 0.66;

  if (phase === "Menstrual") {
    if (isEarly) {
      return {
        headline: phaseDay === 1 ? "Day 1 — flow beginning" : "Heavy flow, rest is the priority",
        mood: "Low energy and cramping are expected. This is your most inward day — honour it.",
        nutrition: "Iron is urgent: eat spinach, lentils, or beets with a vitamin C source to absorb it better. Ginger or turmeric tea helps with cramps.",
        workout: "Rest or 15–20 min of gentle yoga only. Nothing high intensity. A slow walk fully counts.",
        wellness: "Hot water bottle, extra sleep, clear your calendar if you can. This isn't weakness — it's smart recovery.",
      };
    }
    if (isMid) {
      return {
        headline: "Flow tapering, some relief",
        mood: "Slightly more energy than days 1–2. Still introspective but noticeably lighter.",
        nutrition: "Warm soups, dal, and iron-rich meals. Avoid cold or raw foods — digestion prefers warmth right now.",
        workout: "Gentle stretching, yin yoga, or a short walk. Check in with your body before deciding.",
        wellness: "Journaling hits different during menstruation — clarity and insights tend to surface. Give it 10 minutes today.",
      };
    }
    return {
      headline: "Flow lightening, energy returning",
      mood: "You'll feel a real shift today — estrogen is beginning to rise. Mood is lifting.",
      nutrition: "Keep rebuilding iron stores. Dark leafy greens with every meal, turmeric in your cooking for anti-inflammation.",
      workout: "Easy jog or beginner Pilates. Your body is coming back online — see what feels good.",
      wellness: "Set intentions for the cycle ahead. You're emerging — use this moment to plan what you want to create.",
    };
  }

  if (phase === "Follicular") {
    if (isEarly) {
      return {
        headline: "Estrogen rising, energy building",
        mood: "Optimistic, curious, and clearer-headed. Creative energy is starting to flow.",
        nutrition: "Protein and complex carbs to fuel the energy surge — eggs, legumes, whole grains. Fermented foods support estrogen clearance.",
        workout: "Light cardio, yoga flows, or easy strength training. Build momentum gradually.",
        wellness: "Try something new — a different workout, a fresh content angle, or a recipe you've been saving. Your brain is primed for novelty.",
      };
    }
    if (isMid) {
      return {
        headline: "Motivation climbing, mind is sharp",
        mood: "Social, motivated, quick-thinking. You're in a natural flow state right now.",
        nutrition: "Higher protein to match your output — chicken, fish, paneer, tofu, eggs. Your muscles are primed to respond.",
        workout: "Push it: HIIT, strength training, dance. Your body is recovering faster than usual.",
        wellness: "Schedule demanding work, pitching, and social plans this week. Your capacity is genuinely higher than average.",
      };
    }
    return {
      headline: "Approaching peak — most magnetic phase is next",
      mood: "Confident, communicative, energetic. This is one of your best windows of the whole cycle.",
      nutrition: "Fibre-rich and antioxidant foods — berries, broccoli, flaxseeds — to support estrogen metabolism.",
      workout: "Go for personal records. Strength and endurance are near peak. Don't hold back.",
      wellness: "Bold moves now: pitch, post, film, reach out. Your confidence is real and it shows.",
    };
  }

  if (phase === "Ovulation") {
    if (progress <= 0.5) {
      return {
        headline: "Ovulation — your peak window",
        mood: "Maximum confidence, warmth, and charisma. You're at your most magnetic right now.",
        nutrition: "Light and clean: salads, fresh fruit, leafy greens. Skip heavy meals that cause bloating.",
        workout: "Your strongest performance day. Best time for PRs, competitions, or intense classes.",
        wellness: "Show up fully — record content, lead the meeting, have the conversation you've been putting off. You're radiant.",
      };
    }
    return {
      headline: "Ovulation wrapping up",
      mood: "Still high energy but a subtle shift is beginning as progesterone starts to rise.",
      nutrition: "Start introducing magnesium-rich foods (pumpkin seeds, dark chocolate, almonds) to ease the luteal transition.",
      workout: "High intensity still works well. Enjoy peak performance while it lasts.",
      wellness: "Wrap up big commitments and creative pushes. The wind-down begins in a few days.",
    };
  }

  // Luteal
  if (isEarly) {
    return {
      headline: "Luteal begins — grounded and focused",
      mood: "Calm, detail-oriented, and internally focused. Progesterone has a grounding effect.",
      nutrition: "Magnesium (nuts, seeds, dark leafy greens) and B vitamins to support your nervous system. Start reducing sugar now.",
      workout: "Strength training and moderate cardio still work well. Body temperature is slightly elevated — stay hydrated.",
      wellness: "Deep work mode: editing, analysing, organising, finishing things you started. You're efficient right now.",
    };
  }
  if (isMid) {
    return {
      headline: "PMS window — mood shifts are hormonal, not you",
      mood: "Irritability, sensitivity, or low mood may show up. This is progesterone + estrogen drop. It's not a character flaw.",
      nutrition: "Complex carbs reduce cravings — sweet potato, oats, brown rice. Dark chocolate (70%+) for magnesium. Cut back on caffeine.",
      workout: "Moderate intensity: Pilates, steady cardio, strength at 70–80%. Honour your fatigue signals — don't bulldoze through them.",
      wellness: "Journal the frustrations instead of acting on them. Baths, early bedtimes, and saying no to social obligations go a long way.",
    };
  }
  return {
    headline: "Pre-menstrual — rest is productive",
    mood: "Fatigue, low mood, or tearfulness are common. Your period is days away. You're not broken.",
    nutrition: "Warming comfort foods: soups, dahl, herbal teas. Avoid alcohol and excess caffeine — they amplify PMS symptoms significantly.",
    workout: "Gentle movement only: walks, restorative yoga, stretching. Do not push through fatigue.",
    wellness: "Your body is preparing to shed. Reduce commitments, protect your sleep, and be genuinely kind to yourself.",
  };
}

// ── Kept for backwards compatibility ────────────────────
// Phase-level summary tips (not day-specific). Distinct from getPhaseGuidance,
// which returns finer-grained advice keyed on the day within a phase. Each
// summary reflects the canonical guidance for the phase as a whole.
const PHASE_TIPS: Record<CyclePhase, { nutrition: string; fitness: string; wellness: string }> = {
  Menstrual: {
    nutrition:
      "Iron is the priority: leafy greens, lentils, and beets paired with vitamin C for absorption. Warming, anti-inflammatory foods like ginger and turmeric help with cramps.",
    fitness:
      "Low intensity only — gentle yoga, stretching, or a slow walk. Rest is the smart choice; nothing high intensity.",
    wellness:
      "Prioritise rest and recovery: extra sleep, a hot water bottle, and a lighter calendar. This isn't weakness — it's smart recovery.",
  },
  Follicular: {
    nutrition:
      "Protein and complex carbs to fuel rising energy — eggs, legumes, whole grains. Fermented and fibre-rich foods support estrogen metabolism.",
    fitness:
      "Build momentum: light-to-moderate cardio, yoga flows, and progressively heavier strength training as energy climbs.",
    wellness:
      "Start new projects and brainstorm — your brain is primed for novelty. Schedule demanding work and bold moves this week.",
  },
  Ovulation: {
    nutrition:
      "Light and clean: salads, fresh fruit, and leafy greens. Skip heavy meals that cause bloating during your peak window.",
    fitness:
      "Your strongest window — go high intensity. Best time for PRs, competitions, or intense classes.",
    wellness:
      "Show up fully: record content, lead the meeting, have the conversation you've been putting off. You're at your most magnetic.",
  },
  Luteal: {
    nutrition:
      "Magnesium-rich foods (nuts, seeds, dark leafy greens, dark chocolate) and B vitamins to support your nervous system. Reduce sugar and caffeine to ease PMS.",
    fitness:
      "Moderate intensity: Pilates, steady cardio, and strength at 70–80%. Honour fatigue signals as your period approaches.",
    wellness:
      "Deep work and finishing what you started early on; later, protect your sleep, reduce commitments, and be kind to yourself.",
  },
};

export function getPhaseTips(phase: CyclePhase): { nutrition: string; fitness: string; wellness: string } {
  return PHASE_TIPS[phase];
}
