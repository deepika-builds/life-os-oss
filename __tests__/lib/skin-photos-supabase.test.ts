// Supabase twin of __tests__/lib/skin-photos.test.ts (Track 1b quality
// review, I1): pins the hosted adapter's skin-photo behavior against a
// mocked SupabaseClient —
//   - upload happy path: blob upload strictly BEFORE row insert, path shape,
//     insert payload, returned id
//   - insert-failure orphan cleanup (I2): storage.remove([path]) fires
//     best-effort and the ORIGINAL insert error propagates, even when the
//     cleanup remove itself rejects
//   - getSkinPhotos: per-row signed-URL minting maps rows → {id,date,url},
//     date-then-created_at descending order, and the JUDGED skip-the-row
//     behavior when createSignedUrl returns { data: null }
//   - deleteSkinPhoto: storage.remove strictly BEFORE the row delete, and a
//     remove failure aborts before the row delete
import { describe, it, expect, vi } from "vitest";
import { createSupabaseAdapter } from "@/lib/storage/supabase-adapter";

type SupaResult<T> = { data: T | null; error: { message: string } | null };

interface SkinRow {
  id: string;
  date: string;
  storage_path: string;
}

interface MockConfig {
  uploadResult?: SupaResult<unknown>;
  /** Result of insert().select().single(); a function may throw to model a rejection. */
  insertResult?: SupaResult<{ id: string }> | (() => SupaResult<{ id: string }>);
  listResult?: SupaResult<SkinRow[]>;
  /**
   * Per-path signed-URL overrides. `null` models Supabase's
   * `{ data: null, error }` mint failure; unlisted paths mint
   * `https://signed.example/<path>`.
   */
  signedUrls?: Record<string, { signedUrl: string } | null>;
  rowResult?: SupaResult<{ storage_path: string }>;
  deleteResult?: SupaResult<unknown>;
  removeResult?: SupaResult<unknown>;
  removeRejects?: boolean;
}

function makeClient(cfg: MockConfig = {}) {
  // Ordered log of side-effectful calls — the ordering pins below assert on
  // this rather than on vi.fn invocation-order internals.
  const calls: string[] = [];
  const insertedRows: Array<Record<string, unknown>> = [];
  const orderCalls: Array<[string, { ascending: boolean }]> = [];
  const limits: number[] = [];

  // Impl callbacks only name the parameters they use; the vi.fn generics
  // keep mock.calls fully tuple-typed for the assertions below.
  const upload = vi.fn<
    (
      path: string,
      bytes: Uint8Array,
      opts: { contentType: string }
    ) => Promise<SupaResult<unknown>>
  >(async (path) => {
    calls.push("storage.upload");
    return cfg.uploadResult ?? { data: { path }, error: null };
  });
  const remove = vi.fn<(paths: string[]) => Promise<SupaResult<unknown>>>(async () => {
    calls.push("storage.remove");
    if (cfg.removeRejects) throw new Error("cleanup remove exploded");
    return cfg.removeResult ?? { data: [], error: null };
  });
  const createSignedUrl = vi.fn<
    (path: string, ttl: number) => Promise<SupaResult<{ signedUrl: string }>>
  >(async (path) => {
    calls.push("storage.createSignedUrl");
    const entry = cfg.signedUrls?.[path];
    if (entry === null) return { data: null, error: { message: "Object not found" } };
    return { data: entry ?? { signedUrl: `https://signed.example/${path}` }, error: null };
  });

  const storageFrom = vi.fn(() => ({ upload, createSignedUrl, remove }));

  const from = vi.fn(() => ({
    insert: (row: Record<string, unknown>) => ({
      select: () => ({
        single: async (): Promise<SupaResult<{ id: string }>> => {
          calls.push("table.insert");
          insertedRows.push(row);
          if (typeof cfg.insertResult === "function") return cfg.insertResult();
          return cfg.insertResult ?? { data: { id: String(row.id) }, error: null };
        },
      }),
    }),
    select: (cols: string) => {
      if (cols === "storage_path") {
        return {
          eq: () => ({
            single: async (): Promise<SupaResult<{ storage_path: string }>> =>
              cfg.rowResult ?? { data: null, error: { message: "row missing" } },
          }),
        };
      }
      const builder = {
        order(col: string, o: { ascending: boolean }) {
          orderCalls.push([col, o]);
          return builder;
        },
        limit: async (n: number): Promise<SupaResult<SkinRow[]>> => {
          limits.push(n);
          return cfg.listResult ?? { data: [], error: null };
        },
      };
      return builder;
    },
    delete: () => ({
      eq: async (): Promise<SupaResult<unknown>> => {
        calls.push("table.delete");
        return cfg.deleteResult ?? { data: null, error: null };
      },
    }),
  }));

  const client = {
    auth: {
      getUser: async () => ({ data: { user: { id: "user-1" } }, error: null }),
    },
    from,
    storage: { from: storageFrom },
  };

  return {
    adapter: createSupabaseAdapter(
      client as unknown as Parameters<typeof createSupabaseAdapter>[0]
    ),
    calls,
    insertedRows,
    orderCalls,
    limits,
    upload,
    remove,
    createSignedUrl,
    storageFrom,
    from,
  };
}

