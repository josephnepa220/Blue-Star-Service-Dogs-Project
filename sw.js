// Service worker: lets the app open without internet after the first visit.
// Network first (so updates appear right away), cached copy when offline.
// Bump CACHE when the file list changes.
const CACHE = 'sdc-v9-2';

const SHELL = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/app.css',
  'assets/icon.svg',
  'assets/icon-180.png',
  'assets/icon-192.png',
  'assets/icon-512.png',
  'assets/icon-maskable-512.png',
  'assets/fonts/geist-latin.woff2',
  'assets/fonts/geist-latin-ext.woff2',
  'src/main.js',
  'src/content/seed.json',
  'src/content/blue-star.json',
  'src/data/accounts.js',
  'src/data/backup.js',
  'src/data/db.js',
  'src/data/demo.js',
  'src/data/guard.js',
  'src/data/policy.js',
  'src/data/repo.js',
  'src/data/seed.js',
  'src/lib/clock.js',
  'src/lib/crypto.js',
  'src/lib/dates.js',
  'src/lib/dom.js',
  'src/lib/email.js',
  'src/lib/ids.js',
  'src/lib/levels.js',
  'src/lib/prevention.js',
  'src/lib/recurrence.js',
  'src/lib/validate.js',
  'src/lib/video.js',
  'src/ui/common.js',
  'src/ui/countDialog.js',
  'src/ui/dialog.js',
  'src/ui/display.js',
  'src/ui/forms.js',
  'src/ui/importFlow.js',
  'src/ui/icons.js',
  'src/ui/library.js',
  'src/ui/levels.js',
  'src/ui/pickers.js',
  'src/ui/router.js',
  'src/ui/shell.js',
  'src/ui/taskRow.js',
  'src/ui/toast.js',
  'src/ui/videoPlayer.js',
  'src/ui/views/calendar.js',
  'src/ui/views/commandDetail.js',
  'src/ui/views/commandForm.js',
  'src/ui/views/dashboard.js',
  'src/ui/views/dogForm.js',
  'src/ui/views/homework.js',
  'src/ui/views/login.js',
  'src/ui/views/manual.js',
  'src/ui/views/people.js',
  'src/ui/views/profile.js',
  'src/ui/views/progress.js',
  'src/ui/views/settings.js',
  'src/ui/views/standardTasks.js',
  'src/ui/views/taskDetail.js',
  'src/ui/views/taskForm.js',
  'src/ui/views/training.js',
  'src/ui/views/welcome.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // never touch linked videos or other sites
  if (url.pathname.includes('/tests/') || url.pathname.includes('/docs/')) return;

  event.respondWith((async () => {
    try {
      const res = await fetch(req);
      if (res.ok && res.type === 'basic') {
        const cache = await caches.open(CACHE);
        cache.put(req, res.clone());
      }
      return res;
    } catch (err) {
      const cached = await caches.match(req, { ignoreSearch: true });
      if (cached) return cached;
      if (req.mode === 'navigate') {
        const shell = await caches.match('index.html');
        if (shell) return shell;
      }
      throw err;
    }
  })());
});
