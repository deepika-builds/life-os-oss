"use client";

import { useEffect, useState } from "react";
import { SettingRow, ToggleRow } from "@/components/profile/rows";
import { useToast } from "@/components/ui/toast";
import { haptic } from "@/lib/motion";
import {
  VAPID_PUBLIC_KEY,
  isIOS,
  isPushSupported,
  isStandalone,
  urlBase64ToUint8Array,
} from "@/lib/push-client";

/**
 * Profile's "Reminders" row — a Web Push subscribe/unsubscribe toggle.
 * Renders a muted, disabled explanatory row instead of the toggle whenever
 * push isn't actually usable (env not configured, browser doesn't support
 * it, or iOS-not-installed), so the control is never shown lying about what
 * it can do.
 */
export function RemindersRow() {
  const { show } = useToast();
  const [mounted, setMounted] = useState(false);
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);

  // Client-only checks (userAgent, matchMedia, service worker) — gate on
  // `mounted` so SSR/first paint never mismatches the client render.
  useEffect(() => {
    setMounted(true);
    if (!VAPID_PUBLIC_KEY || !isPushSupported()) return;

    let cancelled = false;
    navigator.serviceWorker.ready
      .then((registration) => registration.pushManager.getSubscription())
      .then((subscription) => {
        if (!cancelled) setOn(!!subscription);
      })
      .catch(() => {
        /* leave the default (off) — a getSubscription() failure shouldn't
           block the row from rendering */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!mounted) {
    return <SettingRow label="Reminders" value="…" disabled />;
  }
  if (!VAPID_PUBLIC_KEY) {
    return <SettingRow label="Reminders" value="Not configured" disabled />;
  }
  if (!isPushSupported()) {
    return <SettingRow label="Reminders" value="Not supported in this browser" disabled />;
  }
  if (isIOS() && !isStandalone()) {
    return <SettingRow label="Reminders" value="Install the app to your home screen first" disabled />;
  }

  // Narrowed once here — TS narrowing on the module-level VAPID_PUBLIC_KEY
  // doesn't carry into the `toggle` closure below, even though the early
  // returns above guarantee it's set by this point.
  const vapidKey: string = VAPID_PUBLIC_KEY;

  async function toggle(next: boolean) {
    haptic();
    setBusy(true);
    const prevOn = on;
    setOn(next); // optimistic — reverted below on any failure (truthful rollback)

    try {
      const registration = await navigator.serviceWorker.ready;

      if (next) {
        const permission = await Notification.requestPermission();
        if (permission !== "granted") {
          setOn(false);
          show({ title: "Notification permission was denied", variant: "error" });
          return;
        }

        let subscription: PushSubscription | null = null;
        try {
          subscription = await registration.pushManager.subscribe({
            userVisibleOnly: true,
            // Cast: lib.dom's PushSubscriptionOptionsInit#applicationServerKey
            // wants a BufferSource typed with a plain ArrayBuffer, but
            // Uint8Array is generically ArrayBufferLike in this TS lib
            // version — a real Uint8Array satisfies the runtime contract.
            applicationServerKey: urlBase64ToUint8Array(vapidKey) as BufferSource,
          });
          const json = subscription.toJSON();
          const res = await fetch("/api/push/subscribe", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ endpoint: json.endpoint, keys: json.keys }),
          });
          if (!res.ok) throw new Error("subscribe request failed");
        } catch (err) {
          // The server never learned about this subscription — don't leave
          // it dangling on the browser side either.
          if (subscription) await subscription.unsubscribe().catch(() => {});
          throw err;
        }
      } else {
        const subscription = await registration.pushManager.getSubscription();
        if (subscription) {
          const endpoint = subscription.endpoint;
          const res = await fetch("/api/push/subscribe", {
            method: "DELETE",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ endpoint }),
          });
          if (!res.ok) throw new Error("unsubscribe request failed");
          await subscription.unsubscribe();
        }
      }
    } catch {
      setOn(prevOn);
      show({
        title: next ? "Couldn't turn on reminders — try again" : "Couldn't turn off reminders — try again",
        variant: "error",
      });
    } finally {
      setBusy(false);
    }
  }

  return <ToggleRow label="Reminders" on={on} disabled={busy} onChange={toggle} />;
}
