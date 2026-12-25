/* TIKAMA Service Worker v4.5.0
 * Security & correctness rule:
 *   /api/*, /install/*, /uploads/*, payment & checkout endpoints are STRICT NETWORK-ONLY.
 *   Never cache or serve stale ticket, seat, order, auth, or payment status.
 */
const CACHE_NAME = 'tikama-static-v450';
const STATIC_ASSETS = [
  '/',
  '/manifest.webmanifest',
  '/icon.svg',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/apple-touch-icon.png',
];

const BYPASS_PREFIXES = [
  '/api/',
  '/api',
  '/install/',
  '/install',
  '/uploads/',
  '/payment',
  '/checkout',
  '/salers',
  '/scanner',
];

const OFFLINE_HTML = `<!doctype html>
<html lang="fa" dir="rtl">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>آفلاین | تیکاما</title>
  <style>
    body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#090B10;color:#F4F6FA;font-family:Vazirmatn,Tahoma,sans-serif;padding:24px;text-align:center}
    .card{max-width:420px;background:#121620;border:1px solid rgba(255,255,255,.1);border-radius:24px;padding:32px}
    h1{font-size:20px;margin:0 0 12px}
    p{font-size:14px;color:#9CA3AF;line-height:1.9;margin:0 0 20px}
    button{background:#3B6BFF;color:#fff;border:0;border-radius:12px;padding:12px 24px;font-size:14px;font-weight:700;cursor:pointer}
  </style>
</head>
<body>
  <div class="card">
    <h1>اتصال اینترنت برقرار نیست</h1>
    <p>برای مشاهده وضعیت واقعی بلیت‌ها، ظرفیت سانس‌ها و ثبت سفارش در تیکاما نیاز به اتصال اینترنت است. پس از برقراری ارتباط، دوباره تلاش کنید.</p>
    <button onclick="location.reload()">تلاش مجدد</button>
  </div>
</body>
</html>`;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(STATIC_ASSETS))
      .catch(() => {})
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function shouldBypass(url) {
  if (url.origin !== self.location.origin) return true;
  const p = url.pathname;
  return BYPASS_PREFIXES.some((prefix) => p === prefix || p.startsWith(prefix));
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  let url;
  try {
    url = new URL(req.url);
  } catch {
    return;
  }

  // Strict network-only bypass for dynamic/sensitive/API/ticket/payment routes
  if (shouldBypass(url)) {
    return;
  }

  // SPA navigation: network-first, fallback to cached shell or offline RTL page
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('/', copy)).catch(() => {});
          }
          return res;
        })
        .catch(async () => {
          const cached = await caches.match('/');
          return cached || new Response(OFFLINE_HTML, { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
        })
    );
    return;
  }

  // Static hashed assets, icons, CSS, JS: cache-first
  if (
    url.pathname.startsWith('/assets/') ||
    /\.(?:png|jpg|jpeg|webp|svg|ico|woff2?|css|js|webmanifest)$/i.test(url.pathname)
  ) {
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) return cached;
        return fetch(req)
          .then((res) => {
            if (res && res.ok && res.type === 'basic') {
              const copy = res.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
            }
            return res;
          })
          .catch(() => cached || Response.error());
      })
    );
  }
});

// Web Push Notification display
self.addEventListener('push', (event) => {
  let payload = {
    title: 'تیکاما',
    body: 'اعلان جدیدی برای شما ثبت شده است.',
    url: '/account?tab=notifications',
  };
  try {
    if (event.data) {
      const parsed = event.data.json();
      if (parsed && typeof parsed === 'object') {
        payload = { ...payload, ...parsed };
      }
    }
  } catch {
    try {
      if (event.data) payload.body = event.data.text();
    } catch {
      // keep default
    }
  }

  event.waitUntil(
    self.registration.showNotification(String(payload.title || 'تیکاما'), {
      body: String(payload.body || ''),
      icon: '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
      dir: 'rtl',
      lang: 'fa-IR',
      data: { url: String(payload.url || '/') },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = String(event.notification.data?.url || '/');
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ('focus' in client) {
          client.navigate(targetUrl).catch(() => {});
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
    })
  );
});
