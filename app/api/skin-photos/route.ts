import { NextRequest, NextResponse } from "next/server";
import { getRequestStorage } from "@/lib/storage/request";
import { localDateString, isValidDateString } from "@/lib/date";
import { skinPhotoPostSchema } from "@/lib/schemas/skin-photos";
import { imageMimeTypeSchema } from "@/lib/schemas/nutrition";
import { safeMessage } from "@/lib/error-response";

// storage.uploadSkinPhoto (and deleteSkinPhoto, in [id]/route.ts) throw a
// message containing "not configured" (lib/skin-photos.ts's
// notConfiguredError()) when the self-host backend has no
// NOTION_SKIN_PHOTOS_DB set up — same convention as app/api/weight/route.ts
// and app/api/saved-meals/route.ts. Skin photos degrade honestly instead of
// 503ing: the write still reports 200 with `configured: false` so the rest
// of /skincare keeps working with no photos DB.
function isNotConfiguredError(error: unknown): boolean {
  return error instanceof Error && error.message.includes("not configured");
}

// Notion's file_uploads endpoints (lib/skin-photos.ts's raw-fetch steps 1–2)
// throw a plain Error whose message embeds the HTTP status Notion returned
// (e.g. "Notion file_uploads send failed: 429 Too Many Requests" — see
// sendUploadBytes/createUploadSlot). A 429 specifically means Notion is
// rate-limiting this workspace, which is a transient, retry-worthy condition
// distinct from every other upload failure (auth, malformed request, network
// blip) — those all still fall through to the generic 500 below. Matching on
// the "429" substring (rather than parsing out a real status code) mirrors
// isNotConfiguredError's substring-match convention and needs no change to
// the error shape lib/skin-photos.ts already throws. The response passes the
// 429 through (with Retry-After) rather than remapping to 503 — same
// convention as app/api/nutrition/parse/route.ts's rate-limit handling.
function isRateLimitError(error: unknown): boolean {
  return error instanceof Error && error.message.includes("429");
}

// Decoded byte length of a base64 string, computed from the string's own
// length rather than by actually decoding it (Buffer.from(...).length) —
// this lets the 5MB size guard below reject an oversized payload without
// first allocating a same-sized Buffer for it. Standard base64 math: every
// 4 encoded chars represent 3 decoded bytes, minus 1 byte per trailing '='
// padding char (0, 1, or 2 of them) in the final 4-char group.
function decodedBase64Length(base64: string): number {
  let padding = 0;
  if (base64.endsWith("==")) padding = 2;
  else if (base64.endsWith("=")) padding = 1;
  return (base64.length / 4) * 3 - padding;
}

// 5 MiB, decoded — the spec's cap on stored photo size. Compared against
// decodedBase64Length's DECODED byte count, not the (larger) base64 string
// length itself.
const MAX_DECODED_BYTES = 5 * 1024 * 1024;

// Pre-parse ceiling on the DECLARED request size. The largest legitimate
// body is ~7.0MB: 5MiB decoded = 5,242,880 bytes → ceil(5,242,880 / 3) * 4 =
// 6,990,508 base64 chars, plus a few dozen bytes of JSON envelope
// ({ date, image, mimeType } keys/quotes). 9,000,000 (~8.6MiB) sits
// comfortably above that with ~2MB of headroom, so no legitimate upload can
// ever trip it — only payloads the post-parse guard would reject anyway,
// caught here before they're buffered.
const MAX_DECLARED_BODY_BYTES = 9_000_000;

