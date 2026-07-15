// ── Skin progress photos ──────────────────────────────────────────────────
// Optional feature, same shape as Weight Log / Saved Meals (lib/weight.ts,
// lib/saved-meals.ts): a self-hoster who hasn't added a "Skin Photos" Notion
// DB + set NOTION_SKIN_PHOTOS_DB simply doesn't get progress photos — reads
// return `[]` and writes throw a clear, catchable "not configured" error
// rather than crashing (see notConfiguredError below; the route maps this to
// `{ configured: false }`). "Name" is a generic title property set to the
// date string, same convention as Weight Log's "Name".
//
// This is the app's FIRST blob seam. Every prior Notion write is a plain
// JSON properties payload; a photo is binary, and Notion has no single
// "upload a file to a page" call — it's a three-step dance:
//
//   1. createUploadSlot()  — POST /v1/file_uploads with an empty body mints
//      a single_part upload slot (an id + a short-lived upload_url). Slots
//      that are never sent to self-expire (~1h), so an interrupted flow
//      never leaves a live Notion resource dangling.
//   2. sendUploadBytes()   — POST /v1/file_uploads/{id}/send, multipart/
//      form-data carrying the actual bytes. This is the step that can fail
//      on a flaky network; if it does, nothing beyond the (self-expiring)
//      slot was ever created.
//   3. attachPhotoPage()   — notion.pages.create with a Photo files
//      property that references the upload by id. This step is LAST
//      deliberately: the Notion page (the thing the app's reads iterate
//      over) only ever gets created once the bytes are safely attached to a
//      completed upload. A step-2 or step-3 failure therefore never leaves
//      an orphaned page pointing at missing/incomplete bytes — there's
//      simply no page yet, and the abandoned upload slot expires on its
//      own. uploadSkinPhoto does not retry any step; a caller that wants a
//      retry re-invokes the whole three-step flow (a fresh slot each time).
//
// The @notionhq/client SDK (v2.3.0, pinned in package.json) has no typed
// method for the file_uploads endpoints, so steps 1–2 call Notion's REST API
// directly via the global `fetch` (Node 18+) using the same base URL,
// Notion-Version, and bearer-auth convention the SDK itself uses
// internally. Step 3 goes through the normal `notion.pages.create` SDK call,
// same as every other module in lib/.
//
// Multipart encoding (step 2) uses the global `FormData` + `Blob` (both
// available in Node 18+, no dependency needed) — this is the first place in
// the codebase that sends multipart/form-data, so keep it this simple and
// dependency-free rather than reaching for a form-data package.
import { Client } from "@notionhq/client";
import type { SkinPhoto } from "./types";

const notion = new Client({ auth: process.env.NOTION_TOKEN });

const NOTION_VERSION = "2022-06-28";
const NOTION_API_BASE = "https://api.notion.com/v1";

// Intentionally NOT `!`-asserted: skin photos are optional. Every function
// below reads this directly and degrades gracefully when it's unset.
const DB_ID = process.env.NOTION_SKIN_PHOTOS_DB;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Props = Record<string, any>;

/**
 * Whether the self-host Notion backend has a Skin Photos DB configured. Pure
 * env check (no network call) — used by the route's GET to report the
 * `configured` flag without needing to distinguish "no photos" from "not set
 * up" from an empty read.
 */
export function isSkinPhotosConfigured(): boolean {
  return !!DB_ID;
}

function notConfiguredError(): Error {
  return new Error(
    "Skin photos are not configured: set NOTION_SKIN_PHOTOS_DB " +
      "(and create the matching Notion database) to enable progress photos."
  );
}

function authHeaders(extra?: Record<string, string>): Record<string, string> {
  return {
    Authorization: `Bearer ${process.env.NOTION_TOKEN}`,
    "Notion-Version": NOTION_VERSION,
    ...extra,
  };
}

