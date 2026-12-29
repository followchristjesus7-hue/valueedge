const CACHE = 'valueedge-v3019-budget';
const FILES = [
  '/valueedge/',
  '/valueedge/index.html',
  '/valueedge/manifest.json',
  '/valueedge/icon.svg',
  '/valueedge/icon-192.png',
  '/valueedge/icon-512.png',
  '/valueedge/live-data.js',
  '/valueedge/logos.js',
  '/valueedge/teams.js',
  '/valueedge/smart-picks.js'
];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.map(k => k !== CACHE ? caches.delete(k) : null))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  e.respondWith(fetch(e.request).catch(() => caches.match(e.request)));
});
