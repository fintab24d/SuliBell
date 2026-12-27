// Egyszerű service worker: az oldal internet nélkül is elindul, online állapotban viszont mindig a legfrissebb verziót adja.
const CACHE = 'sulibell-v6'
const isHtml = res => ((res && res.headers && res.headers.get('content-type')) || '').toLowerCase().includes('text/html')

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE).then(c =>
      fetch('/', { cache: 'no-store' })
        .then(res => (res.ok ? c.put('/', res) : undefined))
        .catch(() => c.addAll(['/']))
    )
  )
  self.skipWaiting()
})
const KEEP_CACHES = new Set([CACHE, 'sulibell-study-files-v1'])
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => !KEEP_CACHES.has(k)).map(k => caches.delete(k)))).then(() => self.clients.claim()))
})
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url)
  if (r.method !== 'GET' || u.origin !== location.origin) return
  if (u.pathname === '/version.json' || /\.apk$/i.test(u.pathname) || u.pathname.startsWith('/extrak-fajlok/') || u.pathname.startsWith('/games/')) return   // version.json, APK, nyomtatható HTML és önálló játékok: a service worker ne nyúljon hozzá
  if (r.mode === 'navigate') {   // oldal: mindig a hálózatról kérjük a friss HTML-t, csak offline használjuk a tároltat
    e.respondWith(
      fetch(r, { cache: 'no-store' })
        .then(res => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put('/', copy)) } return res })
        .catch(() => caches.match('/'))
    )
    return
  }
  // Hash-elt Vite bundle (/assets/*): csak valódi assetet cache-elünk (HTML-t soha!)
  if (/^\/assets\//.test(u.pathname)) {
    e.respondWith(caches.match(r).then(hit => {
      if (hit && hit.ok && !isHtml(hit)) return hit
      if (hit) caches.open(CACHE).then(c => c.delete(r))
      return fetch(r).then(res => {
        if (res.ok && !isHtml(res)) {
          const copy = res.clone()
          caches.open(CACHE).then(c => c.put(r, copy))
        } else {
          // Ha egy régi chunk 404/HTML lett deploy után, töröljük a cache-elt HTML-t is
          caches.open(CACHE).then(c => c.delete('/'))
          if (isHtml(res)) return new Response('', { status: 404, statusText: 'Stale asset' })
        }
        return res
      })
    }))
    return
  }
  // Minden más saját fájl (ikonok, manifest): előbb hálózat, offline esetén cache
  e.respondWith(
    fetch(r, { cache: 'no-cache' })
      .then(res => {
        if (res.ok && !isHtml(res)) {
          const copy = res.clone()
          caches.open(CACHE).then(c => c.put(r, copy))
        }
        return res
      })
      .catch(() => caches.match(r))
  )
})

// Push-értesítések (az admin küldi a Supabase Edge Function-ön át)
self.addEventListener('push', e => {
  let d = {}
  try { d = e.data ? e.data.json() : {} } catch { d = { body: e.data ? e.data.text() : '' } }
  e.waitUntil(self.registration.showNotification(d.title || 'SuliBell', {
    body: d.body || '', icon: '/icon-192.png', badge: '/favicon.png', data: { url: d.url || '/' },
  }))
})
self.addEventListener('notificationclick', e => {
  e.notification.close()
  const url = (e.notification.data && e.notification.data.url) || '/'
  e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    for (const c of list) if ('focus' in c) { if ('navigate' in c) c.navigate(url); return c.focus() }
    return clients.openWindow(url)
  }))
})
