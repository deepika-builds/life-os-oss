import { NextResponse } from "next/server";
import { createServerSupabase } from "@/lib/supabase/server";
import { razorpay, billingEnabled } from "@/lib/billing/razorpay";

// POST /api/billing/create-subscription — start a Pro subscription for the
// signed-in user. Returns the Razorpay short_url to complete checkout. The
// `subscriptions` row is recorded as "created"; the webhook flips it to
// "active" once Razorpay confirms payment.
export async function POST() {
  if (!billingEnabled()) {
    return NextResponse.json(
      { error: "Billing is not configured on this deployment." },
      { status: 503 }
    );
  }
  const planId = process.env.RAZORPAY_PRO_PLAN_ID;
  if (!planId) {
    return NextResponse.json(
      { error: "RAZORPAY_PRO_PLAN_ID is not set (create the plan in Razorpay first)." },
      { status: 503 }
    );
  }

  const supabase = await createServerSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const sub = await razorpay().subscriptions.create({
      plan_id: planId,
      total_count: 12, // up to 12 monthly cycles; renew/extend as needed
      customer_notify: 1,
      notes: { user_id: user.id, email: user.email ?? "" },
    });

    // Map this Razorpay subscription back to the user for the webhook.
    await supabase.from("subscriptions").upsert(
      {
        user_id: user.id,
        plan: "pro",
        status: sub.status ?? "created",
        razorpay_subscription_id: sub.id,
      },
      { onConflict: "user_id" }
    );

    return NextResponse.json({
      subscriptionId: sub.id,
      // short_url is present on subscription entities but missing from the SDK
      // type, hence the cast.
      shortUrl: (sub as unknown as { short_url?: string }).short_url ?? null,
      status: sub.status,
    });
  } catch (err) {
    console.error("create-subscription failed:", err);
    return NextResponse.json(
      { error: "Could not start the subscription. Please try again." },
      { status: 500 }
    );
  }
}
