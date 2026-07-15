import { NextRequest, NextResponse } from "next/server";
import { getRequestStorage } from "@/lib/storage/request";
import { localDateString, isValidDateString } from "@/lib/date";
import { safeMessage } from "@/lib/error-response";
import { cyclePatchSchema } from "@/lib/schemas/cycle";
import type { CycleEntry } from "@/lib/cycle";

// Whole-day difference (later − earlier), mirrors app/api/cycle/route.ts's
// period_started/period_ended date math (Math.floor over UTC-midnight Dates —
// safe here since every date is a plain YYYY-MM-DD string).
function daysDiff(laterStr: string, earlierStr: string): number {
  return Math.floor(
    (new Date(laterStr).getTime() - new Date(earlierStr).getTime()) / (1000 * 60 * 60 * 24)
  );
}

/** Locates the target entry plus its chronological neighbours. Entries MUST
 * be newest-first (verified in lib/cycle.ts's Notion query + the Supabase
 * adapter's order clause — Task 1). `older` = the previous (earlier) cycle,
 * `newer` = the following (more recent) cycle; either may be absent at the
 * ends of the list. */
function locate(entries: CycleEntry[], id: string) {
  const index = entries.findIndex((e) => e.id === id);
  if (index === -1) return null;
  return {
    target: entries[index],
    older: entries[index + 1] ?? null,
    newer: index > 0 ? entries[index - 1] : null,
  };
}

// PATCH /api/cycle/<id> { periodStart?, periodEnd? } — edits a past (or the
// current) cycle's dates and recomputes derived fields + affected neighbours
// server-side. See docs/superpowers/specs/2026-07-13-cycle-history-design.md.
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    // trim(): a whitespace-only path segment is still a truthy string and
    // would otherwise reach the store as garbage (the combos lesson).
    if (!id?.trim()) {
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }

    const json = await request.json().catch(() => null);
    const parsed = cyclePatchSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
    }
    const { periodStart, periodEnd } = parsed.data;

    const storage = await getRequestStorage();
    // 100, NOT GET's 24-display cap: the recompute window must cover every
    // entry that can be edited, or a target at the window's edge loses its
    // real older neighbor (overlap guard silently skipped, no re-span).
    const entries = await storage.getCycleEntries(100);
    const located = locate(entries, id);
    if (!located) {
      return NextResponse.json({ error: "Cycle entry not found" }, { status: 404 });
    }
    const { target, older, newer } = located;

    // Calendar validity first, for every provided field, before any other
    // check — round-trip proof (see isValidDateString): rejects unparseable
    // strings ("2026-13-40") AND rollover dates ("2026-02-30" → Mar 2) that
    // a plain NaN check lets through.
    for (const value of [periodStart, periodEnd]) {
      if (value === undefined) continue;
      if (!isValidDateString(value)) {
        return NextResponse.json({ error: "Invalid date" }, { status: 400 });
      }
    }

    const today = localDateString();
    for (const value of [periodStart, periodEnd]) {
      if (value === undefined) continue;
      if (value > today) {
        return NextResponse.json({ error: "Date can't be in the future" }, { status: 400 });
      }
    }

    // Mixed with existing values: whichever side wasn't part of this PATCH
    // keeps the entry's current value for the guards/recompute below.
    const finalStart = periodStart ?? target.periodStart;
    const finalEnd = periodEnd !== undefined ? periodEnd : target.periodEnd;

    if (finalEnd !== null && finalEnd < finalStart) {
      return NextResponse.json(
        { error: "End date can't be before the period started" },
        { status: 400 }
      );
    }

    // Older-boundary overlap (the Track 1 bleed-window rule): a cycle can't
    // start on/before the previous cycle's end (or start, if it never ended).
    if (older) {
      const boundary = older.periodEnd ?? older.periodStart;
      if (finalStart <= boundary) {
        return NextResponse.json(
          { error: "That date overlaps the previous cycle" },
          { status: 400 }
        );
      }
    }

    // Newer-start strict: this cycle's end can't reach into the next cycle.
    if (newer && finalEnd !== null && finalEnd >= newer.periodStart) {
      return NextResponse.json(
        { error: "That date overlaps the next cycle" },
        { status: 400 }
      );
    }

    const periodLength = finalEnd !== null ? daysDiff(finalEnd, finalStart) + 1 : 0;

    const targetUpdates: Record<string, unknown> = {};
    if (periodStart !== undefined) targetUpdates.periodStart = periodStart;
    if (periodEnd !== undefined) targetUpdates.periodEnd = periodEnd;
    targetUpdates.periodLength = periodLength;
    // The target's own cycleLength only depends on a newer entry's start and
    // its own start — only worth recomputing (and writing) when periodStart
    // actually moved and there is a newer entry to measure against. A
    // periodEnd-only edit leaves it byte-for-byte unchanged, so we don't
    // write a no-op field.
    if (periodStart !== undefined && newer) {
      targetUpdates.cycleLength = daysDiff(newer.periodStart, finalStart);
    }
    // Two writes, non-atomic but idempotent: the target (authoritative) goes
    // first, so a crash between them leaves only the older neighbour's
    // cycleLength stale — retrying the same PATCH recomputes and self-heals.
    await storage.updateCycleEntry(target.id, targetUpdates);

    // The older neighbour's cycleLength is `target.periodStart − older.periodStart`
    // — only affected when target.periodStart actually moved.
    if (periodStart !== undefined && older) {
      await storage.updateCycleEntry(older.id, {
        cycleLength: daysDiff(finalStart, older.periodStart),
      });
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("Cycle PATCH error:", error);
    return NextResponse.json(
      { error: safeMessage(error, "Failed to update cycle entry") },
      { status: 500 }
    );
  }
}

// DELETE /api/cycle/<id> — archives (Notion) / hard-deletes (Supabase) the
// entry and re-spans the older neighbour's cycleLength across the gap.
export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    if (!id?.trim()) {
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }

    const storage = await getRequestStorage();
    // 100, NOT GET's 24-display cap — same reasoning as PATCH: the window
    // must include the older neighbor of any deletable entry for the re-span.
    const entries = await storage.getCycleEntries(100);
    const located = locate(entries, id);
    if (!located) {
      return NextResponse.json({ error: "Cycle entry not found" }, { status: 404 });
    }
    const { older, newer } = located;

    await storage.deleteCycleEntry(id);

    if (older) {
      const cycleLength = newer ? daysDiff(newer.periodStart, older.periodStart) : 0;
      await storage.updateCycleEntry(older.id, { cycleLength });
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("Cycle DELETE error:", error);
    return NextResponse.json(
      { error: safeMessage(error, "Failed to delete cycle entry") },
      { status: 500 }
    );
  }
}
