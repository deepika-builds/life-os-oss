import { describe, it, expect } from "vitest";
import { resolveTheme, themeBootScript, THEME_STORAGE_KEY, type ThemeSetting } from "@/lib/theme-core";

describe("resolveTheme", () => {
  it("light/dark settings ignore system preference", () => {
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
  });
  it("system follows the OS", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
  });
  it("unknown stored values fall back to system behavior", () => {
    expect(resolveTheme("garbage" as ThemeSetting, true)).toBe("dark");
  });
  it("storage key is stable", () => {
    expect(THEME_STORAGE_KEY).toBe("lifeos-theme");
  });
});

describe("themeBootScript", () => {
  function runBoot(stored: string | null, prefersDark: boolean): boolean {
    const classes = new Set<string>();
    const sandbox = {
      localStorage: { getItem: () => stored },
      window: { matchMedia: () => ({ matches: prefersDark }) },
      document: { documentElement: { classList: { add: (c: string) => classes.add(c) } } },
    };
    new Function("localStorage", "window", "document", themeBootScript)(
      sandbox.localStorage,
      sandbox.window,
      sandbox.document
    );
    return classes.has("dark");
  }

  it("agrees with resolveTheme for every stored value × OS combination", () => {
    for (const stored of [null, "system", "light", "dark", "garbage"]) {
      for (const prefersDark of [true, false]) {
        const setting = (stored ?? "system") as ThemeSetting;
        expect(runBoot(stored, prefersDark), `stored=${stored} prefersDark=${prefersDark}`).toBe(
          resolveTheme(setting, prefersDark) === "dark"
        );
      }
    }
  });

  it("swallows storage errors", () => {
    const broken = { getItem: () => { throw new Error("blocked"); } };
    expect(() =>
      new Function("localStorage", "window", "document", themeBootScript)(broken, {}, {})
    ).not.toThrow();
  });
});
