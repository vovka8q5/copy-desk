// Minimal service worker: caches the shell, never caches /api. Push handling arrives in STEP 11.
const SHELL = ['./', 'app.css', 'app.js', 'chart.js', 'manifest.json'];
self.addEventListener('install', e => e.waitUntil(caches.open('shell-v1').then(c => c.addAll(SHELL))));
self.addEventListener('fetch', e => {
  if (new URL(e.request.url).pathname.includes('/api/')) return;
  e.respondWith(fetch(e.request).catch(() => caches.match(e.request)));
});
self.addEventListener('push', e => {
  const d = e.data ? e.data.json() : {title: 'Copy Desk', body: ''};
  e.waitUntil(self.registration.showNotification(d.title, {body: d.body, icon: 'icons/icon-192.png'}));
});
