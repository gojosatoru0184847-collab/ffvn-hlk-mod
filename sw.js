/* FFVN Shader Maker - service worker: dung offline + tu cap nhat */
const CACHE = 'hlk-shader-maker-v4';
const FILES = [
  './index.html', './style.css', './app.js', './character.js', './preview.js', './data.js',
  './mod_maker.html', './mod_maker.js', './mod_maker_core.js', './mod_maker_test.js',
  './dinh_vi.html', './dinh_vi_chitiet.html', './gloo_anh_that.html', './gloo_anh_that_chitiet.html', './mods.html',
  './manifest.webmanifest', './icon-192.png', './icon-512.png',
];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
function isHtml(req) {
  return req.mode === 'navigate' || (req.headers.get('accept') || '').indexOf('text/html') >= 0;
}
function put(req, res) {
  const copy = res.clone();
  caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
  return res;
}
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  if (isHtml(req)) {
    // network-first: luon lay ban moi, offline thi dung cache
    e.respondWith(
      fetch(req).then((res) => put(req, res)).catch(() =>
        caches.match(req, { ignoreSearch: true }).then((r) => r || caches.match('./index.html'))
      )
    );
  } else {
    // static: cache-first, nen co thi tai va cap nhat cache
    e.respondWith(
      caches.match(req, { ignoreSearch: true }).then((r) =>
        r || fetch(req).then((res) => put(req, res)).catch(() => caches.match('./index.html'))
      )
    );
  }
});
