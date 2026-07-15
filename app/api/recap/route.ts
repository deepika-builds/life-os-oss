import { NextRequest, NextResponse } from "next/server";
import { getRequestStorage } from "@/lib/storage/request";
import { buildWeekRecap } from "@/lib/recap";
import { computeDailyTotals } from "@/lib/nutrition";
import { cacheGet, cacheSet } from "@/lib/cache";
import { isValidDateString, localDateString, mondayOf } from "@/lib/date";
import { safeMessage } from "@/lib/error-response";
import type { WeekRecap } from "@/lib/types";

// GET /api/recap?start=YYYY-MM-DD — the five-domain week digest (Track 1b).
// `start` must be a Monday (default: the Monday of the current week); the
// route fans out the per-domain reads, and the pure engine in lib/recap.ts
// does ALL window filtering and aggregation. Degrade contract: each read is
// individually caught → [] so one broken store nulls ITS domain instead of
// 500ing the whole digest.

const CACHE_TTL_MS = 60 * 1000;

// Raw-read overshoot: wellness/skincare/cycle have no range reads, so pull a
// recent-N window that comfortably covers any requestable week (the engine
// trims to [start, end]): 60 wellness entries, 31 skincare days, 12 cycles
// (~a year of cycle context, which calculateCycleStatus also averages over).
const WELLNESS_LIMIT = 60;
const SKINCARE_LIMIT = 31;
const CYCLE_LIMIT = 12;

// Self-host cache-scope constant — single-tenant, so one shared scope token
// keeps behaviour identical to an unscoped key (see resolveCacheScope).
const SELF_HOST_CACHE_SCOPE = "self";

/**
 * Resolve the per-request cache-key scope. Copied from
 * app/api/nutrition/trends/route.ts (final-review finding C1, cross-tenant
 * cache leak): lib/cache.ts is a SHARED cache (module-global Map on a warm
 * lambda, or one Upstash instance), so hosted mode MUST scope keys by the
 * authenticated user id — and skip the cache entirely (return null) when
 * hosted but unauthenticated, rather than share or guess a key.
 */
async function resolveCacheScope(): Promise<string | null> {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL) return SELF_HOST_CACHE_SCOPE;

  const { createServerSupabase } = await import("@/lib/supabase/server");
  const supabase = await createServerSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user?.id ?? null;
}

/** Noon-anchored date shift (house DST idiom — see mondayOf in lib/date.ts). */
function shiftDate(date: string, delta: number): string {
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate() + delta);
  return localDateString(d);
}

/**
 * Run one storage read, degrading failure to `fallback` + console.error.
 * The digest's availability contract: one broken store must never 500 the
 * whole recap — its domain just comes back null from the engine.
 */
async function readOr<T>(
  label: string,
  fallback: T,
  read: () => Promise<T>
): Promise<T> {
  try {
    return await read();
  } catch (error) {
    console.error(`Recap ${label} read failed:`, error);
    return fallback;
  }
}

export async function GET(request: NextRequest) {
  try {
    const today = localDateString();
    const start = request.nextUrl.searchParams.get("start") ?? mondayOf(today);

    // Distinct 400s so the client can tell a malformed date from a
    // mis-anchored or premature one (validation order matches
    // app/api/weight/route.ts: parse guard first, then semantic checks).
    if (!isValidDateString(start)) {
      return NextResponse.json({ error: "Invalid date" }, { status: 400 });
    }
    if (mondayOf(start) !== start) {
      return NextResponse.json(
        { error: "Start must be a Monday" },
        { status: 400 }
      );
    }
    if (start > today) {
      return NextResponse.json(
        { error: "Start can't be in the future" },
        { status: 400 }
      );
    }

    const end = shiftDate(start, 6);

    const scope = await resolveCacheScope();
    const cacheKey = scope ? `recap:${scope}:${start}` : null;

    if (cacheKey) {
      const cached = await cacheGet<WeekRecap>(cacheKey);
      if (cached) return NextResponse.json({ recap: cached });
    }

    const storage = await getRequestStorage();
    const [meals, fitness, wellness, skincare, cycles, weights, profile] =
      await Promise.all([
        readOr("nutrition", [], () => storage.getNutritionRange(start, end)),
        readOr("fitness", [], () => storage.getWeekFitness(start)),
        readOr("wellness", [], () =>
          storage.getRecentWellnessEntries(WELLNESS_LIMIT)
        ),
        readOr("skincare", [], () =>
          storage.getRecentSkincareEntries(SKINCARE_LIMIT)
        ),
        readOr("cycle", [], () => storage.getCycleEntries(CYCLE_LIMIT)),
        // Weight is the one OPTIONAL store: gate on isWeightLogConfigured and
        // never issue the read when unconfigured ([] → engine nulls the
        // domain) — same honest-degrade stance as app/api/weight/route.ts.
        readOr("weight", [], async () => {
          const configured = await storage.isWeightLogConfigured();
          if (!configured) return [];
          return storage.getWeightEntries(start, end);
        }),
        readOr("profile", null, () => storage.getHealthProfile()),
      ]);

    // Targets from the day-summary route's source: getHealthProfile →
    // computeDailyTotals (defaultTargets overridden by profile targets).
    // computeDailyTotals handles a null profile itself (falls back to
    // defaultTargets()), so proteinTarget is ALWAYS numeric here — a missing
    // or failed profile read degrades to the same defaults every other
    // surface shows, never to a null target (spec-review ruling).
    const targets = computeDailyTotals(start, [], profile).targets;

    const recap = buildWeekRecap({
      start,
      end,
      today,
      meals,
      fitness,
      wellness,
      skincare,
      cycles,
      weights,
      targets,
    });

    if (cacheKey) {
      await cacheSet(cacheKey, recap, CACHE_TTL_MS);
    }
    return NextResponse.json({ recap });
  } catch (error) {
    console.error("Recap error:", error);
    return NextResponse.json(
      { error: safeMessage(error, "Failed to build week recap") },
      { status: 500 }
    );
  }
}
