import { describe, it, expect } from "vitest";
import { isChromeHidden } from "@/components/app-shell";

describe("isChromeHidden", () => {
  it("hides app chrome on unauthenticated routes", () => {
    expect(isChromeHidden("/login")).toBe(true);
    expect(isChromeHidden("/pricing")).toBe(true);
  });
  it("shows app chrome on app routes", () => {
    for (const p of ["/", "/cycle", "/wellness", "/skincare", "/fitness", "/profile"]) {
      expect(isChromeHidden(p)).toBe(false);
    }
  });
});
