// ── Storage-mode probe ─────────────────────────────────────────────────────
//
// Surfaces which backend is active ("supabase" hosted / "notion" self-host) so
// the Profile "Data" section can label where a user's data lives. Auth-gated by
// default (not in middleware's PUBLIC_API_PREFIXES); no user data is returned,
// only the deployment mode, which is derived purely from environment config.

import { NextResponse } from "next/server";
import { activeBackend } from "@/lib/storage";

export function GET() {
  return NextResponse.json({ backend: activeBackend() });
}
