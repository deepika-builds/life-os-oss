// ── Web push sender (Phase D) ────────────────────────────────────────────────
//
// Thin wrapper around the `web-push` package. VAPID credentials are read from
// env but NOT applied at module load: `webpush.setVapidDetails` validates its
// arguments strictly (rejects a missing/malformed subject or keys), so calling
// it eagerly at import time would throw in any environment where the three
// VAPID_* vars aren't set (e.g. every test run, or a self-host deployment that
// hasn't turned reminders on yet). Configuration is applied lazily, once, the
// first time `sendPush` actually needs to send something.
//
// Never throws: the cron route calls this once per subscription in a loop, and
// one malformed/expired subscription must not abort the whole run.

import webpush from "web-push";
import type { PushSubscriptionRecord } from "./types";

export interface PushPayload {
  title: string;
  body: string;
  url: string;
}

export type SendPushResult = "sent" | "gone" | "failed";

function vapidPublicKey(): string | undefined {
  return process.env.VAPID_PUBLIC_KEY;
}
function vapidPrivateKey(): string | undefined {
  return process.env.VAPID_PRIVATE_KEY;
}
function vapidSubject(): string | undefined {
  return process.env.VAPID_SUBJECT;
}

/** True when all three server-side VAPID vars are set. */
export function isPushConfigured(): boolean {
  return !!vapidPublicKey() && !!vapidPrivateKey() && !!vapidSubject();
}

let vapidApplied = false;

function ensureVapidConfigured(): void {
  if (vapidApplied) return;
  // isPushConfigured() is checked again here (not just by the caller) so this
  // function is safe to call on its own.
  const publicKey = vapidPublicKey();
  const privateKey = vapidPrivateKey();
  const subject = vapidSubject();
  if (!publicKey || !privateKey || !subject) {
    throw new Error(
      "sendPush: VAPID not configured — set VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT"
    );
  }
  webpush.setVapidDetails(subject, publicKey, privateKey);
  vapidApplied = true;
}

/**
 * Send one web-push notification. Never throws:
 *   - "sent"   — delivered.
 *   - "gone"   — the push service reports the endpoint no longer exists
 *                (404/410); caller should delete the subscription.
 *   - "failed" — any other error (network, malformed payload, VAPID not
 *                configured, transient 5xx from the push service, etc.); the
 *                subscription is left alone so a transient failure doesn't
 *                lose it.
 */
export async function sendPush(
  sub: PushSubscriptionRecord,
  payload: PushPayload
): Promise<SendPushResult> {
  try {
    ensureVapidConfigured();
  } catch (error) {
    console.warn("sendPush: not configured", error);
    return "failed";
  }

  try {
    await webpush.sendNotification(
      { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
      JSON.stringify(payload)
    );
    return "sent";
  } catch (error) {
    const statusCode = (error as { statusCode?: number } | undefined)?.statusCode;
    if (statusCode === 404 || statusCode === 410) return "gone";
    console.warn("sendPush: delivery failed", error);
    return "failed";
  }
}