// ── Step 1: mint an upload slot ─────────────────────────────────────────────
// POST with an empty JSON body creates a `single_part` upload (the default
// mode — fine for the sub-5MB photos this feature accepts; Notion's
// multi-part mode is for much larger files and isn't needed here). Returns
// just the id; sendUploadBytes derives the send URL from it.
export async function createUploadSlot(): Promise<{ id: string }> {
  const res = await fetch(`${NOTION_API_BASE}/file_uploads`, {
    method: "POST",
    headers: authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({}),
  });
  if (!res.ok) {
    throw new Error(`Notion file_uploads create failed: ${res.status} ${res.statusText}`);
  }
  const data = (await res.json()) as { id: string };
  return { id: data.id };
}

// ── Step 2: send the bytes ──────────────────────────────────────────────────
// multipart/form-data with a single "file" part. Deliberately does NOT set a
// Content-Type header — `fetch` derives the correct
// `multipart/form-data; boundary=...` value from the FormData body itself;
// setting it manually would drop the boundary and break parsing on Notion's
// side.
export async function sendUploadBytes(
  uploadId: string,
  bytes: Buffer,
  filename: string,
  mimeType: string
): Promise<void> {
  const form = new FormData();
  // `Buffer` types as `Uint8Array<ArrayBufferLike>`, which TS's DOM lib
  // rejects as a BlobPart (it wants a concrete ArrayBuffer, not the wider
  // ArrayBufferLike that also covers SharedArrayBuffer) — copy into a plain
  // Uint8Array to satisfy the type; the bytes themselves are unchanged.
  form.append("file", new Blob([new Uint8Array(bytes)], { type: mimeType }), filename);

  const res = await fetch(`${NOTION_API_BASE}/file_uploads/${uploadId}/send`, {
    method: "POST",
    headers: authHeaders(),
    body: form,
  });
  if (!res.ok) {
    throw new Error(`Notion file_uploads send failed: ${res.status} ${res.statusText}`);
  }

  // Guard the response's file_upload status when present: a 200 whose body
  // says anything other than "uploaded" (e.g. "pending", "expired") means the
  // bytes are NOT attachable, and letting step 3 run would create a page
  // referencing an incomplete upload — exactly the orphan shape the ordering
  // exists to prevent. A body with no status field (or a non-JSON body) is
  // tolerated: the 200 itself is then the only signal Notion gives us.
  const sent = (await res.json().catch(() => null)) as { status?: string } | null;
  if (sent?.status && sent.status !== "uploaded") {
    throw new Error(
      `Notion file_uploads send returned unexpected status "${sent.status}" (expected "uploaded")`
    );
  }
}

/**
 * Builds the Notion properties payload for a skin-photo page create. Pure —
 * exported for unit testing. References the completed upload by id (the
 * write-only `file_upload` shape); reads get back a different shape entirely
 * (see getFileUrl below).
 */
export function buildSkinPhotoProperties(
  date: string,
  uploadId: string,
  filename: string
): Record<string, unknown> {
  return {
    Name: { title: [{ text: { content: date } }] },
    Date: { date: { start: date } },
    Photo: {
      files: [{ name: filename, type: "file_upload", file_upload: { id: uploadId } }],
    },
  };
}

// ── Step 3: attach the upload to a new page ─────────────────────────────────
// Deliberately the LAST step of the three — see the module header's
// failure-window analysis for why.
export async function attachPhotoPage(
  uploadId: string,
  date: string,
  filename: string
): Promise<string> {
  if (!DB_ID) throw notConfiguredError();

  const properties = buildSkinPhotoProperties(date, uploadId, filename);
  const page = await notion.pages.create({
    parent: { database_id: DB_ID },
    properties: properties as Record<string, never>,
  });
  return page.id;
}

/**
 * Uploads a base64-encoded photo and attaches it to a new Skin Photos page.
 * Orchestrates the three steps above in order and does not retry any of
 * them — a caller that wants a retry re-invokes this whole function (which
 * mints a fresh upload slot each time). Returns the new page's id.
 *
 * Filename is always `skin-<date>.jpg` regardless of the actual mime type:
 * the only client (Task 3's capture flow) always resizes through
 * `resizeImage`, which re-encodes to JPEG before this is ever called, so the
 * extension is never a lie in practice.
 */
