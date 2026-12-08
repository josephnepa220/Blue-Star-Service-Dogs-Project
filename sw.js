// Service worker: lets the app open without internet after the first visit.
// The published site (BUILD set by tools/build-site.mjs) opens from the whole
// version saved on the device, and each publish arrives whole as a new worker,
// after which open apps say "A new version is ready". A local copy (BUILD
// 'dev') asks the network first, so edits show up at once, and keeps the
// newest copy for offline use. Bump CACHE when the file list changes.
const CACHE = 'sdc-v10';
const BUILD = 'dev';
// The address is part of the name, so two copies of Blue Star on one web
// address (say, a test copy next to the real one) never clear each other's.
const CACHE_NAME = `${CACHE}-${BUILD}:${self.registration.scope}`;
// Filled in by tools/build-site.mjs for a published version: the fingerprint
// of each file below. A file from another version (say, from a publish that
// lands while this one downloads) then stops the download, so a device only
// ever saves whole versions, and the browser tries again at its next check.
/** @type {Record<string, string>} */
const FILES = {};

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
  'src/boot.js',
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
  'src/ui/embedded.js',
  'src/ui/forms.js',
  'src/ui/importFlow.js',
  'src/ui/icons.js',
  'src/ui/install.js',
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
    // cache: 'reload' skips the browser's own short-term cache, so an update
    // never mixes new files with copies from a few minutes earlier, and the
    // fingerprints keep out files from any other version.
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(SHELL.map((url) => new Request(url, { cache: 'reload', integrity: FILES[url] || '' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      // Only this copy's old versions (and copies from before 1.5, whose
      // names have no address). Other sites on a shared address keep theirs.
      .then((keys) => Promise.all(keys
        .filter((k) => k !== CACHE_NAME && k.startsWith('sdc-') && (k.endsWith(`:${self.registration.scope}`) || !k.includes(':')))
        .map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

/**
 * The same response, marked so the browser asks this worker again next time
 * instead of reusing a copy it kept in memory (which could be an old version).
 * @param {Response} res
 */
function reuseNever(res) {
  const headers = new Headers(res.headers);
  headers.set('Cache-Control', 'no-cache');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

/** The copy of a file saved on this device, if there is one. @param {Request} req */
async function fromDevice(req) {
  const cached = (await caches.match(req, { ignoreSearch: true }))
    || (req.mode === 'navigate' ? await caches.match('index.html') : undefined);
  return cached ? reuseNever(cached) : undefined;
}

// The page asks which version this worker serves, to tell whether an update
// that just took over is newer than the page itself.
self.addEventListener('message', (event) => {
  if (event.data === 'blue-star-build' && event.ports[0]) event.ports[0].postMessage(BUILD);
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // never touch linked videos or other sites
  if (url.pathname.includes('/tests/') || url.pathname.includes('/docs/')) return;

  event.respondWith((async () => {
    // Published: answer from this worker's own saved version, so the app never
    // runs a mix of old and new files (say, on weak Wi-Fi right after a
    // publish). The new version is downloaded whole in the background.
    if (BUILD !== 'dev') {
      const own = await caches.open(CACHE_NAME);
      const saved = (await own.match(req, { ignoreSearch: true }))
        || (req.mode === 'navigate' ? await own.match('index.html') : undefined);
      if (saved) return reuseNever(saved);
    }
    let res;
    try {
      // Ask the web host whether each file changed; that downloads nothing
      // when it has not. Hosts such as GitHub Pages let browsers reuse files
      // for ten minutes, which right after an update could mix old and new
      // files and stop the app from starting.
      res = await fetch(req, { cache: 'no-cache' });
    } catch (err) {
      const saved = await fromDevice(req);
      if (saved) return saved;
      throw err;
    }
    if (res.status === 200 && res.type === 'basic') {
      const cache = await caches.open(CACHE_NAME);
      // A published version keeps exactly the files its worker installed, so
      // the copy on the device is always one whole version, even after a
      // load that lost its connection halfway. The next version arrives
      // whole, with its own worker. A local copy (BUILD 'dev') keeps the
      // newest of each file instead.
      if (BUILD === 'dev' || !(await cache.match(req, { ignoreSearch: true }))) {
        cache.put(req, res.clone()).catch(() => {});
      }
      return reuseNever(res);
    }
    // The host answered with an error (the site is down, turned off, or has
    // moved): open the copy on this device, so its information can still be
    // used and exported.
    if (res.status === 404 || res.status >= 500) return (await fromDevice(req)) || res;
    // A request to this site that came back redirected, or from another site,
    // means the site has moved (say, to a new address): keep opening the copy
    // on this device, where its information is.
    if (res.type !== 'basic') return (await fromDevice(req)) || res;
    return res;
  })());
});
