import { NextRequest, NextResponse } from "next/server";
import { getRequestStorage } from "@/lib/storage/request";
import { buildTrends, type TrendsPayload } from "@/lib/trends";
import { cacheGet, cacheSet } from "@/lib/cache";
import { localDateString, localDateStringOffset } from "@/lib/date";

const CACHE_TTL_MS = 5 * 60 * 1000;
const MIN_DAYS = 7;
const MAX_DAYS = 90;
const DEFAULT_DAYS = 30;

// Self-host cache-scope constant — see resolveCacheScope() below. Single
// unguessable-ish token is fine since self-host is single-tenant already.
const SELF_HOST_CACHE_SCOPE = "self";

// lib/trends.ts is a DELIBERATE parallel implementation to
// app/api/voice/food-patterns/route.ts, not a shared extraction — see the
// comment at the top of lib/trends.ts. This route is the UI-facing consumer
// (chart-ready per-day series); food-patterns is the prompt-facing consumer
// (voice agent tool context). Do not merge them.

/**
 * Resolve the per-request cache-key scope.
 *
 * lib/cache.ts is a SHARED cache (a module-global Map on a warm lambda, or a
 * single Upstash instance) — any route that keys into it must be scoped
 * per-tenant in hosted mode, or one user's cached response gets served to a
 * different user within the TTL window (final review finding C1: this route
 * used to key purely by `trends:<start>:<end>`, with no user scoping at all).
 *
 * • Self-host (no `NEXT_PUBLIC_SUPABASE_URL`): single-tenant — one Notion
 *   workspace, no per-request user identity — so a constant scope keeps the
 *   existing cache behaviour unchanged.
 * • Hosted (Supabase): scope by the authenticated user's id, resolved the
 *   same way `lib/storage/supabase-adapter.ts`'s `uid()` and
 *   `app/api/billing/status/route.ts` do — `supabase.auth.getUser()` against
 *   a request-scoped client built from cookies (imported dynamically, same
 *   as `lib/storage/request.ts`, so the self-host bundle never pulls in
 *   `@supabase/ssr` / `next/headers`).
 *
 * Returns `null` when hosted but unauthenticated; callers MUST skip the
 * cache in that case rather than share or guess a key — the downstream
 * `getRequestStorage()` call will fail on the same missing session anyway.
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

export async function GET(request: NextRequest) {
  try {
    const rawDays = Number(request.nextUrl.searchParams.get("days") ?? DEFAULT_DAYS);
    const days = Number.isFinite(rawDays)
      ? Math.min(MAX_DAYS, Math.max(MIN_DAYS, Math.round(rawDays)))
      : DEFAULT_DAYS;

    const end = localDateString();
    const start = localDateStringOffset(-(days - 1));

    const scope = await resolveCacheScope();
    const cacheKey = scope ? `trends:${scope}:${start}:${end}` : null;

    if (cacheKey) {
      const cached = await cacheGet<TrendsPayload>(cacheKey);
      if (cached) return NextResponse.json(cached);
    }

    const storage = await getRequestStorage();
    const meals = await storage.getNutritionRange(start, end);
    const payload = buildTrends(meals, start, end);

    if (cacheKey) {
      await cacheSet(cacheKey, payload, CACHE_TTL_MS);
    }
    return NextResponse.json(payload);
  } catch (error) {
    console.error("Trends error:", error);
    return NextResponse.json({ error: "Failed to fetch trends" }, { status: 500 });
  }
}
