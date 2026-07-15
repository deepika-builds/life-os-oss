// Client-side helpers for Web Push subscribe/unsubscribe (Profile's
// "Reminders" toggle, components/profile/reminders-row.tsx). Split out from
// the component so the pure conversion/detection logic is unit-testable
// without mounting React.

/**
 * VAPID public key, baked in at build time. `undefined` when the deployment
 * hasn't configured it — callers treat that as "reminders unavailable here"
 * rather than attempting a subscribe that would fail server-side anyway.
 */
export const VAPID_PUBLIC_KEY: string | undefined = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;

/**
 * Converts a URL-safe base64 VAPID key (how it's generated/exchanged) into
 * the Uint8Array `PushManager.subscribe`'s `applicationServerKey` expects.
 * Standard web-push client recipe.
 */
export function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i++) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

/** True when the browser can register a service worker and receive Web Push. */
export function isPushSupported(): boolean {
  return typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window;
}

/**
 * True when running as an installed PWA (standalone display mode). Checks
 * both the standard media query and iOS Safari's non-standard
 * `navigator.standalone` (iOS doesn't reflect standalone via the media query
 * the same way, so both are needed).
 */
export function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

/**
 * True on iOS/iPadOS. iOS only supports Web Push for a PWA added to the home
 * screen (iOS 16.4+) — never for a regular Safari tab — so this is combined
 * with {@link isStandalone} to pick the right "unavailable" copy.
 */
export function isIOS(): boolean {
  if (typeof navigator === "undefined") return false;
  return /iphone|ipad|ipod/i.test(navigator.userAgent);
}
