"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { resolveTheme, THEME_STORAGE_KEY, type ThemeSetting } from "@/lib/theme-core";

interface ThemeContextValue {
  setting: ThemeSetting;
  setSetting: (s: ThemeSetting) => void;
}

const ThemeContext = createContext<ThemeContextValue>({ setting: "system", setSetting: () => {} });

export const useTheme = () => useContext(ThemeContext);

function readStoredTheme(): ThemeSetting {
  if (typeof window === "undefined") return "system";
  try {
    const stored = localStorage.getItem(THEME_STORAGE_KEY);
    if (stored === "light" || stored === "dark" || stored === "system") return stored;
  } catch {
    // Storage blocked (e.g. Safari "Block all cookies", some WebViews) — fall back to system.
  }
  return "system";
}

/**
 * Hydration contract:
 * - Server renders with setting "system" (SSR has no localStorage).
 * - Client initializes from storage via the lazy useState initializer.
 * - Consumers that render `setting`-dependent UI (e.g. a Profile theme control)
 *   MUST gate on mount (e.g. useEffect or a mounted flag) or they will
 *   hydration-mismatch. Note: `suppressHydrationWarning` on <html> is NOT
 *   recursive — it only silences the single element it's placed on.
 */
export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [setting, setSettingState] = useState<ThemeSetting>(() => readStoredTheme());

  const apply = useCallback((s: ThemeSetting) => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    document.documentElement.classList.toggle("dark", resolveTheme(s, mq.matches) === "dark");
  }, []);

  // react to setting + OS changes
  useEffect(() => {
    apply(setting);
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => apply(setting);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [setting, apply]);

  const setSetting = useCallback(
    (s: ThemeSetting) => {
      try {
        localStorage.setItem(THEME_STORAGE_KEY, s);
      } catch {
        // Storage blocked — persistence fails silently; in-memory state still updates.
      }
      setSettingState(s);
    },
    []
  );

  return <ThemeContext.Provider value={{ setting, setSetting }}>{children}</ThemeContext.Provider>;
}
