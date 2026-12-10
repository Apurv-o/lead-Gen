// Self-unregistering cleanup service worker to clear stale caches left on localhost:3000 by prior apps.
self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      try {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
        await self.registration.unregister();
      } catch {
        // ignore cleanup errors
      }
    })()
  );
});