describe("supabase uploadSkinPhoto", () => {
  it("uploads the blob FIRST, inserts the row only after upload resolves, and returns the inserted id", async () => {
    const m = makeClient();
    const base64 = Buffer.from("skin bytes").toString("base64");

    const id = await m.adapter.uploadSkinPhoto("2026-07-14", base64, "image/jpeg");

    // Strict ordering: the row (the thing reads iterate) is written LAST.
    expect(m.calls).toEqual(["storage.upload", "table.insert"]);

    // Blob path is `${uid}/${uuid}.jpg` in the skin-photos bucket, with the
    // caller's contentType.
    expect(m.storageFrom).toHaveBeenCalledWith("skin-photos");
    const [path, bytes, opts] = m.upload.mock.calls[0];
    expect(path).toMatch(
      /^user-1\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$/
    );
    expect(Buffer.from(bytes).toString()).toBe("skin bytes");
    expect(opts).toEqual({ contentType: "image/jpeg" });

    // Row payload points at exactly the uploaded path.
    expect(m.insertedRows).toHaveLength(1);
    const row = m.insertedRows[0];
    expect(row.user_id).toBe("user-1");
    expect(row.date).toBe("2026-07-14");
    expect(row.storage_path).toBe(path);
    expect(id).toBe(String(row.id));
  });

  it("blob upload failure: propagates, row insert and cleanup remove never happen", async () => {
    const m = makeClient({
      uploadResult: { data: null, error: { message: "bucket unavailable" } },
    });

    await expect(
      m.adapter.uploadSkinPhoto("2026-07-14", "YWJj", "image/jpeg")
    ).rejects.toThrow(/bucket unavailable/);

    expect(m.calls).toEqual(["storage.upload"]);
    expect(m.remove).not.toHaveBeenCalled();
  });

  it("row-insert failure: best-effort remove of the just-uploaded blob, then the ORIGINAL insert error propagates", async () => {
    const m = makeClient({
      insertResult: { data: null, error: { message: "insert denied by RLS" } },
    });

    await expect(
      m.adapter.uploadSkinPhoto("2026-07-14", "YWJj", "image/jpeg")
    ).rejects.toThrow(/insert denied by RLS/);

    expect(m.calls).toEqual(["storage.upload", "table.insert", "storage.remove"]);
    // Cleanup targets exactly the path that was uploaded.
    const uploadedPath = m.upload.mock.calls[0][0];
    expect(m.remove).toHaveBeenCalledWith([uploadedPath]);
  });

  it("row-insert failure + cleanup remove ALSO fails: the insert error still propagates (cleanup error swallowed)", async () => {
    const m = makeClient({
      insertResult: () => {
        throw new Error("connection reset during insert");
      },
      removeRejects: true,
    });

    await expect(
      m.adapter.uploadSkinPhoto("2026-07-14", "YWJj", "image/jpeg")
    ).rejects.toThrow(/connection reset during insert/);

    expect(m.remove).toHaveBeenCalledTimes(1);
  });
});

