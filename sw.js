/* FFVN Shader Maker - service worker: cache toan bo tool de dung offline */
const CACHE = 'hlk-shader-maker-v1';
const FILES = [
  './index.html', './style.css', './app.js', './character.js', './preview.js', './data.js',
  './mod_maker.html', './mod_maker.js', './mod_maker_core.js', './mod_maker_test.js',
  './dinh_vi.html', './gloo_anh_that.html', './mods.html',
  './manifest.webmanifest', './icon-192.png', './icon-512.png',
];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then((r) =>
      r || fetch(e.request).then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {});
        return res;
      }).catch(() => caches.match('./index.html'))
    )
  );
});
