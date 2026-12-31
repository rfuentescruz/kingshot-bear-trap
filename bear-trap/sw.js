// The Bear Trap planner's service worker does one thing: it takes screenshots shared to the planner from Android's
// share menu (the share_target in app.webmanifest), keeps them for the page, and opens the planner to read them.
// Nothing else goes through it, so the planner itself is never cached and every update shows straight away.
const SHARED = 'bear-trap-shared';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'POST' || url.pathname !== new URL('share', self.registration.scope).pathname) return;
  e.respondWith((async () => {
    let n = 0;
    try {
      const files = (await e.request.formData()).getAll('shots').filter((f) => f && typeof f !== 'string' && f.size);
      const box = await caches.open(SHARED);
      for (const k of await box.keys()) await box.delete(k);
      for (const f of files) await box.put(new Request(`shared/${n++}`), new Response(f, { headers: { 'content-type': f.type || 'image/png' } }));
    } catch (err) { /* the page then says nothing arrived */ }
    return Response.redirect(new URL(`./?shared=${n}`, self.registration.scope).href, 303);
  })());
});
