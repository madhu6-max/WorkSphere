// Intentionally no network caching, API interception or personal notification content.
self.addEventListener('push', event => {
  let tag;
  try { tag=event.data?.json()?.tag; } catch { return; }
  if (typeof tag!=='string' || !/^[A-Za-z0-9_-]{32}$/.test(tag)) return;
  event.waitUntil(self.registration.showNotification('WORKSPHERE', {
    body:'You have a new notification. Open WORKSPHERE to view it.',
    tag, icon:'/favicon.svg',
  }));
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil(self.clients.openWindow(new URL('/notifications',self.location.origin).href));
});
