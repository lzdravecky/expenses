self.addEventListener('push', event => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch { payload = { title: 'Expenses', body: 'Máš novú pripomienku.' }; }
  event.waitUntil(self.registration.showNotification(payload.title || 'Expenses', {
    body: payload.body || 'Máš novú finančnú pripomienku.',
    icon: './icon.svg',
    badge: './icon.svg',
    data: { url: payload.url || './' },
    tag: payload.tag || 'expenses-reminder'
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || './', self.location.origin).href;
  event.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then(windows => {
    const existing = windows.find(client => client.url.startsWith(self.location.origin));
    if (existing) return existing.focus();
    return clients.openWindow(target);
  }));
});
