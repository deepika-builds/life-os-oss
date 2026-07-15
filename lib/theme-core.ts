export type ThemeSetting = "system" | "light" | "dark";
export type ResolvedTheme = "light" | "dark";

export const THEME_STORAGE_KEY = "lifeos-theme";

export function resolveTheme(setting: ThemeSetting, systemPrefersDark: boolean): ResolvedTheme {
  if (setting === "light") return "light";
  if (setting === "dark") return "dark";
  return systemPrefersDark ? "dark" : "light";
}

/**
 * Inline boot script (stringified into <head>) so the dark class is set
 * before first paint — no flash of wrong theme.
 * NOTE: If a Content-Security-Policy is ever added, this inline script needs a nonce or sha256 hash (it's a build-time constant).
 */
// Condition mirrors resolveTheme: only "light" stays light; anything else (null, "system", unknown) follows the OS.
export const themeBootScript = `(function(){try{var s=localStorage.getItem("${THEME_STORAGE_KEY}");var d=s==="dark"||(s!=="light"&&window.matchMedia("(prefers-color-scheme: dark)").matches);if(d)document.documentElement.classList.add("dark");}catch(e){}})();`;
