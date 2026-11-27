// Optimus service worker: shows pushes and opens the right page when one is
// tapped. It does not cache pages; Optimus needs a connection.

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

function safeHref(value) {
  return typeof value === "string" && value.startsWith("/") && !value.startsWith("//") ? value : "/dashboard";
}

self.addEventListener("push", (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { title: "Optimus", body: event.data ? event.data.text() : "" };
  }
  const data = payload.data || {};

  // Browsers require every push to show a notification (iOS revokes
  // permission otherwise), so there is always one, even for an odd payload.
  event.waitUntil(
    self.registration.showNotification(payload.title || "Optimus", {
      body: payload.body || "",
      icon: "/icons/icon-192.png",
      badge: "/icons/badge-96.png",
      tag: data.notificationId || undefined,
      silent: Boolean(payload.silent),
      data: { href: safeHref(data.href), notificationId: data.notificationId || null },
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const { href, notificationId } = event.notification.data || {};
  const target = new URL(safeHref(href), self.location.origin);

  event.waitUntil(
    (async () => {
      // Opening a push counts as reading it, so it stops showing as unread.
      if (notificationId) {
        fetch(`/api/notifications/${encodeURIComponent(notificationId)}`, {
          method: "PATCH",
          credentials: "same-origin",
        }).catch(() => {});
      }

      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const existing = windows.find((client) => new URL(client.url).origin === target.origin);
      if (existing) {
        await existing.focus();
        if ("navigate" in existing) await existing.navigate(target.href).catch(() => {});
        return;
      }
      await self.clients.openWindow(target.href);
    })()
  );
});

// The push service rotated the subscription. Re-register it under the same
// installation ID; the page does this too on its next load.
self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil(
    (async () => {
      const status = await fetch("/api/notifications/push", { credentials: "same-origin" })
        .then((response) => (response.ok ? response.json() : null))
        .catch(() => null);
      const key = status?.webPushPublicKey;
      if (!key) return;

      const padding = "=".repeat((4 - (key.length % 4)) % 4);
      const raw = atob((key + padding).replace(/-/g, "+").replace(/_/g, "/"));
      const applicationServerKey = Uint8Array.from(raw, (character) => character.charCodeAt(0));
      const subscription = await self.registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey,
      });

      const cache = await caches.open("optimus-push");
      const stored = await cache.match("/installation-id");
      const installationId = stored ? await stored.text() : null;
      if (!installationId) return;

      await fetch("/api/notifications/push", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ channel: "web", installationId, subscription: subscription.toJSON() }),
      });
    })().catch(() => {})
  );
});
