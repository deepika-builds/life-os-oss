import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import type { WellnessEntry } from "@/lib/wellness";
import { localDateString } from "@/lib/date";

const APP = "https://app.example.com";

// ── Storage mock (weight.test.ts pattern: mutable store + mocked resolver) ──
const store = {
  entry: null as WellnessEntry | null,
  entries: [] as WellnessEntry[],
  limitCalls: [] as number[],
};

vi.mock("@/lib/storage/request", () => ({
  getRequestStorage: vi.fn(async () => ({
    getWellnessEntry: vi.fn(async () => store.entry),
    // Honors `limit` like the real adapters do — slice to the limit arg (the
    // cycle-history lesson: a mock that ignores limit masks bugs the real
    // adapters would otherwise surface).
    getRecentWellnessEntries: vi.fn(async (limit = 30) => {
      store.limitCalls.push(limit);
      return store.entries.slice(0, limit);
    }),
  })),
}));

import { GET } from "@/app/api/wellness/route";

function get(query: string) {
  return GET(new NextRequest(`${APP}/api/wellness${query}`));
}

/** ISO date n days before today (tests run TZ=UTC). */
function daysAgo(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return localDateString(d);
}

function entry(overrides: Partial<WellnessEntry> = {}): WellnessEntry {
  return {
    id: "w1",
    date: daysAgo(5),
    time: "Morning",
    moodScore: "3",
    moodTags: ["Calm"],
    journalEntry: "private journal text that must never reach /trends",
    journalPrompt: "What are you grateful for?",
    meditationDone: false,
    meditationDuration: 0,
    meditationType: "",
    cyclePhase: "",
    ...overrides,
  };
}

beforeEach(() => {
  store.entry = null;
  store.entries = [];
  store.limitCalls = [];
});

