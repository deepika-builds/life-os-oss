// TDD for the app's first blob seam (Track 1b, Task 1): the three-step
// Notion upload orchestration (createUploadSlot -> sendUploadBytes ->
// attachPhotoPage), the failure-window pin (a step-2/3 failure must never
// leave an orphaned page — pages.create is asserted uncalled), the
// files-property read shape, and the optional-store trio (configured/
// unconfigured read-write-check).
//
// lib/skin-photos.ts reads `NOTION_SKIN_PHOTOS_DB` at module load time (same
// convention as lib/weight.ts / lib/saved-meals.ts), so tests that flip
// "configured" vs "unconfigured" reset the module registry and re-import
// fresh per test (mirrors __tests__/lib/push-sender.test.ts's pattern).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const { mockCreate, mockUpdate, mockQuery } = vi.hoisted(() => ({
  mockCreate: vi.fn(),
  mockUpdate: vi.fn(),
  mockQuery: vi.fn(),
}));

// lib/skin-photos.ts talks to Notion two ways: raw `fetch` for the
// file_uploads endpoints (steps 1-2, unsupported by the pinned SDK version)
// and the `@notionhq/client` Client for pages.create/update + databases.query
// (step 3 + reads). Mock only the Client constructor, keep every other
// export real (mirrors __tests__/lib/cycle-symptom-log.test.ts's pattern).
vi.mock("@notionhq/client", async () => {
  const actual = await vi.importActual<typeof import("@notionhq/client")>(
    "@notionhq/client"
  );
  return {
    ...actual,
    Client: vi.fn().mockImplementation(() => ({
      pages: { create: mockCreate, update: mockUpdate },
      databases: { query: mockQuery },
    })),
  };
});

const ENV_KEY = "NOTION_SKIN_PHOTOS_DB";
const savedEnv: { value: string | undefined } = { value: undefined };

function setConfigured(dbId = "db-skin-photos") {
  process.env[ENV_KEY] = dbId;
}

function setUnconfigured() {
  delete process.env[ENV_KEY];
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.resetModules();
  savedEnv.value = process.env[ENV_KEY];
});

afterEach(() => {
  if (savedEnv.value === undefined) delete process.env[ENV_KEY];
  else process.env[ENV_KEY] = savedEnv.value;
  vi.unstubAllGlobals();
});

