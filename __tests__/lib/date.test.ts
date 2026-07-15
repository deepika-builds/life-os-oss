import { describe, it, expect, afterEach } from "vitest";
import { localDateString, localDateStringOffset, getUserTimezone, mondayOf } from "@/lib/date";

describe("localDateString", () => {
  const savedTz = process.env.NEXT_PUBLIC_USER_TZ;

  afterEach(() => {
    if (savedTz === undefined) delete process.env.NEXT_PUBLIC_USER_TZ;
    else process.env.NEXT_PUBLIC_USER_TZ = savedTz;
  });

  it("returns YYYY-MM-DD for an explicit timezone", () => {
    // 2026-01-15 23:30 UTC = 2026-01-16 05:00 IST (Asia/Kolkata)
    const d = new Date("2026-01-15T23:30:00Z");
    expect(localDateString(d, "Asia/Kolkata")).toBe("2026-01-16");
    expect(localDateString(d, "UTC")).toBe("2026-01-15");
    expect(localDateString(d, "America/Los_Angeles")).toBe("2026-01-15");
  });

  it("returns the previous-UTC-day local date for early-morning IST", () => {
    // 6am IST = 12:30am UTC. UTC-naive code would say yesterday; this should say today.
    const d = new Date("2026-05-18T00:30:00Z"); // 06:00 IST May 18
    expect(localDateString(d, "Asia/Kolkata")).toBe("2026-05-18");
    expect(localDateString(d, "UTC")).toBe("2026-05-18"); // sanity: same day in UTC
  });

  it("crosses date boundary correctly at midnight IST", () => {
    // 2026-03-09 18:29 UTC = 2026-03-09 23:59 IST
    // 2026-03-09 18:30 UTC = 2026-03-10 00:00 IST
    const justBefore = new Date("2026-03-09T18:29:00Z");
    const justAfter = new Date("2026-03-09T18:30:00Z");
    expect(localDateString(justBefore, "Asia/Kolkata")).toBe("2026-03-09");
    expect(localDateString(justAfter, "Asia/Kolkata")).toBe("2026-03-10");
  });

  it("defaults to NEXT_PUBLIC_USER_TZ when no tz argument is given", () => {
    process.env.NEXT_PUBLIC_USER_TZ = "America/New_York";
    // 2026-07-01 03:00 UTC = 2026-06-30 23:00 EDT
    const d = new Date("2026-07-01T03:00:00Z");
    expect(localDateString(d)).toBe("2026-06-30");
  });

  it("falls back to Asia/Kolkata when no env var is set and no tz argument is given", () => {
    delete process.env.NEXT_PUBLIC_USER_TZ;
    delete process.env.USER_TZ;
    // 2026-07-01 03:00 UTC = 2026-07-01 08:30 IST
    const d = new Date("2026-07-01T03:00:00Z");
    expect(localDateString(d)).toBe("2026-07-01");
  });

  it("returns today's local date when called with no args", () => {
    const result = localDateString();
    expect(result).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe("localDateStringOffset", () => {
  it("returns yesterday for -1", () => {
    // Pin reference: use Asia/Kolkata
    const todayIST = localDateString(new Date(), "Asia/Kolkata");
    const yesterdayIST = localDateStringOffset(-1, "Asia/Kolkata");

    const [tY, tM, tD] = todayIST.split("-").map(Number);
    const [yY, yM, yD] = yesterdayIST.split("-").map(Number);

    const todayDate = new Date(Date.UTC(tY, tM - 1, tD));
    const yesterdayDate = new Date(Date.UTC(yY, yM - 1, yD));
    const diffDays = (todayDate.getTime() - yesterdayDate.getTime()) / (1000 * 60 * 60 * 24);
    expect(diffDays).toBe(1);
  });

  it("returns 7 days ahead for +7", () => {
    const today = localDateString(new Date(), "Asia/Kolkata");
    const future = localDateStringOffset(7, "Asia/Kolkata");

    const [tY, tM, tD] = today.split("-").map(Number);
    const [fY, fM, fD] = future.split("-").map(Number);
    const todayDate = new Date(Date.UTC(tY, tM - 1, tD));
    const futureDate = new Date(Date.UTC(fY, fM - 1, fD));
    const diffDays = (futureDate.getTime() - todayDate.getTime()) / (1000 * 60 * 60 * 24);
    expect(diffDays).toBe(7);
  });
});

describe("mondayOf", () => {
  it("returns the same date for a Monday (idempotent)", () => {
    expect(mondayOf("2026-07-13")).toBe("2026-07-13");
    // Applying it twice changes nothing.
    expect(mondayOf(mondayOf("2026-07-16"))).toBe("2026-07-13");
  });

  it("maps every weekday of a known week to that week's Monday", () => {
    // Week of Mon 2026-07-13 .. Sun 2026-07-19.
    expect(mondayOf("2026-07-13")).toBe("2026-07-13"); // Mon
    expect(mondayOf("2026-07-14")).toBe("2026-07-13"); // Tue
    expect(mondayOf("2026-07-15")).toBe("2026-07-13"); // Wed
    expect(mondayOf("2026-07-16")).toBe("2026-07-13"); // Thu
    expect(mondayOf("2026-07-17")).toBe("2026-07-13"); // Fri
    expect(mondayOf("2026-07-18")).toBe("2026-07-13"); // Sat
    expect(mondayOf("2026-07-19")).toBe("2026-07-13"); // Sun → back 6
  });

  it("crosses a year boundary (Thu 2026-01-01 → Mon 2025-12-29)", () => {
    expect(mondayOf("2026-01-01")).toBe("2025-12-29");
    // Sunday of the same week also lands on the prior year's Monday.
    expect(mondayOf("2026-01-04")).toBe("2025-12-29");
  });

  it("crosses a month boundary (Sat 2026-08-01 → Mon 2026-07-27)", () => {
    expect(mondayOf("2026-08-01")).toBe("2026-07-27");
  });
});

describe("getUserTimezone", () => {
  const savedPublic = process.env.NEXT_PUBLIC_USER_TZ;
  const savedServer = process.env.USER_TZ;

  afterEach(() => {
    if (savedPublic === undefined) delete process.env.NEXT_PUBLIC_USER_TZ;
    else process.env.NEXT_PUBLIC_USER_TZ = savedPublic;
    if (savedServer === undefined) delete process.env.USER_TZ;
    else process.env.USER_TZ = savedServer;
  });

  it("prefers NEXT_PUBLIC_USER_TZ over USER_TZ", () => {
    process.env.NEXT_PUBLIC_USER_TZ = "Europe/London";
    process.env.USER_TZ = "America/New_York";
    expect(getUserTimezone()).toBe("Europe/London");
  });

  it("falls back to USER_TZ when NEXT_PUBLIC_USER_TZ is unset", () => {
    delete process.env.NEXT_PUBLIC_USER_TZ;
    process.env.USER_TZ = "America/New_York";
    expect(getUserTimezone()).toBe("America/New_York");
  });

  it("falls back to Asia/Kolkata when neither env var is set", () => {
    delete process.env.NEXT_PUBLIC_USER_TZ;
    delete process.env.USER_TZ;
    expect(getUserTimezone()).toBe("Asia/Kolkata");
  });
});
