import { NextResponse } from "next/server";
import { createServerSupabase } from "@/lib/supabase/server";
import { getEntitlement, getUsage } from "@/lib/billing/entitlement";
import { billingEnabled } from "@/lib/billing/razorpay";

// GET /api/billing/status — the signed-in user's plan, quota, and usage.
export async function GET() {
  if (!billingEnabled()) {
    return NextResponse.json({ billingEnabled: false, plan: "unmetered" });
  }
  const supabase = await createServerSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const [ent, usage] = await Promise.all([
    getEntitlement(supabase),
    getUsage(supabase),
  ]);

  return NextResponse.json({
    billingEnabled: true,
    plan: ent.plan.id,
    status: ent.status,
    currentPeriodEnd: ent.currentPeriodEnd,
    quota: ent.plan.quota,
    usage,
  });
}
