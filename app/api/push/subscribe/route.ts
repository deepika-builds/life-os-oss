import { NextRequest, NextResponse } from "next/server";
import { getRequestStorage } from "@/lib/storage/request";
import { pushSubscribeSchema, pushUnsubscribeSchema } from "@/lib/schemas/push";
import { safeMessage } from "@/lib/error-response";

// storage.savePushSubscription/deletePushSubscription throw a message
// containing "not configured" (lib/notion.ts's notConfiguredError()) when the
// self-host backend has no NOTION_PUSH_SUBSCRIPTIONS_DB set up. That's the one
// error shape that should surface as "this deployment hasn't turned reminders
// on" (503) rather than a generic failure (500).
function isNotConfiguredError(error: unknown): boolean {
  return error instanceof Error && error.message.includes("not configured");
}

// POST /api/push/subscribe — upsert a browser PushSubscription. `endpoint` is
// the natural key: resubscribing under the same endpoint (e.g. refreshed
// encryption keys) overwrites the existing row rather than duplicating it.
export async function POST(request: NextRequest) {
  try {
    const json = await request.json().catch(() => null);
    const parsed = pushSubscribeSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
    }

    const storage = await getRequestStorage();
    await storage.savePushSubscription({
      endpoint: parsed.data.endpoint,
      p256dh: parsed.data.keys.p256dh,
      auth: parsed.data.keys.auth,
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    if (isNotConfiguredError(error)) {
      return NextResponse.json(
        { error: safeMessage(error, "Push notifications aren't configured on this deployment.") },
        { status: 503 }
      );
    }
    console.error("Push subscribe error:", error);
    return NextResponse.json(
      { error: safeMessage(error, "Failed to save push subscription") },
      { status: 500 }
    );
  }
}

// DELETE /api/push/subscribe — remove a subscription (Profile "Reminders"
// toggled off, or the browser reports the endpoint expired).
export async function DELETE(request: NextRequest) {
  try {
    const json = await request.json().catch(() => null);
    const parsed = pushUnsubscribeSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
    }

    const storage = await getRequestStorage();
    await storage.deletePushSubscription(parsed.data.endpoint);
    return NextResponse.json({ success: true });
  } catch (error) {
    if (isNotConfiguredError(error)) {
      return NextResponse.json(
        { error: safeMessage(error, "Push notifications aren't configured on this deployment.") },
        { status: 503 }
      );
    }
    console.error("Push unsubscribe error:", error);
    return NextResponse.json(
      { error: safeMessage(error, "Failed to remove push subscription") },
      { status: 500 }
    );
  }
}
