/* 风神考核看板 · Service Worker（PWA，2026-12-25）
 *
 * 目标：把「看板外壳」缓存到本机 —— 弱网/断网也能打开页面壳，
 * 接口数据一律直连后端（不缓存任何 /api 响应，避免看到旧数据/串账号）。
 *
 * 策略：
 *   - 导航请求（HTML）：网络优先（拿到最新 index.html），失败回落缓存壳；
 *   - 静态资源（js/css/png/... 同源 GET）：stale-while-revalidate ——
 *     先用缓存秒开，同时后台更新（app.js?v=xxx 这种带版本号的 URL，
 *     新 index.html 一换就是新 URL，不会卡在旧版）；
 *   - /api/ 及其他跨域请求：完全放行，不拦截、不缓存。
 */
var CACHE = 'fs-shell-v1';
var PRECACHE = [
  './',
  './index.html',
  './style.css',
  './todo.css',
  './export_img.js',
  './html2canvas.min.js',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/maskable-512.png',
  './icons/apple-touch-icon.png',
  './icons/favicon-32.png'
];

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(CACHE).then(function (c) {
      // 单个资源失败不阻塞安装
      return Promise.all(PRECACHE.map(function (u) {
        return c.add(new Request(u, { cache: 'reload' })).catch(function () {});
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) {
        if (k !== CACHE && k.indexOf('fs-') === 0) return caches.delete(k);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url;
  try { url = new URL(req.url); } catch (err) { return; }
  // 跨域（后端直连 / CF 网关其它域名）与接口：不碰
  if (url.origin !== self.location.origin) return;
  if (url.pathname.indexOf('/api/') >= 0) return;

  // 页面导航：网络优先，断网回落缓存壳
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req).then(function (res) {
        if (res && res.ok) {
          var cp = res.clone();
          caches.open(CACHE).then(function (c) { c.put('./index.html', cp); });
        }
        return res;
      }).catch(function () {
        return caches.match('./index.html').then(function (m) {
          return m || caches.match('./') || new Response('离线', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
        });
      })
    );
    return;
  }

  // 静态资源：stale-while-revalidate
  e.respondWith(
    caches.match(req).then(function (hit) {
      var net = fetch(req).then(function (res) {
        if (res && res.ok && res.type === 'basic') {
          var cp = res.clone();
          caches.open(CACHE).then(function (c) { c.put(req, cp); });
        }
        return res;
      }).catch(function () { return hit; });
      return hit || net;
    })
  );
});
