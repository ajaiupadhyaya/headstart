/// <reference lib="webworker" />

declare const self: ServiceWorkerGlobalScope;

self.addEventListener("push", (event: PushEvent) => {
  let title = "Headstart";
  let body = "You have a reminder.";
  try {
    if (event.data) {
      const j = event.data.json() as { title?: string; body?: string };
      if (typeof j.title === "string") title = j.title;
      if (typeof j.body === "string") body = j.body;
    }
  } catch {
    /* ignore */
  }
  const icon = new URL("/icons/icon-192.png", self.location.origin).href;
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon,
      badge: icon,
    }),
  );
});

self.addEventListener("notificationclick", (event: NotificationEvent) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if (client.url.startsWith(self.location.origin) && "focus" in client) {
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow("/");
      }
    }),
  );
});

export {};