describe("GET /api/wellness — range mode", () => {
  it("returns the {date, score, tags} shape, scored-or-tagged days only, oldest-first", async () => {
    // 10 days of entries (daysAgo(9)..daysAgo(0)); two have no moodScore.
    store.entries = [
      entry({ id: "w9", date: daysAgo(9), moodScore: "1" }),
      entry({ id: "w8", date: daysAgo(8), moodScore: "2" }),
      entry({ id: "w7", date: daysAgo(7), moodScore: "", moodTags: [] }), // skipped: no score, no tags
      entry({ id: "w6", date: daysAgo(6), moodScore: "4" }),
      entry({ id: "w5", date: daysAgo(5), moodScore: "5" }),
      entry({ id: "w4", date: daysAgo(4), moodScore: "3" }),
      entry({ id: "w3", date: daysAgo(3), moodScore: "", moodTags: [] }), // skipped: no score, no tags
      entry({ id: "w2", date: daysAgo(2), moodScore: "2" }),
      entry({ id: "w1b", date: daysAgo(1), moodScore: "1" }),
      entry({ id: "w0", date: daysAgo(0), moodScore: "5" }),
    ];

    const res = await get(`?start=${daysAgo(9)}&end=${daysAgo(0)}`);
    expect(res.status).toBe(200);
    const body = await res.json();

    // Full-shape assertion: any leaked field (journalEntry, journalPrompt,
    // id, time, ...) fails this test. moodTags survives as `tags` on
    // purpose — see the "structured tags travel, journal text never does"
    // test below.
    expect(body).toEqual({
      moods: [
        { date: daysAgo(9), score: 1, tags: ["Calm"] },
        { date: daysAgo(8), score: 2, tags: ["Calm"] },
        { date: daysAgo(6), score: 4, tags: ["Calm"] },
        { date: daysAgo(5), score: 5, tags: ["Calm"] },
        { date: daysAgo(4), score: 3, tags: ["Calm"] },
        { date: daysAgo(2), score: 2, tags: ["Calm"] },
        { date: daysAgo(1), score: 1, tags: ["Calm"] },
        { date: daysAgo(0), score: 5, tags: ["Calm"] },
      ],
    });
  });

  it("excludes entries outside the start..end window", async () => {
    store.entries = [
      entry({ id: "before", date: daysAgo(20), moodScore: "3" }),
      entry({ id: "in1", date: daysAgo(5), moodScore: "4" }),
      entry({ id: "in2", date: daysAgo(2), moodScore: "2" }),
      entry({ id: "after", date: daysAgo(0), moodScore: "1" }),
    ];

    const res = await get(`?start=${daysAgo(10)}&end=${daysAgo(1)}`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({
      moods: [
        { date: daysAgo(5), score: 4, tags: ["Calm"] },
        { date: daysAgo(2), score: 2, tags: ["Calm"] },
      ],
    });
  });

  it("maps moodScore string to a numeric score", async () => {
    store.entries = [entry({ date: daysAgo(3), moodScore: "4" })];
    const res = await get(`?start=${daysAgo(5)}&end=${daysAgo(0)}`);
    const body = await res.json();
    expect(body.moods[0].score).toBe(4);
    expect(typeof body.moods[0].score).toBe("number");
  });

  it("includes a tag-only day (no moodScore) with score: null, and structured tags travel while journal text never does", async () => {
    store.entries = [
      entry({
        id: "tag-only",
        date: daysAgo(2),
        moodScore: "",
        moodTags: ["Anxious", "Foggy"],
        journalEntry: "private journal text that must never reach /trends",
        journalPrompt: "What are you grateful for?",
      }),
    ];

    const res = await get(`?start=${daysAgo(5)}&end=${daysAgo(0)}`);
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body).toEqual({
      moods: [{ date: daysAgo(2), score: null, tags: ["Anxious", "Foggy"] }],
    });
    // Explicit negative: journal text/prompt never appear anywhere in the
    // serialized response.
    const raw = JSON.stringify(body);
    expect(raw).not.toContain("private journal text");
    expect(raw).not.toContain("grateful");
  });

  it("excludes a day with neither a score nor tags", async () => {
    store.entries = [
      entry({ date: daysAgo(2), moodScore: "", moodTags: [] }),
    ];
    const res = await get(`?start=${daysAgo(5)}&end=${daysAgo(0)}`);
    const body = await res.json();
    expect(body).toEqual({ moods: [] });
  });

  it("rejects a malformed start with 400 'Invalid request'", async () => {
    const res = await get(`?start=not-a-date&end=${daysAgo(0)}`);
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Invalid request");
  });

  it("rejects a malformed end with 400 'Invalid request'", async () => {
    const res = await get(`?start=${daysAgo(5)}&end=not-a-date`);
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Invalid request");
  });

  it("rejects an inverted range (end before start) with 400 'Invalid range'", async () => {
    const res = await get(`?start=${daysAgo(1)}&end=${daysAgo(5)}`);
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Invalid range");
    expect(store.limitCalls).toHaveLength(0);
  });

  it("clamps a >365-day span, still calls getRecentWellnessEntries, and excludes a day just outside the clamped window", async () => {
    const end = daysAgo(0);
    store.entries = [
      entry({ id: "just-outside", date: daysAgo(366), moodScore: "3" }),
      entry({ id: "on-boundary", date: daysAgo(365), moodScore: "4" }),
      entry({ id: "recent", date: daysAgo(0), moodScore: "5" }),
    ];

    const res = await get(`?start=${daysAgo(1800)}&end=${end}`);
    expect(res.status).toBe(200);
    expect(store.limitCalls).toEqual([400]);

    const body = await res.json();
    expect(body).toEqual({
      moods: [
        { date: daysAgo(365), score: 4, tags: ["Calm"] },
        { date: daysAgo(0), score: 5, tags: ["Calm"] },
      ],
    });
  });
});

describe("GET /api/wellness — single-date mode (regression, byte-untouched)", () => {
  it("returns the existing {entry, streaks, prompt} shape when no range params are present", async () => {
    store.entry = entry({ id: "today", date: daysAgo(0) });
    store.entries = [entry({ id: "today", date: daysAgo(0) })];

    const res = await get("");
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(Object.keys(body).sort()).toEqual(["entry", "prompt", "streaks"]);
    expect(body.entry).toEqual(store.entry);
    expect(typeof body.streaks.journalStreak).toBe("number");
    expect(typeof body.streaks.meditationStreak).toBe("number");
    expect(typeof body.prompt).toBe("string");
    // Single-date mode still requests the default 30-entry window (untouched).
    expect(store.limitCalls).toEqual([30]);
  });
});
