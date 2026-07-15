import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import path from "path";
import config from "@/tailwind.config";

type AnyColors = Record<string, unknown>;

describe("design tokens", () => {
  const colors = (config.theme?.extend?.colors ?? {}) as AnyColors;

  it("uses class-based dark mode", () => {
    expect(config.darkMode).toEqual(["class"]);
  });

  it("maps every legacy color key to a CSS variable", () => {
    // flatten nested color objects into leaf string values
    const leaves: string[] = [];
    const walk = (o: AnyColors) =>
      Object.values(o).forEach((v) =>
        typeof v === "string" ? leaves.push(v) : walk(v as AnyColors)
      );
    walk(colors);
    expect(leaves.length).toBeGreaterThan(10);
    for (const v of leaves) {
      expect(v).toMatch(/^rgb\(var\(--[a-z0-9-]+\) \/ <alpha-value>\)$/);
    }
  });

  it("keeps the legacy keys old screens depend on", () => {
    expect(colors).toHaveProperty("bg");
    expect(colors).toHaveProperty("surface");
    expect(colors).toHaveProperty("border");
    expect(colors).toHaveProperty("accent");
    expect((colors.text as AnyColors)).toHaveProperty("primary");
    expect((colors.phase as AnyColors)).toHaveProperty("luteal");
    expect((colors.status as AnyColors)).toHaveProperty("green");
  });

  it("adds the new token keys from the spec", () => {
    expect(colors).toHaveProperty("elevated");
    expect(colors).toHaveProperty("good");
    expect(colors).toHaveProperty("danger");
    expect(colors).toHaveProperty("accent-ink");
  });
});

describe("globals.css token contract", () => {
  const css = readFileSync(path.resolve(__dirname, "../../app/globals.css"), "utf8");

  const varsIn = (block: string): Set<string> => {
    const m = css.match(block === ":root" ? /:root\s*{([^}]*)}/ : /\.dark\s*{([^}]*)}/);
    expect(m, `${block} block missing`).toBeTruthy();
    return new Set(Array.from(m![1].matchAll(/--([a-z0-9-]+)\s*:/g), (x) => x[1]));
  };

  it("light and dark define the identical var set", () => {
    const root = varsIn(":root");
    const dark = varsIn(".dark");
    expect([...root].sort()).toEqual([...dark].sort());
    expect(root.size).toBeGreaterThan(15);
  });

  it("every var referenced by the Tailwind config exists in the CSS", () => {
    const root = varsIn(":root");
    const refs = new Set<string>();
    const walk = (o: Record<string, unknown>) =>
      Object.values(o).forEach((v) => {
        if (typeof v === "string") {
          const m = v.match(/var\(--([a-z0-9-]+)\)/);
          if (m) refs.add(m[1]);
        } else walk(v as Record<string, unknown>);
      });
    walk((config.theme?.extend?.colors ?? {}) as Record<string, unknown>);
    for (const r of refs) expect(root.has(r), `--${r} missing from :root`).toBe(true);
  });

  it("token blocks live outside @layer so Tailwind cannot purge them", () => {
    const layerBase = css.match(/@layer base\s*{([\s\S]*?)\n}/);
    expect(layerBase).toBeTruthy();
    expect(layerBase![1]).not.toContain("--bg:");
    expect(layerBase![1]).not.toContain(".dark");
  });
});
