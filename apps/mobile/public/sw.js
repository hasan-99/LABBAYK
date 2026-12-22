const CACHE_NAME = 'labbayk-static-v6';
const APP_SHELL = new URL('/', self.location.origin).href;
const STATIC_DESTINATIONS = new Set(['script', 'style', 'font', 'image', 'manifest']);
const SUPABASE_PATH = /^\/(?:auth|rest|storage|functions|realtime)\/v1(?:\/|$)/;

// Only replace the cached document once its versioned scripts are ready.
async function refreshHome(response) {
  if (!response.ok || response.redirected || response.type !== 'basic') return;
  const cache = await caches.open(CACHE_NAME);
  const html = await response.clone().text();
  const scripts = new Set([...html.matchAll(/<script[^>]+src=["'](\/_expo\/static\/js\/[^"']+\.js)["']/g)].map(m => m[1]));
  if (!scripts.size) return;
  await Promise.all([...scripts].map(async path => {
    if (await cache.match(path)) return;
    const asset = await fetch(path, { cache: 'force-cache' });
    if (!asset.ok || !asset.headers.get('content-type')?.includes('javascript')) throw Error('Missing app script');
    await cache.put(path, asset);
  }));
  await cache.put(APP_SHELL, response);
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    // Reuse cached assets across updates. No need to fetch every icon and font on install.
    await refreshHome(await fetch(APP_SHELL, { cache: 'no-cache' }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((name) => name.startsWith('labbayk-static-') && name !== CACHE_NAME)
      .map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('push', (event) => {
  event.waitUntil((async () => {
    let payload = {};
    try { payload = event.data?.json() ?? {}; } catch { payload = { body: event.data?.text() ?? '' }; }
    const orderId = typeof payload.orderId === 'string' ? payload.orderId : '';
    await self.registration.showNotification(payload.title || 'تحديث جديد من لَبّيك', {
      body: payload.body || 'في تحديث جديد على طلبك.',
      icon: '/labbayk-app-icon.png',
      badge: '/labbayk-app-icon.png',
      tag: orderId ? `order-${orderId}` : 'labbayk-update',
      data: { url: orderId ? `/?openOrder=${encodeURIComponent(orderId)}` : '/' },
      dir: 'rtl',
      lang: 'ar',
    });
  })());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || '/', self.location.origin).href;
  event.waitUntil((async () => {
    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of clients) {
      if (new URL(client.url).origin === self.location.origin) {
        await client.navigate(target);
        return client.focus();
      }
    }
    return self.clients.openWindow(target);
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin || SUPABASE_PATH.test(url.pathname)) return;

  if (request.mode === 'navigate') {
    if (url.href === APP_SHELL) {
      // Open the last complete release immediately. Prepare the next one in the background.
      const saved = caches.open(CACHE_NAME).then(c => c.match(APP_SHELL)).catch(() => undefined);
      const fresh = fetch(request, { cache: 'no-cache' });
      event.waitUntil(fresh.then(r => refreshHome(r.clone())).catch(() => undefined));
      event.respondWith(saved.then(page => page ?? fresh.catch(() => new Response('لَبّيك يحتاج اتصالاً أولياً لتحميل التطبيق.', {
        status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      }))));
    } else {
      event.respondWith(fetch(request).catch(async () => (await caches.match(APP_SHELL)) ?? Response.error()));
    }
    return;
  }

  if (!STATIC_DESTINATIONS.has(request.destination)) return;
  event.respondWith((async () => {
    const cached = await caches.match(request).catch(() => undefined);
    if (cached) return cached;
    const response = await fetch(request);
    if (response.ok && response.type === 'basic') {
      const cache = await caches.open(CACHE_NAME);
      await cache.put(request, response.clone()).catch(() => undefined);
    }
    return response;
  })());
});
