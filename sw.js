// Samlerbasen – service worker (gjør at appen kan installeres på hjemskjermen).
// Henter alltid nyeste versjon fra nettet først; bruker lagret kopi bare når du er uten nett.
// Data (Supabase), bilder og /api/-kall går rett til nettet og lagres ikke her.
const CACHE = 'samlerbasen-v1';
const SKALL = ['./', './index.html', './manifest.webmanifest', './ikon-192.png', './ikon-512.png', './apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SKALL)).catch(() => {}));
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n !== CACHE).map(n => caches.delete(n)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  e.respondWith(
    fetch(req).then(svar => {
      if (svar && svar.ok) { const kopi = svar.clone(); caches.open(CACHE).then(c => c.put(req, kopi)); }
      return svar;
    }).catch(() => caches.match(req).then(t => t || (req.mode === 'navigate' ? caches.match('./index.html') : undefined)))
  );
});
