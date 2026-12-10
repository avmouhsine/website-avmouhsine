// sw.js — يجعل التطبيق يفتح بلا إنترنت إطلاقًا.
// يخزّن ملفات التطبيق نفسها فقط. البيانات لا تمرّ من هنا أبدًا —
// هي داخل IndexedDB على الجهاز ولا تُرسل لأي خادم.

const CACHE = 'maktab-v254';

const SHELL = [
  './',
  './index.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-512.png',
];

// موارد خارجية (خطوط + مكتبة الرسوم) — تُخزَّن إن نجح تحميلها، ويُتجاهل فشلها
const EXTERNAL = [
  'https://cdnjs.cloudflare.com/ajax/libs/Chart.js/4.4.0/chart.umd.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js',
  'https://fonts.googleapis.com/css2?family=Amiri:wght@400;700&family=IBM+Plex+Sans+Arabic:wght@400;500;600;700&family=Noto+Kufi+Arabic:wght@500;600;700&family=Tajawal:wght@400;500;700&display=swap',
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(SHELL);
    await Promise.all(
      EXTERNAL.map((url) => cache.add(url).catch(() => {}))
    );
    self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== CACHE && k !== 'share-inbox').map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  // v238: استقبال ملف مشارَك من واتساب (Web Share Target) — يُحفظ محليًا ثم يُدمج داخل التطبيق بعد فتح القفل
  if (req.method === 'POST' && new URL(req.url).pathname.endsWith('/share-target')) {
    event.respondWith((async () => {
      try {
        const form = await req.formData();
        const file = form.getAll('file').find((f) => f && typeof f === 'object' && f.size) || null;
        if (file) {
          const cache = await caches.open('share-inbox');
          await cache.put('./__shared-file', new Response(file, { headers: { 'Content-Type': file.type || 'application/pdf', 'X-File-Name': encodeURIComponent(file.name || 'مزامنة.pdf') } }));
        }
      } catch (e) {}
      return Response.redirect('./index.html?shared=1', 303);
    })());
    return;
  }
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // Google Drive وتسجيل الدخول: تمرّ مباشرة بلا تخزين (بيانات حيّة وتصاريح خاصة)
  if (url.hostname === 'accounts.google.com' ||
      (url.hostname.endsWith('googleapis.com') && url.hostname !== 'fonts.googleapis.com')) return;
  // GitHub (نشر البوابة) وكل طلب يطلب صراحة عدم التخزين: يمرّ مباشرة إلى الشبكة
  if (url.hostname === 'api.github.com' || req.cache === 'no-store') return;
  const isShell = url.origin === self.location.origin &&
    (req.mode === 'navigate' || /\/(index\.html|manifest\.json)$|\/$/.test(url.pathname));

  // ملفات التطبيق: جرّب الشبكة أولاً حتى يصل كل تحديث فورًا،
  // وارجع للنسخة المخزّنة إن لم يوجد إنترنت.
  if (isShell) {
    event.respondWith((async () => {
      try {
        // no-cache: يتحقق دائمًا من الخادم فلا يبقى الإصدار القديم عالقًا في ذاكرة المتصفح
        const fresh = await fetch(req.mode === 'navigate' ? new Request(req.url, { cache:'no-cache', credentials:'same-origin' }) : new Request(req, { cache:'no-cache' }));
        if (fresh && fresh.ok) {
          const cache = await caches.open(CACHE);
          cache.put(req, fresh.clone());
          return fresh;
        }
        throw new Error('bad response');
      } catch (err) {
        const cached = await caches.match(req) || await caches.match('./index.html');
        if (cached) return cached;
        throw err;
      }
    })());
    return;
  }

  event.respondWith((async () => {
    const cached = await caches.match(req, { ignoreSearch: false });
    if (cached) {
      // حدّث النسخة في الخلفية إن توفّر إنترنت
      fetch(req).then((res) => {
        if (res && (res.ok || res.type === 'opaque')) {
          caches.open(CACHE).then((c) => c.put(req, res.clone()));
        }
      }).catch(() => {});
      return cached;
    }

    try {
      const res = await fetch(req);
      if (res && (res.ok || res.type === 'opaque')) {
        const cache = await caches.open(CACHE);
        cache.put(req, res.clone());
      }
      return res;
    } catch (err) {
      // بلا إنترنت وغير مخزَّن: أعِد التطبيق نفسه للتنقّل الداخلي
      if (req.mode === 'navigate') {
        const fallback = await caches.match('./index.html');
        if (fallback) return fallback;
      }
      throw err;
    }
  })());
});

// إشعار تذكير الجلسات: الضغط عليه يفتح التطبيق
self.addEventListener('notificationclick', e=>{
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type:'window', includeUncontrolled:true }).then(list=>{
    for(const c of list){ if('focus' in c) return c.focus(); }
    return self.clients.openWindow ? self.clients.openWindow('./') : null;
  }));
});
