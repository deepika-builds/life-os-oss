import { NextRequest, NextResponse } from "next/server";
import { verifyWebhookSignature, billingEnabled } from "@/lib/billing/razorpay";
import { createServiceSupabase } from "@/lib/supabase/service";

// POST /api/billing/webhook — Razorpay subscription lifecycle events.
//
// This route is PUBLIC (no Supabase session) — Razorpay's servers call it — so
// it authenticates by HMAC signature verification against the raw body. It's
// listed in middleware's SELF_AUTHENTICATING_API_PREFIXES so the session gate
// doesn't 401 it in hosted mode. Writes use the service-role client (no user
// session here).
//
// Configure the endpoint + secret in the Razorpay dashboard; set
// RAZORPAY_WEBHOOK_SECRET to match.
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  if (!billingEnabled()) {
    return NextResponse.json({ ok: false }, { status: 503 });
  }

  const raw = await request.text();
  const signature = request.headers.get("x-razorpay-signature");
  if (!verifyWebhookSignature(raw, signature)) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 400 });
  }

  let event: {
    event?: string;
    payload?: { subscription?: { entity?: { id?: string; current_end?: number } } };
  };
  try {
    event = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Bad JSON" }, { status: 400 });
  }

  const type = event.event;
  const sub = event.payload?.subscription?.entity;
  if (!sub?.id) {
    // Not a subscription event we care about (e.g. a payment.* event) — ack it.
    return NextResponse.json({ ok: true });
  }

  const patch: Record<string, unknown> = {};
  switch (type) {
    case "subscription.activated":
    case "subscription.charged":
    case "subscription.resumed":
      patch.status = "active";
      patch.plan = "pro";
      if (sub.current_end) {
        patch.current_period_end = new Date(sub.current_end * 1000).toISOString();
      }
      break;
    case "subscription.cancelled":
      patch.status = "cancelled";
      break;
    case "subscription.completed":
    case "subscription.expired":
      patch.status = "expired";
      break;
    case "subscription.halted":
    case "subscription.paused":
      patch.status = "paused";
      break;
    default:
      return NextResponse.json({ ok: true }); // unhandled event — ack
  }

  const supabase = createServiceSupabase();
  const { error } = await supabase
    .from("subscriptions")
    .update(patch)
    .eq("razorpay_subscription_id", sub.id);
  if (error) {
    console.error("webhook subscription update failed:", error);
    // 500 so Razorpay retries.
    return NextResponse.json({ error: "update failed" }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
