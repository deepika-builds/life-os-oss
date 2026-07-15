import { NextRequest, NextResponse } from "next/server";
import { getRequestStorage } from "@/lib/storage/request";
import { safeMessage } from "@/lib/error-response";

// Same "not configured" substring convention as app/api/skin-photos/route.ts
// (POST), app/api/saved-meals/[id]/route.ts, and app/api/weight/route.ts —
// a self-host backend with no NOTION_SKIN_PHOTOS_DB throws this from
// storage.deleteSkinPhoto rather than 500ing. The UI's delete affordance
// shouldn't error on a store that was never set up (nothing to delete
// from), so this mirrors the other optional stores' honest 200
// `{ configured: false }` rather than a 503 or 404.
function isNotConfiguredError(error: unknown): boolean {
  return error instanceof Error && error.message.includes("not configured");
}

// DELETE /api/skin-photos/<id> — Notion archives the page (the blob follows
// it); Supabase removes both the Storage object and the row.
export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    // trim(): a whitespace-only path segment ("/api/skin-photos/%20%20") is
    // still a truthy string and would otherwise reach the store as garbage.
    if (!id?.trim()) {
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }

    const storage = await getRequestStorage();

    try {
      await storage.deleteSkinPhoto(id);
      return NextResponse.json({ configured: true });
    } catch (error) {
      if (isNotConfiguredError(error)) {
        return NextResponse.json({ configured: false });
      }
      console.error("Skin photos DELETE error:", error);
      return NextResponse.json(
        { error: safeMessage(error, "Failed to delete photo") },
        { status: 500 }
      );
    }
  } catch (error) {
    console.error("Skin photos DELETE error:", error);
    return NextResponse.json(
      { error: safeMessage(error, "Failed to delete photo") },
      { status: 500 }
    );
  }
}
