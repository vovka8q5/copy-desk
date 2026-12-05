// STEP 10: caches ONLY the shell (html, css, js, icons) so the app opens with no network and shows the last numbers (kept in localStorage).
// Never caches /api or the published data (d/...). Push handling: STEP 11 sends; here the notification is shown and tapping opens the app.
const SHELL = 'shell-v3', FILES = ['./', 'index.html', 'app.css', 'app.js', 'chart.js', 'manifest.json', 'icons/icon-192.png', 'icons/icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(SHELL).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== SHELL).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.includes('/api/') || /\/d\/[^/]+\//.test(u.pathname)) return;   // network only: data is never cached
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const c = r.clone(); caches.open(SHELL).then(ch => ch.put(e.request, c)); } return r; }).catch(() => caches.match(e.request, {ignoreSearch: true}).then(m => m || caches.match('index.html'))));
});
self.addEventListener('push', e => {
  let d = {title: 'Grok Bot · now', body: ''}; try { if (e.data) d = Object.assign(d, e.data.json()); } catch (x) {}
  const acts = d.url ? [{action: 'fomo', title: 'Open on FOMO'}] : [];
  e.waitUntil(self.registration.showNotification(d.title, {body: d.body, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', tag: d.tag, actions: acts, data: {url: d.url || null, app: d.app || '#/bell'}}));
});
self.addEventListener('notificationclick', e => {
  e.notification.close(); const d = e.notification.data || {};
  e.waitUntil((async () => {
    if (e.action === 'fomo' && d.url) return self.clients.openWindow(d.url);          // the FOMO button (url from links.py)
    const base = self.registration.scope, all = await self.clients.matchAll({type: 'window', includeUncontrolled: true});
    for (const c of all) if (c.url.startsWith(base)) { await c.navigate(base + (d.app || '#/bell')); return c.focus(); }
    return self.clients.openWindow(base + (d.app || '#/bell'));
  })());
});
