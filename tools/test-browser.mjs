#!/usr/bin/env node
// Runs Blue Star's tests in a headless browser, then checks that the public
// site (as tools/build-site.mjs builds it) installs as an app from a GitHub
// Pages style address, works offline, and shows "A new version is ready" after
// an update, also when a publish lands mid-download or cannot start. GitHub
// runs this before every publish; it also runs on any computer:
//
//   npm install --no-save playwright@1.63.0
//   npx playwright install chromium
//   node tools/test-browser.mjs                   everything
//   node tools/test-browser.mjs --install-only    only the website checks
//
// Exit code 0 = all passed.
import { chromium } from 'playwright';
import http from 'node:http';
import { readFileSync, writeFileSync, statSync, mkdtempSync, rmSync } from 'node:fs';
import { join, resolve, dirname, extname, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const installOnly = process.argv.includes('--install-only');
const SITE_PATH = '/Blue-Star-Service-Dogs-Project/';
// A second copy on the same web address, as when one GitHub account publishes
// two Pages sites (say, a test copy next to the real one).
const SECOND_PATH = '/second-copy/';

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.ico': 'image/x-icon',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.txt': 'text/plain; charset=utf-8', '.md': 'text/markdown; charset=utf-8',
};

/**
 * Serves a folder at one or more paths, like a static web host. With
 * pagesCache, it answers like GitHub Pages: browsers may reuse a file for ten
 * minutes (max-age=600), and ask with its ETag whether it changed. host.down
 * makes every answer that error (503, or 404 as for a site turned off), and
 * host.drop cuts the connection for those files, like weak Wi-Fi,
 * host.move sends everything under the first path to another one, as after
 * a move, and host.hold holds back one file until told to send it, like a
 * slow download.
 * @typedef {{down: number, drop: Set<string>, move?: string, hold?: {path: string, seen: (v?: any) => void, until: Promise<void>}|null}} Host
 * @param {string} dir @param {string[]} bases
 * @param {{pagesCache?: boolean, host?: Host}} [o]
 */
function serve(dir, bases, { pagesCache = false, host = { down: 0, drop: new Set() } } = {}) {
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://localhost');
    let path = decodeURIComponent(url.pathname);
    if (host.down) { res.writeHead(host.down, { 'Content-Type': 'text/html' }).end('<h1>Site not found</h1>'); return; }
    if (host.move && path.startsWith(bases[0])) { res.writeHead(301, { Location: host.move + path.slice(bases[0].length) }).end(); return; }
    const base = bases.find((b) => path.startsWith(b));
    if (!base) { res.writeHead(404).end('Not found'); return; }
    path = path.slice(base.length);
    if (host.drop.has(path)) { req.socket.destroy(); return; }
    const hold = host.hold;
    if (hold && hold.path === path) { hold.seen(); await hold.until; }
    if (path === '' || path.endsWith('/')) path += 'index.html';
    const file = resolve(dir, path);
    if (file !== dir && !file.startsWith(dir + sep)) { res.writeHead(403).end(); return; }
    try {
      if (!statSync(file).isFile()) throw new Error('not a file');
      const body = readFileSync(file);
      const etag = `"${createHash('sha1').update(body).digest('hex')}"`;
      const headers = {
        'Content-Type': MIME[extname(file).toLowerCase()] || 'application/octet-stream',
        'Cache-Control': pagesCache ? 'max-age=600' : 'no-cache',
        ETag: etag,
        'X-Content-Type-Options': 'nosniff',
        // GitHub Pages sends this on every file; a box with sandbox="allow-scripts"
        // needs it to load the app's scripts.
        ...(pagesCache ? { 'Access-Control-Allow-Origin': '*' } : {}),
      };
      if (req.headers['if-none-match'] === etag) { res.writeHead(304, headers).end(); return; }
      res.writeHead(200, headers).end(body);
    } catch {
      res.writeHead(404).end('Not found');
    }
  });
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => {
    const origin = `http://127.0.0.1:${/** @type {any} */ (server.address()).port}`;
    ok({ server, origin, url: origin + bases[0] });
  }));
}

/** Records Content-Security-Policy violations in every frame. */
const CSP_WATCH = () => {
  document.addEventListener('securitypolicyviolation', (e) => {
    console.error(`CSP violation: ${e.violatedDirective} blocked ${e.blockedURI || '(inline)'} in ${e.sourceFile || location.pathname}:${e.lineNumber}`);
  });
};

