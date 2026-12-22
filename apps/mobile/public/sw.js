const CACHE_NAME = 'labbayk-static-v6';
const APP_SHELL = new URL('/', self.location.origin).href;
const STATIC_DESTINATIONS = new Set(['script', 'style', 'font', 'image', 'manifest']);
const SUPABASE_PATH = /^\/(?:auth|rest|storage|functions|realtime)\/v1(?:\/|$)/;

async function cacheSameOriginAsset(cache, value) {
  const url = new URL(value, APP_SHELL);
  if (url.origin !== self.location.origin || SUPABASE_PATH.test(url.pathname)) return;
  try {
    const response = await fetch(url.href, { credentials: 'omit' });
    if (response.ok && response.type === 'basic') await cache.put(url.href, response);
  } catch {
    // The app shell can still install if an optional asset is unavailable.
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    const response = await fetch(APP_SHELL, { cache: 'reload', credentials: 'omit' });
    if (!response.ok) throw new Error('Could not cache the LABBAYK app shell.');
    const html = await response.clone().text();
    await cache.put(APP_SHELL, response);

    const assets = new Set([...html.matchAll(/(?:src|href)=["']([^"']+)["']/g)].map((match) => match[1]));
    // Let iOS request only the launch image matching this screen.
    await Promise.all([...assets].filter(asset => !asset.startsWith('/launch/')).map((asset) => cacheSameOriginAsset(cache, asset)));

    const manifestUrl = [...assets].find((asset) => new URL(asset, APP_SHELL).pathname.endsWith('/manifest.json'));
    if (manifestUrl) {
      const manifestResponse = await cache.match(new URL(manifestUrl, APP_SHELL).href);
      if (manifestResponse) {
        try {
          const manifest = await manifestResponse.json();
          await Promise.all((manifest.icons ?? []).map((icon) => cacheSameOriginAsset(cache, icon.src)));
        } catch {
          // A malformed optional manifest does not prevent the app from opening.
        }
      }
    }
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
    // Give fresh HTML a short head start, then open the saved home page on slow networks.
    if (url.href === APP_SHELL) {
      const cache = caches.open(CACHE_NAME);
      const saved = cache.then(c => c.match(APP_SHELL)).catch(() => undefined);
      const fresh = fetch(request, { cache: 'no-cache' });
      event.waitUntil(fresh.then(response => {
        if (response.ok && response.type === 'basic' && !response.redirected) {
          const copy = response.clone();
          return cache.then(c => c.put(APP_SHELL, copy));
        }
      }).catch(() => undefined));
      event.respondWith((async () => {
        const early = await Promise.race([
          fresh.catch(() => undefined),
          new Promise(resolve => setTimeout(resolve, 350)),
        ]);
        if (early?.ok) return early;
        return (await saved) ?? early ?? fresh.catch(() => new Response('لَبّيك يحتاج اتصالاً أولياً لتحميل التطبيق.', {
          status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        }));
      })());
      return;
    }
    event.respondWith((async () => {
      try {
        const response = await fetch(request);
        if (response.ok && url.origin === self.location.origin && url.pathname === '/') {
          const cache = await caches.open(CACHE_NAME);
          await cache.put(APP_SHELL, response.clone());
        }
        return response;
      } catch {
        return (await caches.match(APP_SHELL)) ?? new Response('لَبّيك يحتاج اتصالاً أولياً لتحميل التطبيق.', {
          status: 503,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        });
      }
    })());
    return;
  }

  if (!STATIC_DESTINATIONS.has(request.destination)) return;
  event.respondWith((async () => {
    const cached = await caches.match(request);
    if (cached) return cached;
    const response = await fetch(request);
    if (response.ok && response.type === 'basic') {
      const cache = await caches.open(CACHE_NAME);
      await cache.put(request, response.clone());
    }
    return response;
  })());
});
