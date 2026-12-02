/* Prism Hub — Git Pulse Web Push Service Worker (Payload Spec v1) */

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

function resolveSafePath(rawUrl) {
  if (typeof rawUrl !== 'string' || rawUrl.trim().length === 0) {
    return '/';
  }
  const trimmed = rawUrl.trim();
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed, self.location.origin);
    if (parsed.origin === self.location.origin) {
      return `${parsed.pathname}${parsed.search}${parsed.hash}`;
    }
  } catch {
    // Fallback to root path for malformed URLs
  }
  return '/';
}

self.addEventListener('push', (event) => {
  let payload = null;

  if (event.data) {
    try {
      payload = event.data.json();
    } catch {
      const text = event.data.text();
      payload = { title: 'Git Pulse', body: text || '' };
    }
  }

  const title =
    payload && typeof payload.title === 'string' && payload.title.trim().length > 0
      ? payload.title.trim()
      : 'Git Pulse';
  const body = payload && typeof payload.body === 'string' ? payload.body : '';
  const safePath = resolveSafePath(payload && payload.url);
  const tag =
    payload && typeof payload.tag === 'string' && payload.tag.trim().length > 0
      ? payload.tag.trim()
      : 'git-pulse-notification';
  const icon =
    payload && typeof payload.icon === 'string' && payload.icon.startsWith('/')
      ? payload.icon
      : '/icons/push-192.png';
  const badge =
    payload && typeof payload.badge === 'string' && payload.badge.startsWith('/')
      ? payload.badge
      : '/icons/badge-72.png';
  const renotify = Boolean(payload && payload.renotify);
  const timestamp =
    payload && typeof payload.timestamp === 'number' ? payload.timestamp : Date.now();

  const options = {
    body,
    icon,
    badge,
    tag,
    renotify,
    timestamp,
    data: {
      url: safePath,
      eventType: payload && typeof payload.eventType === 'string' ? payload.eventType : null,
    },
  };

  event.waitUntil(
    self.registration.showNotification(title, options).then(() =>
      self.clients
        .matchAll({ type: 'window', includeUncontrolled: true })
        .then((windowClients) => {
          for (const client of windowClients) {
            if (client.url.startsWith(self.location.origin)) {
              client.postMessage({
                type: 'GIT_PULSE_PUSH_DELIVERED',
                eventType: options.data.eventType,
                tag,
              });
            }
          }
        })
        .catch(() => undefined),
    ),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  const rawUrl =
    event.notification && event.notification.data && typeof event.notification.data.url === 'string'
      ? event.notification.data.url
      : '/';
  const safePath = resolveSafePath(rawUrl);
  const absoluteTarget = new URL(safePath, self.location.origin).href;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      const sameOriginClient = windowClients.find((client) =>
        client.url.startsWith(self.location.origin),
      );

      if (sameOriginClient && 'focus' in sameOriginClient) {
        sameOriginClient.postMessage({
          type: 'GIT_PULSE_PUSH_OPEN',
          url: safePath,
        });
        return sameOriginClient.focus();
      }

      if (self.clients.openWindow) {
        return self.clients.openWindow(absoluteTarget);
      }

      return undefined;
    }),
  );
});
