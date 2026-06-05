// ── Razorpay wrapper ─────────────────────────────────────────────────────────
//
// All billing is OPT-IN: if RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET are not set,
// billingEnabled() is false and the app runs with no paid tier (self-host /
// free). Web payments use Razorpay (not Stripe — RBI restricts recurring
// international cards in India). Node runtime only (uses node:crypto + the
// razorpay SDK).

import crypto from "node:crypto";
import Razorpay from "razorpay";

export function billingEnabled(): boolean {
  return (
    !!process.env.RAZORPAY_KEY_ID &&
    !!process.env.RAZORPAY_KEY_SECRET
  );
}

let client: Razorpay | null = null;

export function razorpay(): Razorpay {
  if (!billingEnabled()) {
    throw new Error("razorpay(): billing not configured (RAZORPAY_* env unset)");
  }
  if (!client) {
    client = new Razorpay({
      key_id: process.env.RAZORPAY_KEY_ID!,
      key_secret: process.env.RAZORPAY_KEY_SECRET!,
    });
  }
  return client;
}

/**
 * Verify a Razorpay webhook signature against the raw request body.
 * Uses a timing-safe compare. Returns false (never throws) on any mismatch or
 * missing secret so callers can reject cleanly with 400.
 */
export function verifyWebhookSignature(
  rawBody: string,
  signature: string | null
): boolean {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!secret || !signature) return false;
  try {
    const expected = crypto
      .createHmac("sha256", secret)
      .update(rawBody)
      .digest("hex");
    const a = Buffer.from(expected);
    const b = Buffer.from(signature);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}
