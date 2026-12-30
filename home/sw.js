// Shows notifications for the Home Screen copy. Keeps nothing.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('push', (e) => {
  let n = {}; try { n = e.data.json(); } catch (x) {}
  e.waitUntil(self.registration.showNotification(n.title || 'Strap', { body: n.body || '', tag: n.tag || 'strap', icon: 'icon.png' }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then((l) => (l[0] ? l[0].focus() : self.clients.openWindow('./'))));
});
