// Seite für den Betrieb ohne Internet ablegen. Neue Fassung: aus dem Netz, sonst aus dem Speicher.
const SPEICHER = 'spieltag-handy'
const DATEIEN = ['./', 'handy.js', 'handy.css', 'archivo.woff2', 'icon.png', 'manifest.webmanifest']

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches
      .open(SPEICHER)
      .then((c) => c.addAll(DATEIEN))
      .then(() => self.skipWaiting())
  )
})
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.registration.scope)) return
  e.respondWith(
    fetch(e.request)
      .then((r) => {
        if (!r.ok) return r
        const kopie = r.clone()
        e.waitUntil(caches.open(SPEICHER).then((c) => c.put(e.request, kopie)))
        return r
      })
      .catch(() =>
        caches.match(e.request, { ignoreSearch: true }).then((r) => r ?? Response.error())
      )
  )
})