describe("supabase getSkinPhotos", () => {
  const rows: SkinRow[] = [
    { id: "r2", date: "2026-07-13", storage_path: "user-1/r2.jpg" },
    { id: "r1", date: "2026-07-10", storage_path: "user-1/r1.jpg" },
  ];

  it("orders by date desc then created_at desc, applies the limit, and mints one signed URL per row", async () => {
    const m = makeClient({ listResult: { data: rows, error: null } });

    const photos = await m.adapter.getSkinPhotos();

    expect(m.orderCalls).toEqual([
      ["date", { ascending: false }],
      ["created_at", { ascending: false }],
    ]);
    expect(m.limits).toEqual([60]);

    // One mint per row, 1h TTL, in the private bucket.
    expect(m.createSignedUrl).toHaveBeenCalledTimes(2);
    expect(m.createSignedUrl).toHaveBeenCalledWith("user-1/r2.jpg", 3600);
    expect(m.createSignedUrl).toHaveBeenCalledWith("user-1/r1.jpg", 3600);

    expect(photos).toEqual([
      { id: "r2", date: "2026-07-13", url: "https://signed.example/user-1/r2.jpg" },
      { id: "r1", date: "2026-07-10", url: "https://signed.example/user-1/r1.jpg" },
    ]);
  });

  it("JUDGED: a row whose signed-URL mint returns { data: null } is SKIPPED, not returned empty and not fatal, but warns so a systemic failure isn't silent", async () => {
    const three: SkinRow[] = [
      { id: "r3", date: "2026-07-14", storage_path: "user-1/r3.jpg" },
      { id: "r2", date: "2026-07-13", storage_path: "user-1/r2.jpg" },
      { id: "r1", date: "2026-07-10", storage_path: "user-1/r1.jpg" },
    ];
    const m = makeClient({
      listResult: { data: three, error: null },
      signedUrls: { "user-1/r2.jpg": null }, // middle row can't be minted
    });
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    const photos = await m.adapter.getSkinPhotos();

    expect(photos.map((p) => p.id)).toEqual(["r3", "r1"]);
    // Every surviving photo has a servable URL — no url:"" tiles.
    expect(photos.every((p) => p.url.startsWith("https://"))).toBe(true);
    // The skip degrades the HTTP response gracefully, but must not vanish
    // silently from server logs — that's the whole point of the rider.
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy.mock.calls[0][0]).toContain("user-1/r2.jpg");
    warnSpy.mockRestore();
  });

  it("propagates a list-query error instead of returning a partial read", async () => {
    const m = makeClient({
      listResult: { data: null, error: { message: "permission denied" } },
    });
    await expect(m.adapter.getSkinPhotos()).rejects.toThrow(/permission denied/);
    expect(m.createSignedUrl).not.toHaveBeenCalled();
  });
});

describe("supabase deleteSkinPhoto", () => {
  it("removes the Storage object FIRST, then deletes the row", async () => {
    const m = makeClient({
      rowResult: { data: { storage_path: "user-1/r9.jpg" }, error: null },
    });

    await m.adapter.deleteSkinPhoto("r9");

    expect(m.calls).toEqual(["storage.remove", "table.delete"]);
    expect(m.remove).toHaveBeenCalledWith(["user-1/r9.jpg"]);
  });

  it("aborts before the row delete when the Storage remove fails", async () => {
    const m = makeClient({
      rowResult: { data: { storage_path: "user-1/r9.jpg" }, error: null },
      removeResult: { data: null, error: { message: "storage down" } },
    });

    await expect(m.adapter.deleteSkinPhoto("r9")).rejects.toThrow(/storage down/);
    expect(m.calls).toEqual(["storage.remove"]);
  });

  it("propagates a missing-row error without touching Storage", async () => {
    const m = makeClient(); // default rowResult is an error
    await expect(m.adapter.deleteSkinPhoto("ghost")).rejects.toThrow(/row missing/);
    expect(m.remove).not.toHaveBeenCalled();
  });
});

describe("supabase isSkinPhotosConfigured", () => {
  it("is always true — hosted mode ships the table + bucket via migration 0008", async () => {
    const m = makeClient();
    await expect(m.adapter.isSkinPhotosConfigured()).resolves.toBe(true);
  });
});