// GET /api/skin-photos — all photos, newest first, + whether the backend has
// a skin-photos store set up at all.
//
// NO-CACHE deviation (layer 3 of 3 — see lib/skin-photos.ts's module header
// for the full rationale, and the StorageAdapter interface doc for layer 2):
// every photo's `url` is a Notion/Supabase signed link that expires ~1h
// after it's minted, so this route never applies the app's usual 60s
// cache-control convention — `no-store` forces every request (including a
// browser's own HTTP cache) to hit this handler fresh rather than replaying
// a response whose URLs may already be dead.
export async function GET() {
  try {
    const storage = await getRequestStorage();
    const [photos, configured] = await Promise.all([
      storage.getSkinPhotos(),
      storage.isSkinPhotosConfigured(),
    ]);

    return NextResponse.json(
      { photos, configured },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("Skin photos GET error:", error);
    return NextResponse.json(
      { error: safeMessage(error, "Failed to fetch skin photos") },
      { status: 500 }
    );
  }
}

// POST /api/skin-photos { date?, image, mimeType } — upload a new progress
// photo. `date` defaults to today; `image` is base64 (no data-URI prefix,
// matching resizeImage's `base64` field / analyze-image's convention).
export async function POST(request: NextRequest) {
  try {
    // Pre-parse body ceiling: request.json() buffers the ENTIRE body before
    // the decoded-size guard below ever runs, so without this a hostile
    // payload could allocate its full size in memory just to be 413'd (a
    // real self-host OOM path). When the client declares a Content-Length,
    // reject anything over MAX_DECLARED_BODY_BYTES before reading a byte of
    // the body. An absent or garbage header (Number(...) → 0 or NaN) falls
    // through to the post-parse decoded-size guard, which stays
    // authoritative — this ceiling is a cheap first line, not a replacement.
    const declaredBytes = Number(request.headers.get("content-length"));
    if (Number.isFinite(declaredBytes) && declaredBytes > MAX_DECLARED_BODY_BYTES) {
      return NextResponse.json(
        { error: "Photo too large — try again" },
        { status: 413 }
      );
    }

    const json = await request.json().catch(() => null);
    const parsed = skinPhotoPostSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
    }
    const { image, mimeType } = parsed.data;

    if (!imageMimeTypeSchema.safeParse(mimeType).success) {
      return NextResponse.json(
        { error: "Unsupported image type. Allowed: jpeg, png, gif, webp." },
        { status: 400 }
      );
    }

    const today = localDateString();
    const date = parsed.data.date ?? today;
    if (!isValidDateString(date)) {
      return NextResponse.json({ error: "Invalid date" }, { status: 400 });
    }
    // Future-date guard (same lexicographic compare + message as
    // app/api/weight/route.ts and app/api/cycle/route.ts): a future-dated
    // photo would sort as "newest" (getSkinPhotos is Date-descending) and
    // make the UI's days-since-last-photo nudge math go negative.
    if (date > today) {
      return NextResponse.json(
        { error: "Date can't be in the future" },
        { status: 400 }
      );
    }

    // 413 boundary is on the DECODED size, not the base64 string length —
    // see decodedBase64Length above. Checked before touching storage so an
    // oversized payload never reaches the (real, billable) upload orchestration.
    if (decodedBase64Length(image) > MAX_DECODED_BYTES) {
      return NextResponse.json(
        { error: "Photo too large — try again" },
        { status: 413 }
      );
    }

    const storage = await getRequestStorage();

    try {
      const id = await storage.uploadSkinPhoto(date, image, mimeType);
      return NextResponse.json({ id, configured: true });
    } catch (error) {
      if (isNotConfiguredError(error)) {
        return NextResponse.json({ configured: false });
      }
      console.error("Skin photos POST error:", error);
      if (isRateLimitError(error)) {
        return NextResponse.json(
          { error: "Storage is busy — try again in a moment" },
          { status: 429, headers: { "Retry-After": "15" } }
        );
      }
      return NextResponse.json(
        { error: safeMessage(error, "Failed to upload photo") },
        { status: 500 }
      );
    }
  } catch (error) {
    console.error("Skin photos POST error:", error);
    return NextResponse.json(
      { error: safeMessage(error, "Failed to upload photo") },
      { status: 500 }
    );
  }
}
