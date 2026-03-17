import { NextResponse } from "next/server";
import { getHealthProfile } from "@/lib/notion";

export async function GET() {
  try {
    const profile = await getHealthProfile();
    if (!profile) {
      return NextResponse.json({ error: "Health profile not set up" }, { status: 404 });
    }
    return NextResponse.json(profile);
  } catch (error) {
    console.error("Health profile error:", error);
    return NextResponse.json({ error: "Failed to fetch profile" }, { status: 500 });
  }
}