let failed = 0;
/** @param {boolean} ok @param {string} msg */
function check(ok, msg) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`);
  if (!ok) failed++;
}

const browser = await chromium.launch();
try {
  // --- 1. The app's own unit and end-to-end tests ---------------------------
  if (!installOnly) {
    const { server, url } = await serve(root, ['/']);
    for (const page of ['tests/index.html', 'tests/e2e.html']) {
      const context = await browser.newContext({ viewport: { width: 1400, height: 1000 } });
      await context.addInitScript(CSP_WATCH);
      const tab = await context.newPage();
      const csp = new Set();
      tab.on('console', (m) => { if (m.type() === 'error' && m.text().startsWith('CSP violation')) csp.add(m.text()); });
      const started = Date.now();
      await tab.goto(url + page);
      await tab.waitForFunction(() => /** @type {any} */ (window).__TEST_RESULTS__?.done, null, { timeout: 15 * 60 * 1000, polling: 500 });
      const r = await tab.evaluate(() => /** @type {any} */ (window).__TEST_RESULTS__);
      check(r.failed === 0 && r.passed === r.total, `${page}: ${r.passed}/${r.total} passed (${Math.round((Date.now() - started) / 1000)} s)`);
      for (const f of r.failures) console.log(`      ${f.name}\n        ${f.error}`);
      check(csp.size === 0, `${page}: no blocked content (security policy)`);
      for (const c of csp) console.log(`      ${c}`);
      await context.close();
    }
    server.close();
  }

  // --- 2. The public site, at a GitHub Pages style address --------------------
  const site = mkdtempSync(join(tmpdir(), 'blue-star-site-'));
  try {
    execFileSync(process.execPath, [join(root, 'tools', 'build-site.mjs'), '--out', site, '--build', 'test-1'], { stdio: 'inherit' });
    /** @type {Host} */
    const host = { down: 0, drop: new Set(), move: '', hold: null };
    const { server, url, origin } = await serve(site, [SITE_PATH, SECOND_PATH], { pagesCache: true, host });
    const url2 = origin + SECOND_PATH;
    /**
     * Records each saved file's fingerprint in sw.js, as the publish step does.
     */
    const fingerprint = () => {
      const swFile = join(site, 'sw.js');
      const text = readFileSync(swFile, 'utf8');
      const shell = [...(text.match(/const SHELL = \[([\s\S]*?)\];/)?.[1] || '').matchAll(/'([^']+)'/g)].map((m) => m[1]);
      const files = Object.fromEntries(shell.map((e) => [e, `sha256-${createHash('sha256').update(readFileSync(join(site, e === './' ? 'index.html' : e))).digest('base64')}`]));
      if (!/const FILES = \{.*\};/.test(text)) throw new Error('sw.js has no FILES line');
      writeFileSync(swFile, text.replace(/const FILES = \{.*\};/, `const FILES = ${JSON.stringify(files)};`));
    };
    const mainFile = join(site, 'src', 'main.js');
    const mainCode = readFileSync(mainFile, 'utf8');
    /**
     * Publishes a new version of the site, as the publish step would.
     * broken: one of its scripts cannot run, so the app stays on "Loading…".
     * fatal: the app fails while starting, so it says "The app could not start".
     * @param {string} from @param {string} to @param {{broken?: boolean, fatal?: boolean}} [o]
     */
    const publish = (from, to, { broken = false, fatal = false } = {}) => {
      for (const [file, a, b] of [
        ['sw.js', `const BUILD = '${from}';`, `const BUILD = '${to}';`],
        ['index.html', `<meta name="blue-star-build" content="${from}">`, `<meta name="blue-star-build" content="${to}">`],
      ]) {
        const text = readFileSync(join(site, file), 'utf8');
        if (!text.includes(a)) throw new Error(`${file} has no ${a}`);
        writeFileSync(join(site, file), text.replace(a, b));
      }
      // A changed script too: after Reload the app must run the new one, not
      // a copy the browser kept for ten minutes.
      for (const file of ['src/ui/install.js', 'src/ui/toast.js']) {
        const path = join(site, ...file.split('/'));
        const code = readFileSync(path, 'utf8').replace(/(\nexport const (TEST_MARK|broken) = .*)+\n$/, '\n');
        writeFileSync(path, `${code}\nexport const TEST_MARK = '${to}';\n${broken && file.endsWith('toast.js') ? 'export const broken = ;\n' : ''}`);
      }
      writeFileSync(mainFile, fatal ? mainCode.replace('async function boot() {', "async function boot() {\n  throw new Error('test: this version cannot start');") : mainCode);
      fingerprint();
    };
    /** The version a page runs: the page, and two of its scripts. */
    const running = (t = tab) => t.evaluate(async () => {
      const mark = async (/** @type {string} */ f) => (/** @type {any} */ (await import(new URL(f, document.baseURI).href))).TEST_MARK ?? null;
      return {
        page: document.querySelector('meta[name="blue-star-build"]')?.getAttribute('content'),
        script: await mark('src/ui/install.js'),
        toast: await mark('src/ui/toast.js'),
      };
    });
    const noticeShown = (t = tab) => t.locator('#update-notice .toast').count().then((n) => n > 0);
    /** Asks the browser to check for a new version now, as it does by itself at start and every hour. */
    const checkForUpdate = (t = tab) => t.evaluate(async () => { try { await (await navigator.serviceWorker.getRegistration())?.update(); } catch { /* reported by the checks */ } })
      .catch(() => { /* the page reloaded meanwhile; the checks see what it opened */ });
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await context.addInitScript(CSP_WATCH);
    const tab = await context.newPage();
    const problems = [];
    tab.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
    tab.on('pageerror', (e) => problems.push(e.message));

    await tab.goto(url);
    await tab.waitForSelector('[data-login]', { timeout: 20000 });
    const swUrl = await tab.evaluate(async () => (await navigator.serviceWorker.ready).active?.scriptURL);
    check(swUrl === `${url}sw.js`, `offline support starts at the site's own address (${swUrl})`);
    await tab.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 10000 }).catch(() => {});
    await tab.waitForTimeout(1500);
    check(!(await noticeShown()), 'the first visit does not say a new version is ready');
    await tab.reload();
    await tab.waitForSelector('[data-login]');
    check(await tab.evaluate(() => !!navigator.serviceWorker.controller), 'offline support controls the page after a reload');
    const built = await running();
    check(built.page === 'test-1', `the publish step writes the version into the page (${built.page})`);
    {
      const text = readFileSync(join(site, 'sw.js'), 'utf8');
      const shell = [...(text.match(/const SHELL = \[([\s\S]*?)\];/)?.[1] || '').matchAll(/'([^']+)'/g)].map((m) => m[1]);
      const files = JSON.parse(text.match(/const FILES = (\{.*\});/)?.[1] || '{}');
      const wrong = shell.filter((e) => files[e] !== `sha256-${createHash('sha256').update(readFileSync(join(site, e === './' ? 'index.html' : e))).digest('base64')}`);
      check(shell.length > 50 && wrong.length === 0, `the publish step records the fingerprint of every saved file (${shell.length - wrong.length}/${shell.length}${wrong.length ? `; wrong: ${wrong.slice(0, 3).join(', ')}` : ''})`);
    }

    const cdp = await context.newCDPSession(tab);
    const manifest = await cdp.send('Page.getAppManifest');
    check(!!manifest.url && manifest.url.endsWith(`${SITE_PATH}manifest.webmanifest`) && (manifest.errors || []).length === 0,
      `manifest loads with no errors (${(manifest.errors || []).map((e) => e.message).join('; ') || 'none'})`);
    const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
    check(installabilityErrors.length === 0, `Chrome's install check passes (${installabilityErrors.map((e) => e.errorId).join(', ') || 'no errors'})`);
    const m = /** @type {any} */ (manifest).manifest || {};
    check(m.id === url && m.scope === url && m.startUrl === url, `the installed app belongs to this address only, not to other sites on the same host (id ${m.id})`);
    check(m.name === 'Blue Star' && m.display === 'kStandalone', `it installs as "${m.name}" and opens in its own window (${m.display})`);
    check((m.shortcuts || []).length === 4 && (m.screenshots || []).length === 2, `shortcuts (${(m.shortcuts || []).length}) and install pictures (${(m.screenshots || []).length}) load`);

    const parsed = JSON.parse(readFileSync(join(site, 'manifest.webmanifest'), 'utf8'));
    for (const src of [...parsed.icons.map((/** @type {any} */ i) => i.src), ...(parsed.screenshots || []).map((/** @type {any} */ s) => s.src), 'assets/icon-180.png']) {
      const res = await tab.request.get(url + src);
      check(res.ok(), `${src} is published (${res.status()})`);
    }
    for (const priv of ['tests/index.html', 'tests/e2e.js', 'docs/HOSTING.md', 'tools/build-site.mjs', 'start.ps1', 'README.md', 'manual-pack.json']) {
      const res = await tab.request.get(url + priv);
      check(res.status() === 404, `${priv} is not published (${res.status()})`);
    }
    check(await tab.locator('[data-install-mode]').count() === 1, `the sign-in screen offers to install the app (${await tab.locator('[data-install-mode]').getAttribute('data-install-mode').catch(() => 'none')})`);

    // Offline: the app still opens with the network gone.
    await context.setOffline(true);
    await tab.reload();
    await tab.waitForSelector('[data-login]', { timeout: 20000 });
    check(true, 'the app opens offline');
    await context.setOffline(false);

    // A second copy of the site on the same address gets its own offline copy.
    const tab2 = await context.newPage();
    await tab2.goto(url2);
    await tab2.waitForSelector('[data-login]', { timeout: 20000 });
    await tab2.evaluate(async () => { await navigator.serviceWorker.ready; });
    await tab2.close();

    // An update to the site: open apps say a new version is ready.
    publish('test-1', 'test-2');
    await tab.evaluate(async () => { await (await navigator.serviceWorker.getRegistration())?.update(); });
    const notice = await tab.getByText('A new version of Blue Star is ready.').waitFor({ timeout: 20000 }).then(() => true, () => false);
    check(notice, 'after an update, the app says a new version is ready');
    // The notice stays until the person acts, even when other messages come.
    await tab.evaluate(async () => {
      const { toast } = /** @type {any} */ (await import(new URL('src/ui/toast.js', document.baseURI).href));
      for (let i = 0; i < 5; i++) { toast(`Saved ${i}`); toast(`Problem ${i}`, { type: 'error' }); }
    });
    await tab.waitForTimeout(500);
    check(await noticeShown(), 'the notice stays on screen while other messages come and go');
    if (notice) {
      await tab.getByRole('button', { name: 'Reload' }).click();
      await tab.waitForSelector('[data-login]');
      const now = await running();
      check(now.page === 'test-2' && now.script === 'test-2', `after Reload, the app runs the new version, page and scripts (${now.page}, ${now.script})`);
      await tab.waitForTimeout(1500);
      check(!(await noticeShown()), 'after Reload, it does not ask again');
      const names = await tab.evaluate(() => caches.keys());
      const mine = names.filter((n) => n.endsWith(`:${url}`));
      const other = names.filter((n) => n.endsWith(`:${url2}`));
      check(mine.length === 1 && mine[0].includes('-test-2:'), `after Reload, only the new version is stored (${mine.join(', ')})`);
      check(other.length === 1, `the second copy on the same address keeps its offline copy (${other.length})`);
    }

    // Opened with a full reload (which skips the offline copy), then updated.
    const cdpNow = await context.newCDPSession(tab);
    await cdpNow.send('Page.reload', { ignoreCache: true });
    await tab.waitForSelector('[data-login]');
    publish('test-2', 'test-3');
    await tab.evaluate(async () => { await (await navigator.serviceWorker.getRegistration())?.update(); });
    check(await tab.getByText('A new version of Blue Star is ready.').waitFor({ timeout: 20000 }).then(() => true, () => false),
      'after a full reload, a later update is still announced');

    // Opened again right after an update, before the app has checked for it:
    // it opens as one whole version (a mix of old and new files could stop it
    // from starting), gets the new version in the background, and offers
    // Reload. After Reload every file is new, not a copy the browser kept for
    // ten minutes.
    await tab.reload();
    await tab.waitForSelector('[data-login]');
    publish('test-3', 'test-4');
    await tab.reload();
    await tab.waitForSelector('[data-login]');
    const opened = await running();
    check(opened.page === opened.script, `right after an update, the app opens as one whole version (${opened.page}, ${opened.script})`);
    if (opened.page !== 'test-4') {
      const asked = await tab.locator('#update-notice .toast').waitFor({ timeout: 20000 }).then(() => true, () => false);
      check(asked, 'then it gets the new version and says so');
      if (asked) {
        await tab.getByRole('button', { name: 'Reload' }).click();
        await tab.waitForSelector('[data-login]');
      }
    }
    const fresh = await running();
    check(fresh.page === 'test-4' && fresh.script === 'test-4', `after that, every file is the new version (${fresh.page}, ${fresh.script})`);
    await tab.waitForTimeout(2000);
    check(!(await noticeShown()), 'an app that already runs the new version does not ask to reload');

    // A notice that was closed does not hide the next version.
    publish('test-4', 'test-4b');
    await tab.evaluate(async () => { await (await navigator.serviceWorker.getRegistration())?.update(); });
    await tab.locator('#update-notice .toast').waitFor({ timeout: 20000 }).catch(() => {});
    await tab.locator('#update-notice .toast-close').focus().catch(() => {});
    await tab.keyboard.press('Enter');
    check(await tab.evaluate(() => document.activeElement?.id === 'main' && !document.querySelector('#update-notice .toast')), 'closing the notice from the keyboard keeps focus on the page');
    publish('test-4b', 'test-4c');
    await tab.evaluate(async () => { await (await navigator.serviceWorker.getRegistration())?.update(); });
    check(await tab.locator('#update-notice .toast').waitFor({ timeout: 20000 }).then(() => true, () => false), 'after closing the notice, a later version is still announced');
    /** Opens the newest version, whether or not the notice offered it. */
    const reloadToNewest = async () => {
      if (await noticeShown()) await tab.getByRole('button', { name: 'Reload' }).click();
      else await tab.reload();
      await tab.waitForSelector('[data-login]');
    };
    await reloadToNewest();
    publish('test-4c', 'test-4');
    await tab.evaluate(async () => { await (await navigator.serviceWorker.getRegistration())?.update(); });
    await tab.locator('#update-notice .toast').waitFor({ timeout: 20000 }).catch(() => {});
    await reloadToNewest();

    // The web host is down, turned off, or moved: the app still opens from
    // the copy on the device, so its information can be used and exported.
    for (const status of [503, 404]) {
      host.down = status;
      await tab.reload();
      const opened = await tab.waitForSelector('[data-login]', { timeout: 20000 }).then(() => true, () => false);
      const v = opened ? await running() : { page: null, script: null };
      check(opened && v.page === 'test-4' && v.script === 'test-4', `when the web host answers ${status}, the app opens from this device (${v.page}, ${v.script})`);
    }
    host.down = 0;

    // The site moved to another address (which sends visitors on): the app
    // still opens from this device, where its information is.
    host.move = url2;
    await tab.reload().catch(() => {});
    const stayed = await tab.waitForSelector('[data-login]', { timeout: 20000 }).then(() => true, () => false);
    check(stayed && tab.url().startsWith(url), `when the site has moved, the app still opens here from this device (${tab.url()})`);
    host.move = '';
    if (!tab.url().startsWith(url)) await tab.goto(url);

    // Weak Wi-Fi right after an update: some files arrive, one does not. The
    // open app and the copy on the device both stay one whole version, and
    // the update arrives whole once the connection is back.
    publish('test-4', 'test-5');
    host.drop = new Set(['src/ui/install.js']);
    await tab.reload();
    const during = await tab.waitForSelector('[data-login]', { timeout: 20000 }).then(() => running(), () => ({ page: null, script: null }));
    check(during.page !== null && during.page === during.script, `on a load cut off halfway, the open app is one whole version (${during.page}, ${during.script})`);
    await tab.waitForTimeout(3000);
    host.drop = new Set();
    await context.setOffline(true);
    await tab.reload();
    const offlineOpen = await tab.waitForSelector('[data-login]', { timeout: 20000 }).then(() => true, () => false);
    const off = offlineOpen ? await running() : { page: null, script: null };
    check(offlineOpen && off.page === off.script, `after that, the app opens offline as one whole version (${off.page}, ${off.script})`);
    await context.setOffline(false);
    await tab.evaluate(async () => { await (await navigator.serviceWorker.getRegistration())?.update(); });
    const back = await tab.locator('#update-notice .toast').waitFor({ timeout: 20000 }).then(() => true, () => false);
    if (back) { await tab.getByRole('button', { name: 'Reload' }).click(); await tab.waitForSelector('[data-login]'); }
    const after = await running();
    check(back && after.page === 'test-5' && after.script === 'test-5', `once the connection is back, the update arrives whole (${after.page}, ${after.script})`);

    // A second publish lands while a device is still downloading the first
    // (say, two changes merged minutes apart, on weak Wi-Fi). The download,
    // now half old and half new, is not used: the device keeps opening its
    // whole saved version, and then gets the newest one whole.
    publish('test-5', 'test-6');
    /** @type {() => void} */
    let release = () => {};
    const asked = new Promise((ok) => { host.hold = { path: 'src/ui/toast.js', seen: ok, until: new Promise((r) => { release = () => r(); }) }; });
    const updating = checkForUpdate();
    await asked;
    publish('test-6', 'test-7');
    host.hold = null;
    release();
    await updating;
    await tab.waitForTimeout(3000);
    // (The browser may already have fetched the newest version, whole.)
    const saved = (await tab.evaluate(() => caches.keys())).filter((k) => k.endsWith(`:${url}`)).map((k) => k.split(':')[0]);
    check(saved.length === 1 && !saved[0].endsWith('-test-6'), `when a publish lands during a download, the half-old, half-new download is thrown away (saved: ${saved.join(', ')})`);
    await context.setOffline(true);
    await tab.reload();
    const whole = await tab.waitForSelector('[data-login]', { timeout: 20000 }).then(() => running(), () => ({ page: null, script: null, toast: null }));
    check(whole.page !== null && whole.page !== 'test-6' && whole.page === whole.script && whole.page === whole.toast,
      `the copy on the device stays one whole version (${whole.page}, ${whole.script}, ${whole.toast})`);
    await context.setOffline(false);
    if (whole.page !== 'test-7') {
      await checkForUpdate();
      if (await tab.locator('#update-notice .toast').waitFor({ timeout: 20000 }).then(() => true, () => false)) {
        await tab.getByRole('button', { name: 'Reload' }).click();
        await tab.waitForSelector('[data-login]');
      }
    }
    const seven = await running();
    check(seven.page === 'test-7' && seven.script === 'test-7' && seven.toast === 'test-7', `then the newest version arrives whole (${seven.page}, ${seven.script}, ${seven.toast})`);

    const csp = problems.filter((p) => p.startsWith('CSP violation'));
    check(csp.length === 0, `the public site loads nothing the security policy blocks (${csp.length})`);
    for (const c of csp) console.log(`      ${c}`);
    const other = problems.filter((p) => !p.startsWith('CSP violation') && !/net::ERR_INTERNET_DISCONNECTED|net::ERR_EMPTY_RESPONSE|net::ERR_CONNECTION|Failed to fetch|Failed to load resource|Importing a module script failed|error loading dynamically imported module|Failed to register a ServiceWorker|An unknown error occurred when fetching the script|Offline support unavailable/.test(p));
    check(other.length === 0, `no errors on the page (${other.length})`);
    for (const p of other) console.log(`      ${p}`);
    await context.close();

    // Shown inside another site's page, as in an "Embed a site" box on Blue
    // Star's Wix website: the app shows an "Open Blue Star" button instead of
    // starting, keeps nothing in the box, and the button opens the real app.
    // The box page is on another address (localhost, not 127.0.0.1), so the
    // browser treats it as another site, as it would Wix.
    {
      const saved = { down: host.down, move: host.move, hold: host.hold };
      host.down = 0; host.move = ''; host.hold = null;
      const box = http.createServer((req, res) => {
        const sandbox = new URL(req.url || '/', 'http://localhost').searchParams.get('sandbox');
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(`<!doctype html><title>Blue Star Service Dogs</title><h1>Our app</h1>
<iframe id="box" title="Blue Star" src="${url}" style="width:360px;height:520px;border:0"${sandbox === null ? '' : ` sandbox="${sandbox}"`}></iframe>`);
      });
      const boxUrl = await new Promise((ok) => box.listen(0, '127.0.0.1', () => ok(`http://localhost:${/** @type {any} */ (box.address()).port}/`)));
      const boxContext = await browser.newContext({ viewport: { width: 1024, height: 800 } });
      await boxContext.addInitScript(CSP_WATCH);
      const page = await boxContext.newPage();
      const boxProblems = [];
      page.on('console', (m) => { if (m.type() === 'error') boxProblems.push(m.text()); });
      page.on('pageerror', (e) => boxProblems.push(e.message));
      /** @param {string|null} sandbox */
      const openBox = async (sandbox) => {
        await page.goto(boxUrl + (sandbox === null ? '' : `?sandbox=${encodeURIComponent(sandbox)}`));
        const f = page.frameLocator('#box');
        await f.locator('[data-action="open-app"]').waitFor({ timeout: 20000 });
        return f;
      };
      try {
        const f = await openBox(null);
        const frame = page.frames().find((fr) => fr.url().startsWith(url));
        check(await f.locator('h1').textContent() === 'Blue Star' && await f.locator('[data-login]').count() === 0,
          "inside another site's page, the app shows an Open Blue Star card instead of starting");
        check(await f.locator('.embedded-url').textContent() === url, `the card shows the address people install from (${await f.locator('.embedded-url').textContent()})`);
        const left = await frame?.evaluate(async () => ({
          workers: (await navigator.serviceWorker.getRegistrations()).length,
          stores: (await indexedDB.databases()).length,
        }));
        check(!!left && left.workers === 0 && left.stores === 0, `it keeps nothing in the box: no offline copy, no stored information (${JSON.stringify(left)})`);
        const [opened] = await Promise.all([boxContext.waitForEvent('page'), f.locator('[data-action="open-app"]').click()]);
        await opened.waitForSelector('[data-login]', { timeout: 20000 });
        check(opened.url().split('#')[0] === url, `its button opens the real app in a new tab (${opened.url()})`);
        check(await opened.evaluate(() => window.opener === null), 'the new tab cannot reach back into the other site');
        await opened.close();

        // A box that allows no new tabs but lets a tap move the whole page.
        const g = await openBox('allow-scripts allow-same-origin allow-top-navigation-by-user-activation');
        await Promise.all([page.waitForURL((u) => u.href.startsWith(url), { timeout: 20000 }), g.locator('[data-action="open-app"]').click()]);
        await page.waitForSelector('[data-login]', { timeout: 20000 });
        check(page.url().split('#')[0] === url, `when the box allows no new tabs, the button opens the app in the whole window (${page.url()})`);

        // A box that allows neither: the card says so, and the address stays on screen.
        const k = await openBox('allow-scripts allow-same-origin');
        await k.locator('[data-action="open-app"]').click();
        const said = await k.locator('.embedded-status').textContent();
        check(/could not open Blue Star/.test(said || '') && page.url().startsWith(boxUrl), `when the box allows neither, it says to type the address (${said})`);

        // A locked-down box (scripts only, no allow-same-origin): the card still shows, without errors.
        const before = boxProblems.length;
        const z = await openBox('allow-scripts');
        check(await z.locator('.embedded-url').textContent() === url && boxProblems.length === before,
          `in a locked-down box, the card shows without errors (${boxProblems.slice(before).join('; ') || 'none'})`);

        const boxCsp = boxProblems.filter((p) => p.startsWith('CSP violation'));
        const boxOther = boxProblems.filter((p) => !p.startsWith('CSP violation') && !/Unsafe attempt to initiate navigation|does not have permission to navigate|Blocked opening|allow-popups|Failed to load resource/.test(p));
        check(boxCsp.length === 0 && boxOther.length === 0, `no errors and nothing blocked in the box (${[...boxCsp, ...boxOther].join('; ') || 'none'})`);
      } finally {
        await boxContext.close();
        box.close();
        Object.assign(host, saved);
      }
    }

    // A publish that cannot start on some devices (say, a script an older
    // iPad cannot run), then its fix or a Revert. While stuck on "Loading…",
    // the app offers Reload; once the fix is published, the first online
    // start opens it.
    {
      const stuckContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      await stuckContext.addInitScript(CSP_WATCH);
      const t = await stuckContext.newPage();
      const blocked = /** @type {string[]} */ ([]);
      t.on('console', (m) => { if (m.type() === 'error' && m.text().startsWith('CSP violation')) blocked.push(m.text()); });
      await t.clock.install();
      await t.goto(url);
      await t.waitForSelector('[data-login]', { timeout: 20000 });
      await t.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 10000 }).catch(() => {});
      await t.reload();
      await t.waitForSelector('[data-login]');
      const stuck = async (/** @type {string} */ from, /** @type {string} */ to) => {
        publish(from, to, { broken: true });
        await checkForUpdate(t);
        await t.locator('#update-notice .toast').waitFor({ timeout: 20000 }).catch(() => {});
        await t.getByRole('button', { name: 'Reload' }).click().catch(() => {});
        await t.waitForTimeout(3000);
        return t.locator('main .boot').count().then((n) => n > 0);
      };
      const isStuck = await stuck('test-7', 'test-8');
      check(isStuck, 'a version that cannot start stays on "Loading…" (the case below)');
      await t.clock.fastForward(16000);
      const offered = await t.locator('[data-action="reload-start"]').waitFor({ timeout: 5000 }).then(() => true, () => false);
      check(offered, 'while the app cannot start, it offers Reload');
      publish('test-8', 'test-9');
      if (offered) await t.locator('[data-action="reload-start"]').click();
      const fixedByButton = await t.waitForSelector('[data-login]', { timeout: 20000 }).then(() => running(t), () => ({ page: null, script: null, toast: null }));
      check(fixedByButton.page === 'test-9' && fixedByButton.toast === 'test-9', `after the fix is published, that Reload opens it (${fixedByButton.page}, ${fixedByButton.toast})`);
      await stuck('test-9', 'test-10');
      publish('test-10', 'test-11');
      await t.reload();
      const fixedAtStart = await t.waitForSelector('[data-login]', { timeout: 20000 }).then(() => running(t), () => ({ page: null, script: null, toast: null }));
      check(fixedAtStart.page === 'test-11' && fixedAtStart.script === 'test-11' && fixedAtStart.toast === 'test-11',
        `after a fix or Revert is published, the first online start opens it (${fixedAtStart.page}, ${fixedAtStart.script}, ${fixedAtStart.toast})`);
      // The same when the app fails while starting ("The app could not start").
      publish('test-11', 'test-12', { fatal: true });
      await checkForUpdate(t);
      await t.locator('#update-notice .toast').waitFor({ timeout: 20000 }).catch(() => {});
      await t.getByRole('button', { name: 'Reload' }).click().catch(() => {});
      const fatal = await t.locator('main .fatal').waitFor({ timeout: 10000 }).then(() => true, () => false);
      check(fatal, 'a version that fails while starting says "The app could not start" (the case below)');
      publish('test-12', 'test-13');
      await t.reload();
      const fixedAfterFatal = await t.waitForSelector('[data-login]', { timeout: 20000 }).then(() => running(t), () => ({ page: null, script: null, toast: null }));
      check(fixedAfterFatal.page === 'test-13' && fixedAfterFatal.toast === 'test-13', `after its fix is published, the first online start opens it too (${fixedAfterFatal.page}, ${fixedAfterFatal.toast})`);
      publish('test-13', 'test-14', { fatal: true });
      await checkForUpdate(t);
      await t.locator('#update-notice .toast').waitFor({ timeout: 20000 }).catch(() => {});
      await t.getByRole('button', { name: 'Reload' }).click().catch(() => {});
      await t.locator('main .fatal').waitFor({ timeout: 10000 }).catch(() => {});
      publish('test-14', 'test-15');
      await t.locator('main .fatal [data-action="reload-start"]').click().catch(() => {});
      const fixedByFatalButton = await t.waitForSelector('[data-login]', { timeout: 20000 }).then(() => running(t), () => ({ page: null, script: null, toast: null }));
      check(fixedByFatalButton.page === 'test-15', `and the Reload on "The app could not start" opens a published fix (${fixedByFatalButton.page})`);
      // A slow web host (say, filtered school Wi-Fi): Reload asks it for a
      // newer version, but reloads after a few seconds anyway.
      const slowReload = async (/** @type {string} */ selector) => {
        await t.waitForLoadState('load');
        /** @type {() => void} */
        let answer = () => {};
        let asked = false;
        host.hold = { path: 'sw.js', seen: () => { asked = true; }, until: new Promise((r) => { answer = () => r(); }) };
        // Reloaded after asking the host, and before it answered.
        const loaded = t.waitForEvent('load', { timeout: 15000 }).then(() => asked, () => false);
        await t.locator(selector).click().catch(() => {});
        await t.waitForTimeout(500);
        await t.clock.fastForward(5000);
        const ok = await loaded;
        host.hold = null;
        answer();
        await t.waitForLoadState().catch(() => {});
        return ok;
      };
      publish('test-15', 'test-16', { fatal: true });
      await checkForUpdate(t);
      await t.locator('#update-notice .toast').waitFor({ timeout: 20000 }).catch(() => {});
      await t.getByRole('button', { name: 'Reload' }).click().catch(() => {});
      await t.locator('main .fatal').waitFor({ timeout: 10000 }).catch(() => {});
      check(await slowReload('main .fatal [data-action="reload-start"]'), 'when the web host is slow, the Reload on "The app could not start" still reloads within seconds');
      await t.locator('main .fatal').waitFor({ timeout: 10000 }).catch(() => {});
      publish('test-16', 'test-17', { broken: true });
      await checkForUpdate(t);
      const nowStuck = await t.locator('main .boot').waitFor({ timeout: 20000 }).then(() => true, () => false);
      await t.clock.fastForward(16000);
      await t.locator('main .boot [data-action="reload-start"]').waitFor({ timeout: 5000 }).catch(() => {});
      check(nowStuck && await slowReload('main .boot [data-action="reload-start"]'), 'and so does the Reload offered while it stays on "Loading…"');
      check(blocked.length === 0, `nothing blocked by the security policy there either (${blocked.length})`);
      await stuckContext.close();
    }

    // A first visit while a version that cannot start is online: nothing is
    // saved on the device yet, and the browser keeps its own copy of the
    // scripts for ten minutes. Once the fix is published, Reload opens it.
    {
      publish('test-17', 'test-18', { fatal: true });
      const firstContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      await firstContext.addInitScript(CSP_WATCH);
      const f = await firstContext.newPage();
      await f.goto(url);
      const said = await f.locator('main .fatal').waitFor({ timeout: 20000 }).then(() => true, () => false);
      await f.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 15000 }).catch(() => {});
      publish('test-18', 'test-19');
      await f.locator('main .fatal [data-action="reload-start"]').click().catch(() => {});
      const firstFixed = await f.waitForSelector('[data-login]', { timeout: 30000 }).then(() => running(f), () => ({ page: null, script: null, toast: null }));
      check(said && firstFixed.page === 'test-19' && firstFixed.script === 'test-19' && firstFixed.toast === 'test-19',
        `on a first visit that says "The app could not start", Reload opens the fix once it is published (${firstFixed.page}, ${firstFixed.script}, ${firstFixed.toast})`);
      await firstContext.close();
    }
    {
      publish('test-19', 'test-20', { broken: true });
      const firstContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      await firstContext.addInitScript(CSP_WATCH);
      const f = await firstContext.newPage();
      await f.clock.install();
      await f.goto(url);
      await f.waitForTimeout(3000);
      const loading = await f.locator('main .boot').count().then((n) => n > 0);
      await f.clock.fastForward(16000);
      const offeredFirst = await f.locator('main .boot [data-action="reload-start"]').waitFor({ timeout: 5000 }).then(() => true, () => false);
      await f.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 15000 }).catch(() => {});
      publish('test-20', 'test-21');
      await f.locator('main .boot [data-action="reload-start"]').click().catch(() => {});
      const firstFixed = await f.waitForSelector('[data-login]', { timeout: 30000 }).then(() => running(f), () => ({ page: null, script: null, toast: null }));
      check(loading && offeredFirst && firstFixed.page === 'test-21' && firstFixed.script === 'test-21' && firstFixed.toast === 'test-21',
        `on a first visit that stays on "Loading…", Reload opens the fix once it is published (${firstFixed.page}, ${firstFixed.script}, ${firstFixed.toast})`);
      await firstContext.close();
    }
    // A slow first visit while a publish lands: the newer version, saved on
    // the device in the meantime, announces itself once the app is running.
    {
      const firstContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      await firstContext.addInitScript(CSP_WATCH);
      const f = await firstContext.newPage();
      await f.clock.install();
      /** @type {() => void} */
      let answer = () => {};
      host.hold = { path: 'src/ui/views/welcome.js', seen: () => {}, until: new Promise((r) => { answer = () => r(); }) };
      await f.goto(url, { waitUntil: 'commit' });
      await f.waitForTimeout(1500);
      publish('test-21', 'test-22');
      await f.clock.fastForward(16000);
      await f.waitForTimeout(500);
      host.hold = null;
      answer();
      const started = await f.waitForSelector('[data-login]', { timeout: 20000 }).then(() => true, () => false);
      const announced = await f.locator('#update-notice .toast').waitFor({ timeout: 10000 }).then(() => true, () => false);
      check(started && announced, `on a slow first visit while a publish lands, the newer version still says "A new version of Blue Star is ready" (${started}, ${announced})`);
      if (announced) await f.getByRole('button', { name: 'Reload' }).click();
      const after = await f.waitForSelector('[data-login]', { timeout: 20000 }).then(() => running(f), () => ({ page: null, script: null, toast: null }));
      check(after.page === 'test-22' && after.script === 'test-22' && after.toast === 'test-22', `and its Reload opens it whole (${after.page}, ${after.script}, ${after.toast})`);
      await firstContext.close();
    }
    server.close();
  } finally {
    rmSync(site, { recursive: true, force: true });
  }

  // --- 3. A local copy (start.ps1 on a computer) still works offline -------
  {
    const { server, url } = await serve(root, ['/']);
    const context = await browser.newContext();
    const tab = await context.newPage();
    const errors = /** @type {string[]} */ ([]);
    tab.on('pageerror', (e) => errors.push(e.message));
    await tab.goto(`${url}index.html`);
    await tab.waitForSelector('[data-login]', { timeout: 20000 });
    await tab.evaluate(async () => { await navigator.serviceWorker.ready; });
    await tab.reload();
    await tab.waitForSelector('[data-login]');
    const name = await tab.evaluate(async () => (await caches.keys()).join(', '));
    await context.setOffline(true);
    await tab.reload();
    const ok = await tab.waitForSelector('[data-login]', { timeout: 20000 }).then(() => true, () => false);
    check(ok && /-dev:/.test(name) && errors.length === 0, `a local copy opens offline too (${name}${errors.length ? `; ${errors.join('; ')}` : ''})`);
    await context.close();
    server.close();
  }
} finally {
  await browser.close();
}

console.log(failed ? `\n${failed} check(s) FAILED.` : '\nAll checks passed.');
process.exit(failed ? 1 : 0);
