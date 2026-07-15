import { NextRequest, NextResponse } from "next/server";
import { getRequestStorage } from "@/lib/storage/request";
import { healthProfilePatchSchema } from "@/lib/schemas/health-profile";
import type { HealthProfile } from "@/lib/types";

export async function GET() {
  try {
    const storage = await getRequestStorage();
    const profile = await storage.getHealthProfile();
    if (!profile) {
      return NextResponse.json(
        { error: "Health profile not set up" },
        { status: 404 }
      );
    }
    return NextResponse.json(profile);
  } catch (error) {
    console.error("Health profile error:", error);
    return NextResponse.json({ error: "Failed to fetch profile" }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const json = await request.json().catch(() => null);
    const parsed = healthProfilePatchSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
    }
    const body = parsed.data as Partial<HealthProfile>;
    const storage = await getRequestStorage();
    const profile = await storage.getHealthProfile();

    if (!profile) {
      return NextResponse.json({ error: "Health profile not found" }, { status: 404 });
    }

    // Pass through the validated fields (numeric vitals/targets plus the Plan-6
    // identity/diet fields); the adapter maps these to the backend's storage
    // (Notion property names in self-host mode) and invalidates its cache.
    await storage.updateHealthProfile(profile.id, body);

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Update health profile error:", error);
    return NextResponse.json({ error: "Failed to update profile" }, { status: 500 });
  }
}