/** Fake ok fetch Response for a given JSON body. */
function okJson(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

function notOk(status = 500): Response {
  return new Response("nope", { status, statusText: "Server Error" });
}

describe("isSkinPhotosConfigured", () => {
  it("is true when NOTION_SKIN_PHOTOS_DB is set", async () => {
    setConfigured();
    const { isSkinPhotosConfigured } = await import("@/lib/skin-photos");
    expect(isSkinPhotosConfigured()).toBe(true);
  });

  it("is false when NOTION_SKIN_PHOTOS_DB is unset", async () => {
    setUnconfigured();
    const { isSkinPhotosConfigured } = await import("@/lib/skin-photos");
    expect(isSkinPhotosConfigured()).toBe(false);
  });
});

describe("uploadSkinPhoto — unconfigured", () => {
  it("throws a 'not configured' error and never touches fetch or Notion", async () => {
    setUnconfigured();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const { uploadSkinPhoto } = await import("@/lib/skin-photos");

    await expect(uploadSkinPhoto("2026-07-14", "YWJj", "image/jpeg")).rejects.toThrow(
      /not configured/i
    );
    expect(fetchMock).not.toHaveBeenCalled();
    expect(mockCreate).not.toHaveBeenCalled();
  });
});

describe("uploadSkinPhoto — failure-window pin", () => {
  it("step-1 (slot create) failure: throws, step-2 fetch and pages.create never happen", async () => {
    setConfigured();
    const fetchMock = vi.fn().mockResolvedValueOnce(notOk(500));
    vi.stubGlobal("fetch", fetchMock);
    const { uploadSkinPhoto } = await import("@/lib/skin-photos");

    await expect(
      uploadSkinPhoto("2026-07-14", "YWJj", "image/jpeg")
    ).rejects.toThrow(/file_uploads create failed/i);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it("step-2 (send bytes) network failure: throws, pages.create is NEVER called (no orphaned page)", async () => {
    setConfigured();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(okJson({ id: "upload-abc" })) // step 1 ok
      .mockRejectedValueOnce(new Error("network down")); // step 2 fails
    vi.stubGlobal("fetch", fetchMock);
    const { uploadSkinPhoto } = await import("@/lib/skin-photos");

    await expect(
      uploadSkinPhoto("2026-07-14", "YWJj", "image/jpeg")
    ).rejects.toThrow(/network down/);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it("step-2 non-ok response: throws, pages.create is NEVER called", async () => {
    setConfigured();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(okJson({ id: "upload-abc" })) // step 1 ok
      .mockResolvedValueOnce(notOk(400)); // step 2 rejected by Notion
    vi.stubGlobal("fetch", fetchMock);
    const { uploadSkinPhoto } = await import("@/lib/skin-photos");

    await expect(
      uploadSkinPhoto("2026-07-14", "YWJj", "image/jpeg")
    ).rejects.toThrow(/file_uploads send failed/i);

    expect(mockCreate).not.toHaveBeenCalled();
  });

  it("step-2 ok response with a non-'uploaded' status: throws with the status, pages.create is NEVER called", async () => {
    setConfigured();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(okJson({ id: "upload-abc" })) // step 1 ok
      // 200, but the body says the upload isn't actually complete.
      .mockResolvedValueOnce(okJson({ id: "upload-abc", status: "pending" }));
    vi.stubGlobal("fetch", fetchMock);
    const { uploadSkinPhoto } = await import("@/lib/skin-photos");

    await expect(
      uploadSkinPhoto("2026-07-14", "YWJj", "image/jpeg")
    ).rejects.toThrow(/unexpected status "pending"/);

    expect(mockCreate).not.toHaveBeenCalled();
  });

  it("step-2 ok response with status 'uploaded' (or no status/non-JSON body) passes the guard", async () => {
    setConfigured();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(okJson({ id: "upload-abc" })) // step 1 ok
      .mockResolvedValueOnce(okJson({ id: "upload-abc", status: "uploaded" }));
    vi.stubGlobal("fetch", fetchMock);
    mockCreate.mockResolvedValueOnce({ id: "page-9" });
    const { uploadSkinPhoto } = await import("@/lib/skin-photos");

    await expect(uploadSkinPhoto("2026-07-14", "YWJj", "image/jpeg")).resolves.toBe(
      "page-9"
    );
    expect(mockCreate).toHaveBeenCalledTimes(1);
  });

  it("step-3 (attach page) failure: propagates, no retry loop (create called exactly once)", async () => {
    setConfigured();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(okJson({ id: "upload-abc" })) // step 1 ok
      .mockResolvedValueOnce(okJson({})); // step 2 ok
    vi.stubGlobal("fetch", fetchMock);
    mockCreate.mockRejectedValueOnce(new Error("pages.create exploded"));
    const { uploadSkinPhoto } = await import("@/lib/skin-photos");

    await expect(
      uploadSkinPhoto("2026-07-14", "YWJj", "image/jpeg")
    ).rejects.toThrow(/pages\.create exploded/);

    expect(mockCreate).toHaveBeenCalledTimes(1);
  });
});

describe("uploadSkinPhoto — happy path", () => {
  it("sends the multipart body with filename + bytes, then creates the page referencing the upload id", async () => {
    setConfigured();
    const base64 = Buffer.from("hello skin photo bytes").toString("base64");
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(okJson({ id: "upload-xyz" })) // step 1
      .mockResolvedValueOnce(okJson({})); // step 2
    vi.stubGlobal("fetch", fetchMock);
    mockCreate.mockResolvedValueOnce({ id: "page-123" });

    const { uploadSkinPhoto } = await import("@/lib/skin-photos");
    const pageId = await uploadSkinPhoto("2026-07-14", base64, "image/jpeg");

    expect(pageId).toBe("page-123");

    // Step 1: empty-body POST to /file_uploads.
    const [slotUrl, slotInit] = fetchMock.mock.calls[0];
    expect(String(slotUrl)).toBe("https://api.notion.com/v1/file_uploads");
    expect(slotInit.method).toBe("POST");
    expect(JSON.parse(slotInit.body)).toEqual({});

    // Step 2: multipart body to /file_uploads/{id}/send carries the filename
    // and the exact decoded bytes.
    const [sendUrl, sendInit] = fetchMock.mock.calls[1];
    expect(String(sendUrl)).toBe(
      "https://api.notion.com/v1/file_uploads/upload-xyz/send"
    );
    expect(sendInit.method).toBe("POST");
    const form = sendInit.body as FormData;
    const filePart = form.get("file") as File;
    expect(filePart.name).toBe("skin-2026-07-14.jpg");
    const sentBytes = Buffer.from(await filePart.arrayBuffer());
    expect(sentBytes.toString()).toBe("hello skin photo bytes");
    // No manual Content-Type header — fetch derives the multipart boundary
    // from the FormData body itself.
    expect(sendInit.headers).not.toHaveProperty("Content-Type");

    // Step 3: page payload references the upload id, not raw bytes.
    expect(mockCreate).toHaveBeenCalledTimes(1);
    const createArgs = mockCreate.mock.calls[0][0];
    expect(createArgs.parent).toEqual({ database_id: "db-skin-photos" });
    expect(createArgs.properties.Date).toEqual({ date: { start: "2026-07-14" } });
    expect(createArgs.properties.Photo).toEqual({
      files: [
        {
          name: "skin-2026-07-14.jpg",
          type: "file_upload",
          file_upload: { id: "upload-xyz" },
        },
      ],
    });
  });
});

describe("buildSkinPhotoProperties", () => {
  it("writes Name (title=date), Date, and a file_upload-referencing Photo", async () => {
    const { buildSkinPhotoProperties } = await import("@/lib/skin-photos");
    const props = buildSkinPhotoProperties("2026-07-14", "upload-1", "skin-2026-07-14.jpg");
    expect(props).toEqual({
      Name: { title: [{ text: { content: "2026-07-14" } }] },
      Date: { date: { start: "2026-07-14" } },
      Photo: {
        files: [
          {
            name: "skin-2026-07-14.jpg",
            type: "file_upload",
            file_upload: { id: "upload-1" },
          },
        ],
      },
    });
  });
});

describe("parseSkinPhoto", () => {
  function makePage(properties: Record<string, unknown>) {
    return { id: "page-1", properties };
  }

  it("maps id/date/url from a Notion-hosted 'file' shape", async () => {
    const { parseSkinPhoto } = await import("@/lib/skin-photos");
    const photo = parseSkinPhoto(
      makePage({
        Date: { type: "date", date: { start: "2026-07-14" } },
        Photo: {
          type: "files",
          files: [
            {
              type: "file",
              file: {
                url: "https://notion-hosted.example.com/skin.jpg?sig=abc",
                expiry_time: "2026-07-14T13:00:00.000Z",
              },
            },
          ],
        },
      })
    );
    expect(photo).toEqual({
      id: "page-1",
      date: "2026-07-14",
      url: "https://notion-hosted.example.com/skin.jpg?sig=abc",
    });
  });

  it("falls back to an 'external' file shape defensively", async () => {
    const { parseSkinPhoto } = await import("@/lib/skin-photos");
    const photo = parseSkinPhoto(
      makePage({
        Date: { type: "date", date: { start: "2026-07-14" } },
        Photo: {
          type: "files",
          files: [{ type: "external", external: { url: "https://example.com/skin.jpg" } }],
        },
      })
    );
    expect(photo.url).toBe("https://example.com/skin.jpg");
  });

  it("defaults url to '' when Photo has no files", async () => {
    const { parseSkinPhoto } = await import("@/lib/skin-photos");
    const photo = parseSkinPhoto(
      makePage({
        Date: { type: "date", date: { start: "2026-07-14" } },
        Photo: { type: "files", files: [] },
      })
    );
    expect(photo.url).toBe("");
  });

  it("defaults date to '' when Date is absent", async () => {
    const { parseSkinPhoto } = await import("@/lib/skin-photos");
    const photo = parseSkinPhoto(makePage({}));
    expect(photo.date).toBe("");
    expect(photo.url).toBe("");
  });
});

describe("getSkinPhotos", () => {
  it("returns [] without a network call when unconfigured", async () => {
    setUnconfigured();
    const { getSkinPhotos } = await import("@/lib/skin-photos");
    const photos = await getSkinPhotos();
    expect(photos).toEqual([]);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it("queries newest-first and maps id/date/url", async () => {
    setConfigured();
    mockQuery.mockResolvedValueOnce({
      results: [
        {
          id: "page-2",
          properties: {
            Date: { type: "date", date: { start: "2026-07-13" } },
            Photo: {
              type: "files",
              files: [{ type: "file", file: { url: "https://x.example.com/2.jpg" } }],
            },
          },
        },
        {
          id: "page-1",
          properties: {
            Date: { type: "date", date: { start: "2026-07-10" } },
            Photo: {
              type: "files",
              files: [{ type: "file", file: { url: "https://x.example.com/1.jpg" } }],
            },
          },
        },
      ],
    });

    const { getSkinPhotos } = await import("@/lib/skin-photos");
    const photos = await getSkinPhotos();

    expect(mockQuery).toHaveBeenCalledWith(
      expect.objectContaining({
        database_id: "db-skin-photos",
        sorts: [
          { property: "Date", direction: "descending" },
          // Secondary created_time sort pins stable same-date ordering.
          { timestamp: "created_time", direction: "descending" },
        ],
      })
    );
    expect(photos).toEqual([
      { id: "page-2", date: "2026-07-13", url: "https://x.example.com/2.jpg" },
      { id: "page-1", date: "2026-07-10", url: "https://x.example.com/1.jpg" },
    ]);
  });

  it("passes limit through as page_size", async () => {
    setConfigured();
    mockQuery.mockResolvedValueOnce({ results: [] });
    const { getSkinPhotos } = await import("@/lib/skin-photos");
    await getSkinPhotos(5);
    expect(mockQuery).toHaveBeenCalledWith(expect.objectContaining({ page_size: 5 }));
  });
});

describe("deleteSkinPhoto", () => {
  it("throws 'not configured' when unset", async () => {
    setUnconfigured();
    const { deleteSkinPhoto } = await import("@/lib/skin-photos");
    await expect(deleteSkinPhoto("page-1")).rejects.toThrow(/not configured/i);
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it("archives the page when configured", async () => {
    setConfigured();
    mockUpdate.mockResolvedValueOnce({});
    const { deleteSkinPhoto } = await import("@/lib/skin-photos");
    await deleteSkinPhoto("page-1");
    expect(mockUpdate).toHaveBeenCalledWith({ page_id: "page-1", archived: true });
  });
});
