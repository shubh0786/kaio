/* Kaio SW kill switch ocean-glassneo-20261231-39 — see vite.config.ts */
self.addEventListener('install', () => { self.skipWaiting(); });
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.map((k) => caches.delete(k)));
    await self.registration.unregister();
    const clients = await self.clients.matchAll({ type: 'window' });
    for (const client of clients) {
      const url = new URL(client.url);
      if (url.pathname.indexOf('/beta/') !== -1) continue;
      url.searchParams.set('v', 'ocean-glassneo-20261231-39');
      client.navigate(url.href);
    }
  })());
});
// No fetch handler: everything goes to the network.
