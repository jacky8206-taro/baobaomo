/**
 * 《爆爆膜 Online》Service Worker（sw.js）
 * 離線快取核心程式、50 張角色姿勢圖與 4 首 BGM，確保加入主畫面後秒開、流暢且離線可玩單機模式。
 * 外部網域（如 PeerJS 信令伺服器）一律直接走網路，不經快取攔截。
 */
'use strict';

var CACHE_NAME = 'bbm-online-v1';

var CHAR_IDS = [
  'bucuchi', 'shuxi', 'lvyou', 'toogu', 'jianshen',
  'paohui', 'chuli', 'xingxiao', 'shanhou', 'wunao'
];
var POSES = ['down', 'up', 'side', 'wrap', 'out'];

var CORE_ASSETS = [
  './',
  'index.html',
  'style.css',
  'manifest.webmanifest',
  'icon-180.png',
  'icon-192.png',
  'icon-512.png',
  'peerjs.min.js',
  'data.js',
  'engine.js',
  'ai.js',
  'input.js',
  'audio.js',
  'render.js',
  'net.js',
  'app.js',
  'pwa.js',
  'assets/bgm_title.m4a',
  'assets/bgm_room.m4a',
  'assets/bgm_village.m4a',
  'assets/bgm_pirate.m4a'
];

CHAR_IDS.forEach(function (id) {
  POSES.forEach(function (pose) {
    CORE_ASSETS.push('assets/chr_' + id + '_' + pose + '.png');
  });
});

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME).then(function (cache) {
      return Promise.all(
        CORE_ASSETS.map(function (url) {
          return cache.add(url).catch(function () {
            // 個別素材若暫時缺漏不阻斷安裝
          });
        })
      );
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(
        keys.map(function (key) {
          if (key !== CACHE_NAME) {
            return caches.delete(key);
          }
          return null;
        })
      );
    }).then(function () {
      return self.clients.claim();
    })
  );
});

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;

  var url = new URL(req.url);
  // 跨網域請求（例如 PeerJS 連線）直接走網路
  if (url.origin !== self.location.origin) return;

  // HTML 頁面與 JS/CSS 採 Network-First，確保更新上線能即時生效，離線則退回快取
  var isCoreCode =
    req.mode === 'navigate' ||
    url.pathname.endsWith('.html') ||
    url.pathname.endsWith('.js') ||
    url.pathname.endsWith('.css');

  if (isCoreCode) {
    event.respondWith(
      fetch(req).then(function (res) {
        if (res && res.ok) {
          var copy = res.clone();
          caches.open(CACHE_NAME).then(function (cache) {
            cache.put(req, copy).catch(function () {});
          });
        }
        return res;
      }).catch(function () {
        return caches.match(req, { ignoreSearch: true }).then(function (cached) {
          return cached || caches.match('index.html');
        });
      })
    );
    return;
  }

  // 圖片與音檔採 Cache-First，秒開不卡頓
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then(function (cached) {
      if (cached) return cached;
      return fetch(req).then(function (res) {
        if (res && res.ok) {
          var copy = res.clone();
          caches.open(CACHE_NAME).then(function (cache) {
            cache.put(req, copy).catch(function () {});
          });
        }
        return res;
      });
    })
  );
});