export async function uploadSkinPhoto(
  date: string,
  base64: string,
  mimeType: string
): Promise<string> {
  if (!DB_ID) throw notConfiguredError();

  const filename = `skin-${date}.jpg`;
  const bytes = Buffer.from(base64, "base64");

  const slot = await createUploadSlot();
  await sendUploadBytes(slot.id, bytes, filename, mimeType);
  return attachPhotoPage(slot.id, date, filename);
}

function getDate(props: Props, name: string): string | null {
  const p = props[name];
  if (p?.type === "date" && p.date) return p.date.start;
  return null;
}

// Notion's file object, as returned when READING a files property, has a
// different shape than what we WRITE in buildSkinPhotoProperties: an
// uploaded-and-attached file comes back as
// `{ type: "file", file: { url, expiry_time } }` — never `file_upload`
// (that shape is write-only, for referencing an upload slot at page-create
// time). `file.url` is a signed URL that expires ~1h after Notion returns
// it (see `expiry_time`, unused here — the module-level NO-CACHE deviation
// below means every read is already fresh enough that we don't need to
// reason about the exact expiry). `external` is handled defensively for
// robustness even though attachPhotoPage never writes that shape itself.
function getFileUrl(props: Props, name: string): string {
  const p = props[name];
  if (p?.type !== "files" || !Array.isArray(p.files) || p.files.length === 0) {
    return "";
  }
  const file = p.files[0];
  if (file?.type === "file" && file.file?.url) return file.file.url;
  if (file?.type === "external" && file.external?.url) return file.external.url;
  return "";
}

/**
 * Parses a Notion page from the Skin Photos DB into the domain type. Pure —
 * exported for unit testing.
 */
export function parseSkinPhoto(page: { id: string; properties: Props }): SkinPhoto {
  const p = page.properties;
  return {
    id: page.id,
    date: getDate(p, "Date") ?? "",
    url: getFileUrl(p, "Photo"),
  };
}

/**
 * All skin photos, newest first, capped at `limit` (default 60 — pagination
 * past that is an explicit YAGNI cut per the design spec, so this issues a
 * single query rather than looping cursors the way getWeightEntries/
 * getSavedMeals do).
 *
 * DEVIATION from the lib/ 60s-cache convention (see lib/weight.ts,
 * lib/saved-meals.ts): this NEVER caches. Every returned `url` is a signed
 * Notion link that expires ~1h after Notion mints it; caching the list (even
 * for 60s) risks nothing on its own, but *treating the cached response as
 * reusable across requests* is the actual hazard this avoids by never
 * existing in the first place — always hit Notion fresh so callers get a
 * URL as new as possible relative to whenever the browser loads it.
 */
export async function getSkinPhotos(limit = 60): Promise<SkinPhoto[]> {
  if (!DB_ID) return [];

  const response = await notion.databases.query({
    database_id: DB_ID,
    sorts: [
      { property: "Date", direction: "descending" },
      // Secondary sort so two photos on the same date order stably
      // (newest-created first) instead of whatever Notion happens to return.
      { timestamp: "created_time", direction: "descending" },
    ],
    page_size: limit,
  });

  const photos: SkinPhoto[] = [];
  for (const page of response.results) {
    if (!("properties" in page)) continue;
    photos.push(parseSkinPhoto(page as { id: string; properties: Props }));
  }
  return photos;
}

/**
 * Archives (soft-deletes) a skin photo's page by id. Notion exposes no
 * separate file-delete API, so this is the whole delete: archiving trashes
 * the page, the attached file stops being served immediately, and the
 * underlying bytes are reclaimed when Notion's trash auto-purges (~30 days).
 * Contrast the Supabase adapter, which must explicitly remove the Storage
 * object AND the row (see lib/storage/supabase-adapter.ts).
 */
export async function deleteSkinPhoto(id: string): Promise<void> {
  if (!DB_ID) throw notConfiguredError();
  await notion.pages.update({ page_id: id, archived: true });
}
