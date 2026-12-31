/* Keeps the whole game on the device, so that it starts without any connection.
   The build puts its own fingerprint in the name: a new version is fetched in the
   background and used from the next start on, and the old one is thrown away. */
const NAME = 'saltfire-__BUILD__', FILES = __FILES__;

self.addEventListener('install', (e) => e.waitUntil((async () => {
  const box = await caches.open(NAME); await box.addAll(FILES.map((f) => new Request(f, { cache: 'no-cache' })));
  /* A web host can go on handing out the old page for some minutes after a new one is put there. Then ask once more, past every
     store on the way, and if it is still the old one give up for now: the game goes on as it is and the next start tries again. */
  const read = async (r) => (r ? r.clone().text() : ''), old = (await caches.keys()).find((k) => k.startsWith('saltfire-') && k !== NAME), was = old ? await read(await (await caches.open(old)).match('./')) : '';
  if (was && was === (await read(await box.match('./')))) {
    const r = await fetch('./?' + NAME, { cache: 'reload' }); if (!r.ok || (await read(r)) === was) { await caches.delete(NAME); throw new Error('The new version is not there yet'); } await box.put('./', r);
  }
  await self.skipWaiting();
})()));

self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('saltfire-') && k !== NAME) await caches.delete(k); await self.clients.claim();
})()));

self.addEventListener('fetch', (e) => {
  const r = e.request; if (r.method !== 'GET' || new URL(r.url).origin !== self.location.origin) return;
  e.respondWith((async () => { const box = await caches.open(NAME); return (await box.match(r, { ignoreSearch: true })) || (r.mode === 'navigate' && (await box.match('./'))) || fetch(r); })());
});
