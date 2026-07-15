// Custom service worker source. @ducanh2912/next-pwa's `customWorkerSrc`
// option (see next.config.mjs) globs this directory for an `index.{ts,js}`
// and `importScripts`s the built output into the generated public/sw.js —
// so everything below runs in the SAME global scope as the Workbox service
// worker `next-pwa` generates. `self` here IS the app's one and only service
// worker; there's nothing separate to register.
//
// Handles Web Push delivery for the Profile "Reminders" toggle
// (components/profile/reminders-row.tsx subscribes via
// POST /api/push/subscribe). The payload sent by the server-side push sender
// is JSON: `{ title, body, url }`.

self.addEventListener("push", (event) => {
  let payload = {};
  try {
    // event.data is null for a payload-less push; .json() throws on
    // malformed/non-JSON bodies. Either way, fall through to the generic
    // "Life OS" notification below rather than dropping the push silently.
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = {};
  }

  const title = typeof payload.title === "string" && payload.title ? payload.title : "Life OS";
  const body = typeof payload.body === "string" ? payload.body : "";
  const url = typeof payload.url === "string" && payload.url ? payload.url : "/";

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      // Same icon the manifest uses for the home-screen/app icon (public/manifest.json).
      icon: "/icons/icon-192.png",
      data: { url },
    })
  );
});

// Focuses an existing tab already on the notification's target URL, or opens
// a new one. The notification is closed first either way so it doesn't
// linger in the tray after being acted on.
self.addEventListener("notificationclick", (event) => {
  const url = (event.notification.data && event.notification.data.url) || "/";
  event.notification.close();

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        let clientPath;
        try {
          clientPath = new URL(client.url).pathname;
        } catch {
          continue;
        }
        if (clientPath === url && "focus" in client) {
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(url);
      }
    })
  );
});
