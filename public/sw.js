// Samir's service worker: shows the daily study reminder the server sends.
// The message is decided on the server (daily-nudge); this only puts it on screen.

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : '' };
  }
  const title = data.title || 'Samir';
  const body = data.body || '';
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      tag: data.tag || 'samir-daily',
      data: { url: data.url || '/' },
      icon: '/samir-avatar.jpg',
      badge: '/samir-avatar.jpg',
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) {
      if (c.url.includes(self.registration.scope)) { await c.focus(); return; }
    }
    await self.clients.openWindow(url);
  })());
});
