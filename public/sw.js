// Qalaika service worker: lets the CRM install like an app and open fast.
// The API is never cached. Pages and assets are network-first, so updates show up right away.
const V = 'qalaika-v3';
const SHELL = ['/', '/app.css', '/core.js', '/app.js', '/instagram.html', '/ig.js', '/brain.js', '/vendor/chart.umd.js', '/favicon.svg', '/icons/icon-192.png'];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(V).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== V).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/')) return;
  e.respondWith(
    fetch(r).then((res) => {
      if (res.ok && (SHELL.includes(u.pathname) || /^\/(img|icons|uploads)\//.test(u.pathname))) { const copy = res.clone(); caches.open(V).then((c) => c.put(r, copy)); }
      return res;
    }).catch(() => caches.match(r).then((m) => m || (r.mode === 'navigate' ? caches.match('/') : Response.error())))
  );
});
