import { NextRequest, NextResponse } from "next/server";
import { getRequestStorage } from "@/lib/storage/request";
import { safeMessage } from "@/lib/error-response";

// Same "not configured" substring convention as app/api/saved-meals/route.ts
// (POST) and app/api/weight/route.ts — a self-host backend with no
// NOTION_SAVED_MEALS_DB throws this from storage.deleteSavedMeal rather than
// 500ing. The UI's delete/undo affordance shouldn't error on a store that
// was never set up (nothing to delete from), so this mirrors POST's honest
// 200 `{ configured: false }` rather than a 503 or 404.
function isNotConfiguredError(error: unknown): boolean {
  return error instanceof Error && error.message.includes("not configured");
}

// DELETE /api/saved-meals/<id> — archive (soft-delete) a saved combo.
export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    // trim(): a whitespace-only path segment ("/api/saved-meals/%20%20") is
    // still a truthy string and would otherwise reach the store as garbage.
    if (!id?.trim()) {
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }

    const storage = await getRequestStorage();

    let configured = true;
    try {
      await storage.deleteSavedMeal(id);
    } catch (error) {
      if (!isNotConfiguredError(error)) {
        console.error("Saved meals DELETE error:", error);
        return NextResponse.json(
          { error: safeMessage(error, "Failed to delete combo") },
          { status: 500 }
        );
      }
      configured = false;
    }

    return NextResponse.json({ configured });
  } catch (error) {
    console.error("Saved meals DELETE error:", error);
    return NextResponse.json(
      { error: safeMessage(error, "Failed to delete combo") },
      { status: 500 }
    );
  }
}
