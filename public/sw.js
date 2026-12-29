const APP_SCOPE_URL = new URL("./", self.registration.scope).href;

self.addEventListener("install", event => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", event => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", event => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { body: event.data ? event.data.text() : "" };
  }

  const targetUrl = new URL(payload.url || APP_SCOPE_URL, self.registration.scope).href;
  event.waitUntil(self.registration.showNotification(payload.title || "Expenses", {
    body: payload.body || "Máš novú finančnú pripomienku.",
    icon: new URL("icon.svg", self.registration.scope).href,
    badge: new URL("icon.svg", self.registration.scope).href,
    tag: payload.tag || "expenses-reminder",
    data: { url: targetUrl }
  }));
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const targetUrl = new URL(event.notification.data?.url || APP_SCOPE_URL, self.registration.scope).href;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of windows) {
      const clientUrl = new URL(client.url);
      if (clientUrl.origin === self.location.origin && clientUrl.pathname.startsWith(new URL(APP_SCOPE_URL).pathname)) {
        try {
          const channel = new MessageChannel();
          const appAcceptedLink = new Promise(resolve => {
            const timeout = setTimeout(() => resolve(false), 1000);
            channel.port1.onmessage = message => {
              clearTimeout(timeout);
              resolve(message.data?.accepted === true);
            };
          });
          client.postMessage({ type: "EXPENSES_OPEN_NOTIFICATION", url: targetUrl }, [channel.port2]);
          if (await appAcceptedLink) return client.focus();
        } catch {
          // Fall back to navigation when the active app cannot receive the deep link.
        }
        try {
          const navigatedClient = await client.navigate(targetUrl);
          if (navigatedClient) return navigatedClient.focus();
        } catch {
          // Fall through to openWindow so the notification's deep link is not lost.
        }
      }
    }
    return self.clients.openWindow(targetUrl);
  })());
});
