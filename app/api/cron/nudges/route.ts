import { NextRequest, NextResponse } from "next/server";
import { getStorage } from "@/lib/storage";
import { decideNudges } from "@/lib/nudges";
import { isPushConfigured, sendPush } from "@/lib/push-sender";
import { getUserTimezone, localDateString } from "@/lib/date";
import { isHostedMode } from "@/lib/deploy-mode";

// GET /api/cron/nudges — evaluates the coarse meal-reminder signals
// (lib/nudges.ts) for every saved push subscription and sends web-push
// notifications for whichever fire. Invoked by vercel.json's cron schedules
// (or a self-host crontab — see docs/reminders-setup.md); never by a browser.
//
// Auth: Vercel automatically sends `Authorization: Bearer ${CRON_SECRET}` on
// scheduled invocations of routes when the CRON_SECRET env var is set — see
// https://vercel.com/docs/cron-jobs/manage-cron-jobs#securing-cron-jobs. We
// verify the exact same header here rather than relying on Vercel's platform
// protection, so the route is safe to hit from any host (self-host crontab,
// manual curl) and fails closed if CRON_SECRET was never configured.
export async function GET(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) {
    return NextResponse.json(
      { error: "Server misconfigured: CRON_SECRET not set" },
      { status: 503 }
    );
  }

  const authHeader = request.headers.get("authorization");
  if (authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // ── Scope decision (Phase D plan) ─────────────────────────────────────────
  // v1 nudge cron is SELF-HOST (Notion, single-tenant) only. Hosted
  // multi-tenant needs service-role storage + per-user iteration — the same
  // gap left open by the apple-sync route — and is deferred to the
  // hosted-cutover bucket (Phase F). Rather than 404/500, hosted deployments
  // get a clean no-op so an accidentally-scheduled cron doesn't alarm anyone.
  // Detection uses the same predicate middleware.ts uses (lib/deploy-mode.ts)
  // so the two surfaces can't drift on what "hosted" means.
  if (isHostedMode()) {
    return NextResponse.json({ skipped: "hosted-mode" });
  }

  if (!isPushConfigured()) {
    return NextResponse.json(
      { error: "Push notifications are not configured (VAPID env missing)" },
      { status: 503 }
    );
  }

  const tz = getUserTimezone();
  // hourCycle: "h23" avoids the Intl quirk where hour12:false can format
  // midnight as "24" instead of "0" — we need a plain 0-23 integer.
  const hour = Number(
    new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", hourCycle: "h23" }).format(
      new Date()
    )
  );
  const today = localDateString(new Date(), tz);

  const storage = getStorage();
  const [meals, profile, subscriptions] = await Promise.all([
    storage.getTodayNutrition(today),
    storage.getHealthProfile(),
    storage.getPushSubscriptions(),
  ]);
  const expectedMeals = profile?.expectedMeals ?? null;

  let sent = 0;
  let gone = 0;
  let skipped = 0;
  let failed = 0;

  for (const sub of subscriptions) {
    // Dedupe/cap state resets daily: kinds sent on a previous day don't count
    // against today's MAX_NUDGES_PER_DAY cap.
    const sentToday = sub.sentDate === today ? sub.sentKinds : [];

    const nudges = decideNudges({ hour, meals, sentToday, expectedMeals });
    if (nudges.length === 0) {
      skipped++;
      continue;
    }

    const newKinds = [...sentToday];
    let subGone = false;

    for (const nudge of nudges) {
      const result = await sendPush(sub, {
        title: nudge.title,
        body: nudge.body,
        url: nudge.url,
      });
      if (result === "sent") {
        sent++;
        newKinds.push(nudge.kind);
      } else if (result === "gone") {
        gone++;
        subGone = true;
        break; // the endpoint is dead — no point trying further nudges to it
      } else {
        failed++;
      }
    }

    if (subGone) {
      await storage.deletePushSubscription(sub.endpoint);
    } else if (newKinds.length > sentToday.length) {
      await storage.markNudgesSent(sub.id, today, newKinds);
    }
  }

  return NextResponse.json({ sent, gone, skipped, failed });
}
