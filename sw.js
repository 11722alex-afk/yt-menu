// 版號改了，手機就會換新版
const VERSION = 'yt-menu-v1.10.5';
const SHELL = ['./', 'index.html', 'style.css', 'app.js', 'manifest.json', 'icons/icon-192.png', 'icons/icon-512.png'];
const THUMBS = 'yt-menu-thumbs';

self.addEventListener('install', e => {
  self.skipWaiting();
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION && k !== THUMBS).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (url.hostname === 'i.ytimg.com') { // 縮圖離線也看得到
    e.respondWith(caches.open(THUMBS).then(c => c.match(e.request).then(r => r || fetch(e.request).then(res => { c.put(e.request, res.clone()); return res; }))));
    return;
  }
  if (url.origin !== location.origin) return;
  if (e.request.mode === 'navigate') { // 分享進來的網址帶參數，一律給主頁
    e.respondWith(fetch(e.request, { cache: 'no-cache' }).catch(() => caches.match('index.html')));
    return;
  }
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(res => { // 每次跟伺服器確認，改版不會卡在舊檔
    if (res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(e.request, copy)); }
    return res;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
