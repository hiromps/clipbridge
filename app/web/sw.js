/* ClipBridge Service Worker — iPhone 用画面の「殻」だけをキャッシュする。
 *
 * 目的: ハブにしている PC の電源が落ちていても、ホーム画面のアイコンから画面を開いて
 * 別の PC に切り替えられるようにする。API（/api/*）や PC 用画面（/pc）は一切触らない。
 * サーバーが __VERSION__ を実際の版に置き換えて配るので、版が変わるとキャッシュも入れ替わる。
 */
const VERSION = '__VERSION__';
const CACHE = 'clipbridge-shell-pwa2-' + VERSION;
const SHELL = ['/', '/style.css', '/nav.js', '/app.js', '/vendor/qrcode.js', '/img/flow-overview.webp', '/img/add-to-home.webp', '/img/shortcut-setup.webp', '/img/done.webp', '/icon-180.png', '/icon-512.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith('clipbridge-shell-') && key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  const isIndex = url.pathname === '/';
  if (!isIndex && !SHELL.includes(url.pathname)) return; // /pc, /api, manifest などは素通し

  // QR とペアリング結果は必ずサーバーへ。個別の manifest を含む HTML は保存しない。
  if (isIndex && (url.searchParams.has('code') || url.searchParams.has('pair'))) return;
  const cacheKey = url.pathname;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(cacheKey);
    // ハブがオフラインでも起動を待たせない。更新は新しい SW の install で一式取得。
    if (cached) return cached;
    return fetch(request);
  })());
});
